-- Migration 0020: Grund beim Löschen eines Klassen-Eintrags (freiwillig). Nur additiv (siehe CLAUDE.md).
-- delete_reason: Text des Admins, sehen die Admins („Zuletzt gelöscht“) und die Person, die den Eintrag angelegt hat.
-- delete_notice_pending: 1 = die Person, die ihn angelegt hat, bekommt beim nächsten Öffnen einmal einen Hinweis
-- (nur wenn jemand anderes gelöscht hat); 0 nach „Verstanden“ oder Wiederherstellen.
ALTER TABLE tasks ADD COLUMN delete_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN delete_notice_pending INTEGER NOT NULL DEFAULT 0;
