// Benachrichtigungen verschicken (Cron Trigger alle 5 Minuten, siehe wrangler.jsonc):
//   0. Warteschlange des Betreibers (operator_push_outbox: Idee/Fehler, abgelehnte Meldung, neue Klasse)
//   1. Warteschlange der Klassen (push_outbox: neuer Eintrag, neue Meldung für Admins)
//   2. Erinnerung am Vorabend zur gewählten Uhrzeit (deutsche Zeit): was für morgen noch offen ist,
//      dazu Termine morgen und in 3 Tagen
//
// Pro Lauf höchstens MAX_SENDS Benachrichtigungen – der kostenlose Cloudflare-Tarif erlaubt pro Lauf höchstens
// 50 ausgehende Anfragen, 50 Datenbank-Abfragen und wenig Rechenzeit. Deshalb: Warteschlangen gesammelt löschen,
// Erinnerungen gesammelt als erledigt markieren, höchstens MAX_REMINDER_CHECKS Personen prüfen (je 1 Abfrage).
// Was nicht drankommt, folgt im nächsten Lauf (alle 5 Minuten).
import {
  deleteOperatorOutboxStmt, deleteOperatorPushStmts, deleteOutboxStmt, deletePushSubscriptionStmts,
  deleteStaleOperatorOutboxStmt, deleteStaleOutboxStmt,
} from "../lib/purge.js";
import { pushConfigured, sendPush } from "../lib/webpush.js";
import { taskLabel } from "../api/push.js";

const MAX_SENDS = 25;
const MAX_REMINDER_CHECKS = 25;
const OUTBOX_MAX_AGE = 24 * 60 * 60 * 1000;   // nicht verschickte „Neu“-Nachrichten nach 1 Tag verwerfen
const LATE_HOURS = 3;                          // Erinnerung höchstens 3 Stunden nach der gewählten Uhrzeit

