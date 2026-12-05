-- Migration 0022: Hausaufgaben als „freiwillig“ markieren (Wunsch aus der Klasse). Nur additiv (siehe CLAUDE.md).
-- optional = 1: eingetragen, muss aber nicht gemacht werden (nur bei kind = 'homework'; Termine immer 0).
ALTER TABLE tasks ADD COLUMN optional INTEGER NOT NULL DEFAULT 0;
