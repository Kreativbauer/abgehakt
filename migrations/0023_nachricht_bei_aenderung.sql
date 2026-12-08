-- Migration 0023: Nachricht eines Admins beim Bearbeiten eines fremden Klassen-Eintrags (freiwillig). Nur additiv.
-- edit_note: letzte Nachricht an die Person, die den Eintrag angelegt hat (z. B. „Tipp: Links gehen auch“).
-- edit_notice_pending: 1 = diese Person bekommt beim nächsten Öffnen einmal einen Hinweis; 0 nach „Verstanden“.
ALTER TABLE tasks ADD COLUMN edit_note TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN edit_notice_pending INTEGER NOT NULL DEFAULT 0;
