-- Betreiber-Benachrichtigungen: Auswahl Web Push oder Pushover (Wunsch von Nils, für die native Betriebs-App).
-- Genau eine Zeile (id = 1), angelegt beim ersten Speichern auf /betrieb bzw. in der App. Nur der Betreiber
-- liest und schreibt sie (OPERATOR_KEY). Enthält keine Daten von Nutzerinnen und Nutzern.
--   channel          'webpush' (wie bisher, Abos in operator_push_subscriptions) oder 'pushover'
--   pushover_user    User Key aus dem Pushover-Konto
--   pushover_token   API-Token der Pushover-„Application“
--   notify_*         welche Anlässe an Pushover gehen (für Web Push gelten die Schalter pro Gerät)
CREATE TABLE IF NOT EXISTS operator_notify_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  channel TEXT NOT NULL DEFAULT 'webpush' CHECK (channel IN ('webpush', 'pushover')),
  pushover_user TEXT NOT NULL DEFAULT '',
  pushover_token TEXT NOT NULL DEFAULT '',
  notify_feedback INTEGER NOT NULL DEFAULT 1,
  notify_reports INTEGER NOT NULL DEFAULT 1,
  notify_classes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
