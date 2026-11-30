// Ideen, Fehler und Sonstiges an den Betreiber – anonym.
//   POST /api/feedback                  { kind, text, ticket }   jedes Mitglied (max. 5 pro Tag)
//   POST /api/feedback/status           { tickets }      Antworten abfragen – ohne Anmeldung, nur mit den Kennungen
//   GET  /api/operator/feedback                          Betreiber: offene Einträge (neu und „geplant“)
//   POST /api/operator/feedback         { kind, text }   Betreiber: eigener Eintrag (Idee/Fehler für die eigene Liste)
//   POST /api/operator/feedback/:id     { action, … }    Betreiber: "done" oder "reply" { outcome, reply }
//
// Antworten bleiben anonym: Die App erzeugt pro Nachricht eine zufällige Kennung (ticket) und behält sie nur auf dem
// Gerät. Der Server speichert davon nur die Prüfsumme – ohne Bezug zu Person, Gerät oder Klasse.
import { ApiError, json, readJson } from "../lib/http.js";
import { newId, sha256Hex } from "../lib/crypto.js";
import { requireMember } from "../lib/auth.js";
import { requireOperator } from "./operator.js";
import { enqueueOperator } from "./operator-push.js";
import config from "../../config.json";

const KINDS = { idee: "Idee", fehler: "Fehler", sonstiges: "Sonstiges" };
const MAX_PER_DAY = 5;
export const OUTCOMES = { done: "Umgesetzt", planned: "Geplant", declined: "Wird nicht umgesetzt", explained: "Erklärung" };
const TICKET_RE = /^[A-Za-z0-9_-]{32,64}$/;
const MAX_TICKETS = 30;
const ticketHash = (ticket) => sha256Hex(`feedback-ticket:${ticket}`);

function platformOf(request) {
  const ua = request.headers.get("User-Agent") || "";
  if (/iPhone|iPad|iPod/.test(ua)) return "iPhone/iPad";
  if (/Android/.test(ua)) return "Android";
  return "Computer";
}

export async function sendFeedback(request, env) {
  const { member } = await requireMember(request, env);
  const body = await readJson(request);
  const { text } = cleanFeedback(body);
  // Ältere App-Versionen schicken keine Kennung – dann ist keine Antwort möglich.
  const ticket = typeof body.ticket === "string" && TICKET_RE.test(body.ticket) ? await ticketHash(body.ticket) : "";

  // Begrenzung getrennt von der Nachricht: In feedback_limits steht nur ein Hash und die Uhrzeit, der tägliche Lauf
  // löscht ihn nach 24 Stunden. An der Nachricht selbst wird nichts gespeichert, das auf die Person zeigt.
  const senderHash = await sha256Hex(`feedback:${member.id}`);
  const now = Date.now();
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM feedback_limits WHERE sender_hash = ? AND created_at > ?"
  ).bind(senderHash, now - 24 * 60 * 60 * 1000).first();
  if (recent.n >= MAX_PER_DAY) throw new ApiError(429, "Danke für deinen Eifer! Heute geht nichts mehr – morgen wieder.");

  await env.DB.batch([
    env.DB.prepare("INSERT INTO feedback_limits (sender_hash, created_at) VALUES (?, ?)").bind(senderHash, now),
    env.DB.prepare(
      `INSERT INTO feedback (id, kind, text, app_version, platform, sender_hash, created_at, ticket_hash)
       VALUES (?, ?, ?, ?, ?, '', ?, ?)`
    ).bind(newId(), body.kind, text, config.version, platformOf(request), now, ticket),
  ]);
  const preview = text.length > 120 ? `${text.slice(0, 117).trimEnd()} …` : text;
  // Pushover bekommt nur die Art, nie den Text (siehe operator-push.js).
  await enqueueOperator(env, "feedback", `${KINDS[body.kind]}: ${preview}`, { plain: `Neue Nachricht aus der App: ${KINDS[body.kind]}` });
  return json({ ok: true }, 201);
}

const OWN_PLATFORM = "Betrieb"; // eigene Einträge des Betreibers (platform-Spalte, keine Antwort nötig)

function cleanFeedback(body) {
  if (typeof body.kind !== "string" || !Object.hasOwn(KINDS, body.kind)) throw new ApiError(400, "Bitte auswählen, worum es geht.");
  const text = typeof body.text === "string" ? body.text.normalize("NFC").replace(/\r\n?/g, "\n").trim() : "";
  if ([...text].length < 5) throw new ApiError(400, "Bitte beschreibe kurz deine Idee oder den Fehler.");
  if ([...text].length > 2000) throw new ApiError(400, "Bitte höchstens 2000 Zeichen.");
  return { kind: body.kind, text };
}

