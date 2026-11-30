// Abgehakt – Start-Wächter (kein Inline-Code, siehe CSP). Läuft vor app.js und geht NICHT über den Service Worker
// (sw.js lässt diese Datei durch).
//
// Warum: Nach längerer Pause gibt es oft eine neue Version. Dann lädt die Seite die neuen Dateien noch über den alten
// Service Worker, während der neue ihn ablöst – Safari bricht dabei manchmal Anfragen ab, app.js kommt nie an und die
// App bliebe auf „Lädt …“. Startet die App nicht innerhalb von 8 Sekunden, lädt dieser Wächter einmal neu (dann ist
// der neue Service Worker fertig und alles kommt an).
"use strict";
(function () {
  var KEY = "abgehakt.bootRetry";
  setTimeout(function () {
    if (window.abgehaktStarted) return;
    try {
      if (sessionStorage.getItem(KEY) === "1") return; // nur ein Versuch pro Sitzung
      sessionStorage.setItem(KEY, "1");
    } catch (e) { /* ohne Speicher trotzdem einmal versuchen */ }
    location.reload();
  }, 8000);
})();
