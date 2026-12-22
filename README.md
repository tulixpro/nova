# NOVA 1.0

NOVA 1.0 ist ein KI-Assistent mit dem bisherigen TILLBOT-CORE-Backend. Die Oberfläche bleibt die bestehende NOVA-Oberfläche; Anmeldung, PostgreSQL-Konten, Chat-Anfragen und CORE-Inferenz laufen jetzt über den in diesem Repository enthaltenen Node.js-Server.

## Architektur

- **Frontend:** `index.html`, `styles.css`, `app.js`, PWA-Manifest und Service Worker.
- **Backend:** Express 5 in `server.js`, PostgreSQL-Zugriff in `database.js`.
- **KI:** NOVA CORE verwendet den bisherigen CORE-Chat-Endpunkt und Groq als externen Inferenzanbieter. Standardmodell: `openai/gpt-oss-20b` (über `CORE_MODEL` konfigurierbar).
- **Konten und Chats:** Der TILLBOT-Backend-Unterbau mit PostgreSQL, JWT-Authentifizierung, Rate-Limits, Kontingenten und Sicherheitsprüfungen bleibt erhalten.
- **Altes lokales NOVA-Backend:** Die bisherige lokale Serverimplementierung liegt unverändert in `legacy-local-server.js`; gestartet wird künftig das integrierte Backend über `server.js`.

## Einrichtung / Deployment

Node.js 22 oder neuer und eine PostgreSQL-Datenbank werden benötigt.

1. Installiere Abhängigkeiten mit `npm install`.
2. Lege die unten genannten Umgebungsvariablen im Hosting-Dienst (z. B. Render) an.
3. Starte den Dienst mit `npm start` oder dem Startbefehl `node server.js`.
4. Der Server stellt NOVA 1.0 und die API auf demselben Host bereit. In der Oberfläche wird die API-Adresse automatisch aus der aktuellen Origin gebildet.

### Erforderliche Umgebungsvariablen

- `DATABASE_URL` – PostgreSQL-Verbindungs-URL.
- `JWT_SECRET` – dauerhaftes, zufälliges Geheimnis mit mindestens 32 Zeichen.
- `GROQ_API_KEY` – API-Schlüssel für die CORE-Inferenz. Niemals in Frontend-Dateien eintragen.
- `FRONTEND_ORIGIN` – öffentliche HTTPS-Origin deiner NOVA-Instanz, z. B. die Render-Service-URL.
- `ADMIN_USERNAME` und `ADMIN_SETUP_SECRET` – einmalige Admin-Ersteinrichtung; starkes Geheimnis verwenden und nach dem Setup rotieren/entfernen.

Optionale Variablen:
- `CORE_MODEL` – CORE-Standardmodell (Standard: `openai/gpt-oss-20b`).
- `GROQ_MODEL` – Modell für den separaten allgemeinen Chat-Endpunkt.
- `GROQ_ALLOWED_MODELS` – zusätzliche, freigegebene Modell-IDs, kommasepariert.
- `GROQ_VISION_MODEL` – Modell für Bildanalyse.

**Wichtig:** GitHub Pages kann keinen Node.js-Server ausführen. Für die integrierte Version muss das Repository als Node-Web-Service (z. B. Render) mit PostgreSQL bereitgestellt werden. Zugangsdaten und API-Schlüssel gehören ausschließlich in die Server-Umgebung.

## NOVA CORE

Der bisherige TILLBOT-CORE-Chat ist in NOVA 1.0 integriert und antwortet nun unter dem Namen **NOVA 1.0**. Das zugrunde liegende Sprachmodell wird weiterhin extern über Groq bereitgestellt; es handelt sich nicht um ein von Grund auf neu trainiertes NOVA-Grundmodell. Die lokale TF-IDF-Modellreferenz in `local-model.js` bleibt erhalten, ist aber nicht der aktive CORE-Inferenzpfad.

## Lokale Entwicklung und Prüfungen

```bash
npm install
npm run check
npm test
npm start
```

Der Server lauscht standardmäßig auf Port 3000. Für die lokale Entwicklung kannst du `DATABASE_URL`, `JWT_SECRET` und `GROQ_API_KEY` in einer lokalen `.env` setzen. Die Datei darf nicht eingecheckt werden.

## Oberfläche und vorhandene Funktionen

Die bestehende NOVA-Oberfläche, Chatverläufe, lokale persönliche Trainingsbeispiele, Einstellungen, PWA-Dateien und Icons bleiben erhalten. Die bisherigen serverseitigen Konten und CORE-Funktionen nutzen nach der Umstellung PostgreSQL und den integrierten Backend-Code.