export async function operatorAddFeedback(request, env) {
  await requireOperator(request, env);
  const { kind, text } = cleanFeedback(await readJson(request));
  await env.DB.prepare(
    `INSERT INTO feedback (id, kind, text, app_version, platform, sender_hash, created_at)
     VALUES (?, ?, ?, ?, ?, '', ?)`
  ).bind(newId(), kind, text, config.version, OWN_PLATFORM, Date.now()).run();
  return json({ ok: true }, 201);
}

/** Antworten zu den Kennungen dieses Geräts. Unbekannte Kennungen (gelöscht) meldet die Antwort als `gone`. */
export async function feedbackStatus(request, env) {
  const body = await readJson(request);
  const tickets = Array.isArray(body.tickets) ? [...new Set(body.tickets)] : [];
  if (!tickets.length || tickets.length > MAX_TICKETS || !tickets.every((t) => typeof t === "string" && TICKET_RE.test(t))) {
    throw new ApiError(400, "Ungültige Anfrage.");
  }
  const hashes = await Promise.all(tickets.map(ticketHash));
  const { results } = await env.DB.prepare(
    `SELECT ticket_hash, status, outcome, reply, replied_at FROM feedback
      WHERE ticket_hash IN (${hashes.map(() => "?").join(", ")})`
  ).bind(...hashes).all();
  const byHash = new Map(results.map((r) => [r.ticket_hash, r]));
  const found = [];
  const gone = [];
  tickets.forEach((ticket, i) => {
    const r = byHash.get(hashes[i]);
    if (!r) return gone.push(ticket);
    found.push({
      ticket,
      closed: r.status === "done",
      outcome: r.outcome || null,
      outcomeLabel: OUTCOMES[r.outcome] || null,
      reply: r.reply || "",
      repliedAt: r.replied_at || null,
    });
  });
  return json({ tickets: found, gone });
}

export async function operatorListFeedback(request, env) {
  await requireOperator(request, env);
  const { results } = await env.DB.prepare(
    `SELECT id, kind, text, app_version, platform, created_at, ticket_hash, outcome, reply
       FROM feedback WHERE status = 'new' ORDER BY created_at DESC LIMIT 200`
  ).all();
  return json({
    feedback: results.map((f) => ({
      id: f.id, kind: f.kind, kindLabel: KINDS[f.kind], text: f.text,
      appVersion: f.app_version, platform: f.platform, createdAt: f.created_at,
      own: f.platform === OWN_PLATFORM, canReply: Boolean(f.ticket_hash), outcome: f.outcome || null, outcomeLabel: OUTCOMES[f.outcome] || null, reply: f.reply,
    })),
  });
}

/**
 * "done": ohne Antwort abschließen. "reply": Status + optionaler Text – „Geplant“ bleibt in der Liste, alles andere
 * ist damit erledigt (und wird wie bisher 6 Monate danach gelöscht).
 */
export async function operatorResolveFeedback(request, env, { id }) {
  await requireOperator(request, env);
  const body = await readJson(request);
  const now = Date.now();
  if (body.action === "done") {
    const res = await env.DB.prepare(
      "UPDATE feedback SET status = 'done', resolved_at = ? WHERE id = ? AND status = 'new'"
    ).bind(now, id).run();
    if (res.meta.changes !== 1) throw new ApiError(404, "Schon erledigt.");
    return json({ ok: true });
  }
  if (body.action !== "reply") throw new ApiError(400, "Ungültige Aktion.");
  if (typeof body.outcome !== "string" || !Object.hasOwn(OUTCOMES, body.outcome)) throw new ApiError(400, "Bitte einen Status wählen.");
  const reply = typeof body.reply === "string" ? body.reply.normalize("NFC").replace(/\r\n?/g, "\n").trim() : "";
  if ([...reply].length > 2000) throw new ApiError(400, "Bitte höchstens 2000 Zeichen.");
  if (body.outcome === "explained" && !reply) throw new ApiError(400, "Bei „Erklärung“ bitte einen Text schreiben.");
  const row = await env.DB.prepare("SELECT ticket_hash, status FROM feedback WHERE id = ?").bind(id).first();
  if (!row) throw new ApiError(404, "Diese Nachricht gibt es nicht mehr.");
  if (!row.ticket_hash) throw new ApiError(409, "Diese Nachricht kam aus einer älteren App-Version – eine Antwort kommt nicht an.");
  const planned = body.outcome === "planned";
  await env.DB.prepare(
    `UPDATE feedback SET outcome = ?, reply = ?, replied_at = ?, status = ?, resolved_at = ? WHERE id = ?`
  ).bind(body.outcome, reply, now, planned ? "new" : "done", planned ? null : now, id).run();
  return json({ ok: true });
}