/** Datum und Stunde in Deutschland. */
export function berlinNow(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function plural(n, one, many) {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

/** Wahlfach-Filter wie in der App: Aufgaben aus nicht gewählten Wahlfächern zählen nicht. */
function visibleFor(sub) {
  const chosen = sub.electives_chosen_at ? new Set(JSON.parse(sub.elective_ids || "[]")) : null;
  return (t) => !(t.elective && !t.archived && chosen && !chosen.has(t.subject_id));
}

async function deliver(env, sub, message, stats, removeStmts = deletePushSubscriptionStmts) {
  const status = await sendPush(env, sub, message);
  if (status === 404 || status === 410) {
    await env.DB.batch(removeStmts(env, sub.id)); // Gerät ist beim Push-Dienst abgemeldet
    stats.gone++;
  } else if (status >= 200 && status < 300) {
    stats.sent++;
  } else {
    stats.failed++;
  }
}

async function sendOperatorOutbox(env, now, budget, stats) {
  await deleteStaleOperatorOutboxStmt(env, now - OUTBOX_MAX_AGE).run();
  const { results } = await env.DB.prepare(
    `SELECT o.id AS outbox_id, o.payload, s.id, s.endpoint, s.p256dh, s.auth
       FROM operator_push_outbox o JOIN operator_push_subscriptions s ON s.id = o.subscription_id
      ORDER BY o.created_at LIMIT ?`
  ).bind(budget).all();
  if (results.length) await env.DB.batch(results.map((row) => deleteOperatorOutboxStmt(env, row.outbox_id)));
  for (const row of results) await deliver(env, row, JSON.parse(row.payload), stats, deleteOperatorPushStmts);
  return results.length;
}

async function sendOutbox(env, now, budget, stats) {
  await deleteStaleOutboxStmt(env, now - OUTBOX_MAX_AGE).run();
  const { results } = await env.DB.prepare(
    `SELECT o.id AS outbox_id, o.payload, s.id, s.endpoint, s.p256dh, s.auth
       FROM push_outbox o JOIN push_subscriptions s ON s.id = o.subscription_id
      ORDER BY o.created_at LIMIT ?`
  ).bind(budget).all();
  if (results.length) await env.DB.batch(results.map((row) => deleteOutboxStmt(env, row.outbox_id)));
  for (const row of results) await deliver(env, row, JSON.parse(row.payload), stats);
  return results.length;
}

async function reminderMessage(env, sub, today) {
  const tomorrow = addDays(today, 1);
  const in3 = addDays(today, 3);
  const { results } = await env.DB.prepare(
    `SELECT CASE WHEN t.other_event = 1 THEN 'other' ELSE t.kind END AS kind, t.title, t.due_date, t.subject_id, t.optional, COALESCE(sj.name, t.subject) AS subject,
            COALESCE(sj.elective, 0) AS elective, sj.archived_at IS NOT NULL AS archived, ts.status
       FROM tasks t
       LEFT JOIN subjects sj ON sj.id = t.subject_id
       LEFT JOIN task_states ts ON ts.task_id = t.id AND ts.member_id = ?1
      WHERE t.class_id = ?2 AND t.deleted_at IS NULL
        AND (t.owner_member_id IS NULL OR t.owner_member_id = ?1)
        AND t.due_date IN (?3, ?4)
      ORDER BY t.subject`
  ).bind(sub.member_id, sub.class_id, tomorrow, in3).all();
  const tasks = results.filter(visibleFor(sub));

  const lines = [];
  if (sub.notify_reminder) {
    // Freiwillige Hausaufgaben zählen nicht als „noch offen“.
    const open = tasks.filter((t) => t.kind === "homework" && !t.optional && t.due_date === tomorrow && t.status !== "done");
    if (open.length) {
      const subjects = [...new Set(open.map((t) => t.subject).filter(Boolean))];
      lines.push(`Für morgen noch offen: ${plural(open.length, "Hausaufgabe", "Hausaufgaben")}${subjects.length ? ` (${subjects.join(", ")})` : ""}`);
    }
  }
  if (sub.notify_events) {
    for (const t of tasks.filter((x) => x.kind !== "homework")) {
      const when = t.due_date === tomorrow ? "Morgen" : "In 3 Tagen";
      lines.push(`${when}: ${[taskLabel(t), t.subject].filter(Boolean).join(" ")}`);
    }
  }
  if (!lines.length) return null;
  return { title: sub.class_name, body: lines.join("\n"), tag: `reminder-${today}`, url: "/app/" };
}

async function sendReminders(env, now, budget, stats) {
  const { date, hour } = berlinNow(now);
  const { results } = await env.DB.prepare(
    `SELECT s.*, m.elective_ids, m.electives_chosen_at, c.name AS class_name
       FROM push_subscriptions s
       JOIN members m ON m.id = s.member_id AND m.removed_at IS NULL
       JOIN classes c ON c.id = s.class_id
      WHERE (s.notify_reminder = 1 OR s.notify_events = 1)
        AND s.remind_hour <= ?1 AND ?1 < s.remind_hour + ${LATE_HOURS}
        AND (s.last_reminder_date IS NULL OR s.last_reminder_date != ?2)
      LIMIT ?3`
  ).bind(hour, date, MAX_REMINDER_CHECKS).all();
  // Personen ohne etwas für morgen kosten nur eine Abfrage, keine Nachricht – sie zählen nicht zum Budget.
  const done = [];
  let sent = 0;
  try {
    for (const sub of results) {
      if (sent >= budget) break;
      done.push(sub.id);
      const message = await reminderMessage(env, sub, date);
      if (message) { await deliver(env, sub, message, stats); sent++; }
      else stats.nothing++;
    }
  } finally {
    // Gesammelt als erledigt markieren (eine Abfrage statt einer pro Person).
    if (done.length) {
      await env.DB.prepare(
        "UPDATE push_subscriptions SET last_reminder_date = ? WHERE id IN (SELECT value FROM json_each(?))"
      ).bind(date, JSON.stringify(done)).run();
    }
  }
}

export async function runNotifications(env, now = Date.now()) {
  if (!pushConfigured(env)) return null;
  const stats = { sent: 0, failed: 0, gone: 0, nothing: 0 };
  // Jeder Teil für sich: Ein Fehler (z. B. Datenbank kurz nicht erreichbar) stoppt die anderen nicht und steht mit
  // Meldung im Log. Nichts geht verloren – Warteschlange und Erinnerungen bleiben offen und kommen im nächsten Lauf.
  const step = async (name, fn) => {
    try {
      return await fn();
    } catch (err) {
      console.error(`[Benachrichtigungen] Fehler bei ${name}: ${err && err.message ? err.message : err}`);
      return 0;
    }
  };
  let used = await step("Betreiber", () => sendOperatorOutbox(env, now, MAX_SENDS, stats));
  if (used < MAX_SENDS) used += await step("Warteschlange", () => sendOutbox(env, now, MAX_SENDS - used, stats));
  if (used < MAX_SENDS) await step("Erinnerungen", () => sendReminders(env, now, MAX_SENDS - used, stats));
  if (stats.sent || stats.failed || stats.gone) console.log(`[Benachrichtigungen] ${JSON.stringify(stats)}`);
  return stats;
}
