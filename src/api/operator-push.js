// Benachrichtigungen für den Betreiber auf /betrieb (geschützt mit OPERATOR_KEY wie alle Betreiber-Endpunkte).
//   POST /api/operator/push/status { endpoint }   öffentlicher Schlüssel + Einstellungen dieses Geräts (oder null)
//   PUT  /api/operator/push        { endpoint, keys: { p256dh, auth }, feedback, reports, classes }   einschalten / speichern
//   POST /api/operator/push/delete { endpoint }   ausschalten
//   POST /api/operator/push/test   { endpoint }   Test-Benachrichtigung
//
// Anlässe (über enqueueOperator() in die Warteschlange operator_push_outbox, verschickt in src/jobs/notify.js):
//   feedback – neue Idee / neuer Fehler · reports – Admins halten einen gemeldeten Eintrag für in Ordnung
//   classes  – neue Klasse angelegt (standardmäßig aus)
// Die Nachrichten enthalten keine Inhalte aus Heften und keine Klassennamen.
//
// Kanal wählen (Tabelle operator_notify_settings, Migration 0021 – eine Zeile, eingestellt auf /betrieb bzw. in der
// nativen Betriebs-App):
//   POST /api/operator/notify/status   Kanal + ob Pushover eingerichtet ist (User Key/Token kommen nie zurück)
//   PUT  /api/operator/notify          { channel: "webpush"|"pushover", pushoverUser?, pushoverToken?, feedback, reports, classes }
//   POST /api/operator/notify/test     Test über Pushover
// Kanal „pushover“: Anlässe gehen sofort an api.pushover.net statt in die Web-Push-Warteschlange – **nur inhaltsleer**
// (`plain`): Pushover liest im Klartext mit, deshalb nie Text aus Feedback oder Heften, nie Klassennamen. So braucht es
// keinen Eintrag in der Datenschutzerklärung.
import { ApiError, json, readJson } from "../lib/http.js";
import { newId } from "../lib/crypto.js";
import { deleteOperatorPushStmts } from "../lib/purge.js";
import { pushConfigured, sendPush } from "../lib/webpush.js";
import { requireOperator } from "./operator.js";
import { cleanEndpoint, cleanKey, flag } from "./push.js";

const MAX_DEVICES = 5;
const COLUMNS = { feedback: "notify_feedback", reports: "notify_reports", classes: "notify_classes" };

function toSettings(row) {
  return { feedback: Boolean(row.notify_feedback), reports: Boolean(row.notify_reports), classes: Boolean(row.notify_classes) };
}

function find(env, endpoint) {
  return env.DB.prepare("SELECT * FROM operator_push_subscriptions WHERE endpoint = ?").bind(endpoint).first();
}

export async function operatorPushStatus(request, env) {
  await requireOperator(request, env);
  const body = await readJson(request);
  const row = typeof body.endpoint === "string" ? await find(env, body.endpoint) : null;
  return json({
    publicKey: pushConfigured(env) ? String(env.VAPID_PUBLIC_KEY).trim() : null,
    subscription: row ? toSettings(row) : null,
  });
}

