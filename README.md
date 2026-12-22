# Nova

Nova ist die Chat-Oberfläche für den TILLBOT-Server unter `https://tillbot.onrender.com`. Anmeldung, Sicherheitsprüfung, Modellliste und KI-Antworten laufen über dessen API; Chatverläufe und persönliche Trainingsbeispiele in dieser Oberfläche bleiben im Browser. Der API-Server verarbeitet Chat-Anfragen mit dem dort konfigurierten KI-Anbieter. Das Frontend muss unter der erlaubten GitHub-Pages-Adresse `https://tulixpro.github.io` bereitgestellt werden.

Die Dateien für die Web-Oberfläche liegen in `public/`. `server.js` und `start.bat` in diesem Repository sind ein separates lokales Backend und werden von der aktuellen, auf GitHub Pages veröffentlichten Oberfläche nicht für Login oder Chat verwendet.

## Oberfläche mit dem TILLBOT-Server verbinden

Die API-Adresse ist in `public/app.js` auf `https://tillbot.onrender.com/api` gesetzt. Veröffentliche die aktualisierten Dateien aus `public/` in dem Repository, das `https://tulixpro.github.io` bereitstellt. Der Server erlaubt diese Origin bereits. Geheimnisse wie `JWT_SECRET` und `GROQ_API_KEY` gehören ausschließlich in die Server-Umgebung, niemals in die GitHub-Pages-Dateien.

Die Anmeldung löst die Challenge des Servers und verwendet ein Bearer-Token im Browser. Bei einer neuen Registrierung wird der Wiederherstellungscode einmal angezeigt; speichere ihn sicher. Der einfache Nova-Admin-Bildschirm ist mit den TILLBOT-Admin-Routen nicht gekoppelt und bleibt deshalb ausgeblendet.

## Frontend auf GitHub Pages veröffentlichen

1. Veröffentliche den **Inhalt** von `public/` als Webseiten-Wurzel des Repositories, das `tulixpro.github.io` bereitstellt (also `index.html`, `app.js`, `styles.css`, Icons, Manifest und Service Worker gemeinsam).
2. Aktiviere GitHub Pages für dieses Repository und warte, bis die Seite erreichbar ist. Beim letzten Abruf lieferte `https://tulixpro.github.io` noch **404**; die Oberfläche ist daher erst nach erfolgreicher Veröffentlichung verfügbar.
3. Öffne die Seite über HTTPS. Die API erlaubt die Origin `https://tulixpro.github.io`; Zugangsdaten und API-Schlüssel werden nicht in die Frontend-Dateien eingetragen.
4. Nach der Veröffentlichung kannst du Nova über den Browser als App installieren.

## Nova als App installieren

Nach dem Anmelden zeigt Nova oben rechts einen Installations-Button, sofern dein Browser die Installation anbietet. Alternativ öffnest du das Browsermenü und wählst „Nova installieren“ beziehungsweise „App installieren“.

Die installierte App läuft in einem eigenen Fenster, ohne Browserleisten. Das `nova-app.svg`-Icon wird für den Desktop-Eintrag verwendet. Für Anmeldung und KI-Antworten muss der TILLBOT-Server erreichbar sein. Der App-Shell-Teil bleibt zusätzlich offline verfügbar; Chat-Anfragen funktionieren offline nicht.

`public/index.html` nicht per Doppelklick (`file://`) öffnen: Anmeldung und Chat benötigen die HTTPS-Seite und den TILLBOT-Server.

## Lokales Backend und Tests

`server.js` und `start.bat` starten ein separates lokales Backend. Die aktuelle Oberfläche ist für den entfernten TILLBOT-Server konfiguriert; das lokale Backend ist nicht mit den aktuellen Login- und Chat-Routen verbunden.

Mit Node.js 22 oder neuer kannst du für die lokalen Quelldateien `npm run check` und `npm test` ausführen. Für die GitHub-Pages-Oberfläche selbst wird kein Node-Prozess benötigt.

## Lokale Modell-Referenz

Dieses Repository enthält weiterhin einen kleinen **TF-IDF-Frage-Antwort-Retriever** in `training-data.js` und `local-model.js`. Die aktuell veröffentlichte Oberfläche verwendet ihn nicht; sie sendet Chat-Anfragen an TILLBOT CORE auf dem entfernten Server.

Eigene Trainingsbeispiele in der Oberfläche werden lokal im Browser gespeichert und bei passenden Fragen vor der Serveranfrage verwendet. Sie trainieren keine Modellgewichte und sind nicht auf anderen Geräten verfügbar.

Die Antwortlänge wird an TILLBOT CORE weitergegeben. Der Gesprächston ist lokal gespeichert, wird vom aktuellen Server-Endpunkt aber nicht ausgewertet.

## Chats verwalten

Im Verlauf kannst du Chats umbenennen, nach Titeln und Nachrichten suchen, einzelne Chats löschen und den geöffneten Chat als Markdown-Datei exportieren. Nova-Antworten lassen sich über **Kopieren** in die Zwischenablage übernehmen. Wenn eine Anfrage fehlschlägt, kannst du die letzte Frage erneut senden, ohne sie doppelt in den Verlauf einzutragen. Chats und Einstellungen liegen weiterhin nur im Browser des jeweiligen Geräts.

## Admin-Bereich

Der Nova-Admin-Bildschirm bleibt ausgeblendet, da seine alten lokalen Admin-Routen nicht dem TILLBOT-Serververtrag entsprechen. Admin-Funktionen verwaltest du über die vom TILLBOT-Projekt bereitgestellte Oberfläche.

## Konten und Schutz

Der TILLBOT-Server verwaltet Konten und prüft Anfragen serverseitig. Das Frontend speichert das Bearer-Token im `localStorage` des Browsers; Chatverläufe und persönliche Einstellungen bleiben lokal in diesem Browserprofil. Sende keine Server-Geheimnisse an GitHub Pages.
