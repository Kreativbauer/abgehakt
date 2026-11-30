-- Migration 0019: Antworten auf Ideen und Fehler – weiterhin anonym. Nur additiv (siehe CLAUDE.md).
-- ticket_hash: SHA-256 einer zufälligen Kennung, die nur auf dem Gerät der Person liegt (localStorage
-- abgehakt.feedback). Darüber fragt die App nach Antworten – ohne Bezug zu Person, Gerät oder Klasse.
-- outcome: '' (noch keine Antwort), 'done' (umgesetzt/behoben), 'planned' (geplant), 'declined' (wird nicht umgesetzt),
-- 'explained' (Erklärung, z. B. kein Fehler). reply: optionaler Antworttext des Betreibers.
ALTER TABLE feedback ADD COLUMN ticket_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback ADD COLUMN outcome TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback ADD COLUMN reply TEXT NOT NULL DEFAULT '';
ALTER TABLE feedback ADD COLUMN replied_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_feedback_ticket ON feedback(ticket_hash);