export async function operatorPushSave(request, env) {
  await requireOperator(request, env);
  if (!pushConfigured(env)) throw new ApiError(503, "Benachrichtigungen sind noch nicht eingerichtet.");
  const body = await readJson(request);
  const endpoint = cleanEndpoint(body.endpoint);
  const p256dh = cleanKey(body.keys?.p256dh, 65);
  const auth = cleanKey(body.keys?.auth, 16);
  const now = Date.now();
  const existing = await find(env, endpoint);
  if (existing) {
    await env.DB.prepare(
      `UPDATE operator_push_subscriptions SET p256dh = ?, auth = ?, notify_feedback = ?, notify_reports = ?,
              notify_classes = ?, updated_at = ? WHERE id = ?`
    ).bind(p256dh, auth, flag(body.feedback, existing.notify_feedback), flag(body.reports, existing.notify_reports),
      flag(body.classes, existing.notify_classes), now, existing.id).run();
  } else {
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM operator_push_subscriptions").first();
    if (count.n >= MAX_DEVICES) throw new ApiError(429, `Höchstens ${MAX_DEVICES} Geräte. Schalte sie auf einem alten Gerät aus.`);
    await env.DB.prepare(
      `INSERT INTO operator_push_subscriptions (id, endpoint, p256dh, auth, notify_feedback, notify_reports,
                                                notify_classes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(newId(), endpoint, p256dh, auth, flag(body.feedback, 1), flag(body.reports, 1), flag(body.classes, 0), now, now).run();
  }
  return json({ subscription: toSettings(await find(env, endpoint)) });
}

export async function operatorPushDelete(request, env) {
  await requireOperator(request, env);
  const body = await readJson(request);
  const row = typeof body.endpoint === "string" ? await find(env, body.endpoint) : null;
  if (row) await env.DB.batch(deleteOperatorPushStmts(env, row.id));
  return json({ ok: true });
}

export async function operatorPushTest(request, env) {
  await requireOperator(request, env);
  const body = await readJson(request);
  const row = typeof body.endpoint === "string" ? await find(env, body.endpoint) : null;
  if (!row) throw new ApiError(404, "Benachrichtigungen sind auf diesem Gerät nicht eingeschaltet.");
  const status = await sendPush(env, row, { title: "Abgehakt · Betrieb", body: "So sehen Benachrichtigungen für den Betrieb aus.", tag: "op-test", url: "/betrieb" });
  if (status === 404 || status === 410) {
    await env.DB.batch(deleteOperatorPushStmts(env, row.id));
    throw new ApiError(410, "Dieses Gerät ist beim Push-Dienst nicht mehr angemeldet. Bitte neu einschalten.");
  }
  if (status < 200 || status >= 300) throw new ApiError(502, "Der Push-Dienst hat die Benachrichtigung gerade nicht angenommen.");
  return json({ ok: true });
}

// ---------- Kanal: Web Push oder Pushover ----------

const PUSHOVER_KEY = /^[A-Za-z0-9]{30}$/;   // User Key und API-Token haben bei Pushover 30 Zeichen

async function loadNotifySettings(env) {
  const row = await env.DB.prepare("SELECT * FROM operator_notify_settings WHERE id = 1").first();
  return row || {
    channel: "webpush", pushover_user: "", pushover_token: "", notify_feedback: 1, notify_reports: 1, notify_classes: 0,
  };
}

function toNotifyStatus(row) {
  return {
    channel: row.channel,
    pushover: {
      configured: Boolean(row.pushover_user && row.pushover_token),
      // Nur die letzten 4 Zeichen – die Schlüssel selbst verlassen den Server nie wieder.
      userHint: row.pushover_user ? row.pushover_user.slice(-4) : null,
      feedback: Boolean(row.notify_feedback),
      reports: Boolean(row.notify_reports),
      classes: Boolean(row.notify_classes),
    },
  };
}

/** An Pushover schicken. Gibt { ok, error } zurück, wirft nie. Höchstens 5 Sekunden. */
async function pushover(path, fields) {
  try {
    const res = await fetch(`https://api.pushover.net/1/${path}`, {
      method: "POST",
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.status === 1) return { ok: true };
    return { ok: false, error: Array.isArray(data.errors) ? data.errors.join(" ") : `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function sendPushover(row, message) {
  return pushover("messages.json", {
    token: row.pushover_token, user: row.pushover_user, title: "Abgehakt · Betrieb", message,
  });
}

export async function operatorNotifyStatus(request, env) {
  await requireOperator(request, env);
  return json(toNotifyStatus(await loadNotifySettings(env)));
}

export async function operatorNotifySave(request, env) {
  await requireOperator(request, env);
  const body = await readJson(request);
  const current = await loadNotifySettings(env);
  if (body.channel !== "webpush" && body.channel !== "pushover") throw new ApiError(400, "Bitte Web Push oder Pushover wählen.");

  // Leere Felder = gespeicherte Werte behalten (die App bekommt sie nie zurück und kann sie nicht vorausfüllen).
  const user = typeof body.pushoverUser === "string" && body.pushoverUser.trim() ? body.pushoverUser.trim() : current.pushover_user;
  const token = typeof body.pushoverToken === "string" && body.pushoverToken.trim() ? body.pushoverToken.trim() : current.pushover_token;
  const changedKeys = user !== current.pushover_user || token !== current.pushover_token;
  if (body.channel === "pushover") {
    if (!user || !token) throw new ApiError(400, "Für Pushover bitte User Key und API-Token eintragen.");
    if (!PUSHOVER_KEY.test(user)) throw new ApiError(400, "Der User Key hat 30 Buchstaben und Ziffern – bitte noch einmal kopieren.");
    if (!PUSHOVER_KEY.test(token)) throw new ApiError(400, "Der API-Token hat 30 Buchstaben und Ziffern – bitte noch einmal kopieren.");
    if (changedKeys) {
      const check = await pushover("users/validate.json", { token, user });
      if (!check.ok) throw new ApiError(400, `Pushover hat User Key oder API-Token nicht angenommen: ${check.error}`);
    }
  }

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO operator_notify_settings
       (id, channel, pushover_user, pushover_token, notify_feedback, notify_reports, notify_classes, updated_at)
     VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT (id) DO UPDATE SET channel = ?1, pushover_user = ?2, pushover_token = ?3, notify_feedback = ?4,
       notify_reports = ?5, notify_classes = ?6, updated_at = ?7`
  ).bind(
    body.channel, user, token,
    flag(body.feedback, current.notify_feedback), flag(body.reports, current.notify_reports), flag(body.classes, current.notify_classes),
    now,
  ).run();
  return json(toNotifyStatus(await loadNotifySettings(env)));
}

export async function operatorNotifyTest(request, env) {
  await requireOperator(request, env);
  const row = await loadNotifySettings(env);
  if (!row.pushover_user || !row.pushover_token) throw new ApiError(400, "Pushover ist noch nicht eingerichtet.");
  const res = await sendPushover(row, "Test: So sehen Benachrichtigungen vom Betrieb aus.");
  if (!res.ok) throw new ApiError(502, `Pushover hat die Benachrichtigung nicht angenommen: ${res.error}`);
  return json({ ok: true });
}

/**
 * Benachrichtigung für den Betreiber – je nach gewähltem Kanal sofort an Pushover (nur `plain`, ohne Inhalte) oder in
 * die Web-Push-Warteschlange (`body`) für alle Geräte, die den Anlass eingeschaltet haben. Fehler stören den Aufrufer nie.
 */
export async function enqueueOperator(env, kind, body, { plain = body } = {}) {
  const column = COLUMNS[kind];
  if (!column) return;
  try {
    const settings = await loadNotifySettings(env);
    if (settings.channel === "pushover") {
      if (settings[column] && settings.pushover_user && settings.pushover_token) {
        const res = await sendPushover(settings, plain);
        if (!res.ok) console.error("Pushover hat die Benachrichtigung nicht angenommen:", res.error);
      }
      return;
    }
  } catch (err) {
    console.error("Betreiber-Benachrichtigung (Kanal) nicht geprüft:", err.message);
  }
  if (!pushConfigured(env)) return;
  try {
    const payload = JSON.stringify({ title: "Abgehakt · Betrieb", body, tag: `op-${kind}`, url: "/betrieb" });
    await env.DB.prepare(
      `INSERT INTO operator_push_outbox (id, subscription_id, payload, created_at)
       SELECT lower(hex(randomblob(16))), id, ?, ? FROM operator_push_subscriptions WHERE ${column} = 1`
    ).bind(payload, Date.now()).run();
  } catch (err) {
    console.error("Betreiber-Benachrichtigung nicht eingereiht:", err.message);
  }
}
