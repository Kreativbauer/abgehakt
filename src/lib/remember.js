// Ersatz-Anmeldung per Cookie: Safari (iPhone) löscht den Speicher einer Webseite, wenn sie 7 Tage nicht geöffnet
// wurde – damit wäre der Geräte-Schlüssel weg. Vom Server gesetzte Cookies bleiben. Deshalb legt der Server den
// Geräte-Schlüssel jeder Klasse zusätzlich in ein Cookie: HttpOnly (für Skripte unsichtbar), Secure, SameSite=Strict
// und nur für den Pfad /api/me/restore (wird nirgends sonst mitgeschickt). Fehlt in der App die Anmeldung, holt
// POST /api/me/restore sie darüber zurück. Austreten/Klasse löschen entfernt das Cookie wieder.
const PREFIX = "abgehakt_d_";
const PATH = "/api/me/restore";
const MAX_AGE = 400 * 24 * 60 * 60; // 400 Tage (Höchstwert in Chrome)
const MAX_COOKIES = 20;

const nameFor = (classId) => PREFIX + String(classId).replace(/[^A-Za-z0-9-]/g, "");

export function rememberCookie(classId, token) {
  return `${nameFor(classId)}=${token}; Path=${PATH}; Max-Age=${MAX_AGE}; Secure; HttpOnly; SameSite=Strict`;
}

export function forgetCookie(classId) {
  return `${nameFor(classId)}=; Path=${PATH}; Max-Age=0; Secure; HttpOnly; SameSite=Strict`;
}

/** Hängt Set-Cookie-Zeilen an eine Antwort (die Header von json() sind fest, daher neu aufbauen). */
export function withCookies(response, cookies) {
  if (!cookies.length) return response;
  const headers = new Headers(response.headers);
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(response.body, { status: response.status, headers });
}

/** Gemerkte Geräte-Schlüssel aus den Cookies: [{ classId, token }]. */
export function readRemembered(request) {
  const out = [];
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    const token = v.join("=");
    if (k.startsWith(PREFIX) && /^[A-Za-z0-9_-]{20,100}$/.test(token)) out.push({ classId: k.slice(PREFIX.length), token });
    if (out.length >= MAX_COOKIES) break;
  }
  return out;
}
