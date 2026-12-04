# Klausis 60er – Live-Quiz

Quiz- und Abstimmungs-Website (Slido/Kahoot-Ersatz). Sie braucht nur **Node.js 18 oder neuer** und keine zusätzlichen Pakete.

| Typ | Gäste am Handy | Leinwand |
|---|---|---|
| `sum` | geben eine Zahl ein | **Summe** aller Antworten mit Hochzähl-Animation und Konfetti |
| `poll` | wählen eine feste Antwort | Antworten **nach Häufigkeit gerankt** |
| `quiz` | antworten gegen die Zeit | richtige Antwort, danach **Zwischenstand nach jeder Frage** |

In der Lobby zeigt die Leinwand einen **QR-Code** mit dem Beitritts-Link.

Es gibt zwei Wege, das Quiz zu betreiben:

- **Variante A – online (empfohlen):** Die Website läuft kostenlos bei Render im Internet. Alle Gäste machen mit **ihren eigenen mobilen Daten** mit. Sie brauchen kein gemeinsames WLAN, und Firewall-Probleme mit dem Laptop fallen weg. Link z. B. **`klausi60.onrender.com`**
- **Variante B – lokal:** Die Website läuft auf deinem Laptop. Das funktioniert nur, wenn alle im **gleichen WLAN** sind und der Laptop Verbindungen zulässt.

---

## Variante A: Online-Hosting auf Render (Schritt für Schritt)

Du brauchst nur einen Browser und keine Installation. Rechne mit etwa 15 Minuten.

### Schritt 1 – Zip entpacken
Entpacke `klausi60-quiz.zip`. Darin liegt der Ordner `live-quiz` mit diesem Inhalt:
```
live-quiz/
├── package.json
├── questions.json
├── server.js
├── simulate.js
├── README.md
└── public/
    ├── host.html
    ├── play.html
    ├── qr.js
    └── style.css
```

### Schritt 2 – Code auf GitHub hochladen
1. Gehe auf **https://github.com** und klicke auf **Sign up**, um ein kostenloses Konto anzulegen. Falls du schon eins hast, melde dich an.
2. Klicke oben rechts auf **+** und dann auf **New repository**.
3. Trage folgende Angaben ein:
   - **Repository name:** `klausi60-quiz`
   - **Private** auswählen, damit niemand die Fragen und Antworten vorher sieht.
   - Klicke auf **Create repository**.
4. Auf der nächsten Seite klickst du auf den Link **„uploading an existing file“**.
5. Öffne im Explorer den Ordner `live-quiz` und markiere **alles darin** mit Strg + A: die Dateien **und** den Ordner `public`. Ziehe alles per Drag & Drop in das Browserfenster.
   > ⚠️ Ziehe den **Inhalt** von `live-quiz` hinein, **nicht** den Ordner `live-quiz` selbst. `server.js` muss im Repository ganz oben liegen.
   > Der Ordner `public` lässt sich in Edge und Chrome direkt mit hineinziehen.
6. Klicke unten auf **Commit changes**.
7. Kontrolle: Im Repository müssen jetzt ganz oben `server.js`, `package.json`, `questions.json` und der Ordner `public` stehen.

### Schritt 3 – Website auf Render veröffentlichen
1. Gehe auf **https://render.com**, klicke auf **Get Started** und melde dich mit **GitHub** an. Damit ist dein GitHub-Konto verbunden.
2. Klicke im Dashboard auf **+ New** und dann auf **Web Service**.
3. Wähle **Git Provider → GitHub**. Falls dein Repository fehlt, klicke auf **Configure GitHub**, gib Render Zugriff auf `klausi60-quiz` und wähle es dann aus.
4. Fülle die Einstellungen so aus:

   | Feld | Wert |
   |---|---|
   | **Name** | `klausi60` → daraus wird die Adresse `klausi60.onrender.com`. Ist sie vergeben, hängt Render Zeichen an, z. B. `klausi60-ab12`. |
   | **Language / Runtime** | `Node` |
   | **Branch** | `main` |
   | **Region** | `Frankfurt (EU Central)` |
   | **Root Directory** | leer lassen |
   | **Build Command** | `npm install` |
   | **Start Command** | `node server.js` |
   | **Instance Type** | **Free** |

5. Klappe **Environment Variables** auf und füge eine Variable hinzu:
   - **Key:** `HOST_KEY`
   - **Value:** ein eigenes Passwort für die Moderation, z. B. `klausi-geheim-2026`
6. Klicke auf **Deploy Web Service**. Unten läuft ein Log mit. Nach 1–3 Minuten erscheint **„Your service is live 🎉“**.
7. Oben links unter dem Namen steht jetzt deine Adresse, z. B. `https://klausi60.onrender.com`.

### Schritt 4 – Testen
1. **Moderation** am Laptop öffnen. Hänge dafür dein Passwort an die Adresse an:
   `https://klausi60.onrender.com/host?key=klausi-geheim-2026`
   Du siehst die Lobby mit dem QR-Code und der Adresse.
2. Mit dem **Handy (WLAN aus, mobile Daten an)** den QR-Code scannen und einen Namen eingeben. Der Name erscheint sofort auf dem Laptop.
3. Auf dem Laptop die **Leertaste** drücken und am Handy antworten.
4. **Generalprobe mit 60 Test-Gästen** (optional, braucht Node.js auf dem Laptop). Öffne PowerShell im Ordner `live-quiz` und starte:
   ```powershell
   node simulate.js 60 https://klausi60.onrender.com
   ```
   Danach in der Moderation auf **Reset** klicken und **beide Fragen mit OK bestätigen**. So werden alle Test-Gäste entfernt.

### Wichtig beim kostenlosen Render-Tarif
- **Der Server schläft nach 15 Minuten ohne Aufrufe ein.** Beim nächsten Aufruf braucht er etwa 1 Minute zum Aufwachen und **startet mit leerem Spielstand**.
  → Öffne die Moderationsseite **ca. 10 Minuten vor dem Quiz** und **lass den Tab offen**. Die Seite hält den Server automatisch wach.
- **Während der Feier nichts auf GitHub ändern.** Jede Änderung veröffentlicht die Seite neu und löscht den Spielstand.
- Die Ergebnisse gibt es nur, solange der Server läuft. Lade am Ende den **CSV-Export** herunter, wenn du sie behalten willst.

### Fragen oder richtige Antworten ändern (online)
1. Öffne auf GitHub im Repository die Datei `questions.json` und klicke auf das **Stift-Symbol** (Edit).
2. Ändere den Text und klicke auf **Commit changes**.
3. Render veröffentlicht die Änderung automatisch. Nach etwa 1–2 Minuten ist sie live, und das Log zeigt „Your service is live“.

---

## Variante B: Lokal auf dem Laptop (nur im gleichen WLAN)
1. Installiere **Node.js LTS** von https://nodejs.org.
2. Öffne den Ordner `live-quiz` im Explorer, tippe in die Adressleiste `powershell` und drücke Enter.
3. Starte den Server:
   ```powershell
   $env:HOST_KEY="klausi"; node server.js
   ```
4. Die Konsole zeigt dir:
   - den **Gäste-Link**, z. B. `http://192.168.178.34:3000`
   - den **Moderations-Link** `http://localhost:3000/host?key=klausi`

Voraussetzungen:
- Alle Geräte sind im **gleichen Netz**.
- Die Windows-Firewall lässt **Node.js** zu.
- Das WLAN hat keine *Client-Isolation*.

Auf **Firmenlaptops** blockieren IT-Richtlinien oft eingehende Verbindungen. Dann funktioniert Variante B nicht, und du nimmst Variante A.

---

## Ablauf und Bedienung (Moderationsseite)
- **Leertaste / → / gelber Button** = weiter. Die Reihenfolge ist: Lobby → Frage offen → Auflösung → (beim Quiz) Zwischenstand → nächste Frage → … → Endstand.
- **Jetzt schließen** beendet eine Frage vorzeitig. Quizfragen schließen automatisch, wenn die Zeit abgelaufen ist oder alle geantwortet haben.
- **F** = Vollbild, **H** = Steuerleiste ausblenden
- Ein Klick auf einen Namen in der Lobby entfernt diesen Gast.
- **CSV-Export** lädt alle Antworten und den Endstand herunter (Excel-tauglich).
- **Reset** setzt das Spiel zurück und lädt `questions.json` neu.
- `/screen` ist eine Nur-Anzeige ohne Steuerung, z. B. für einen zweiten Beamer.
- Handys, deren Verbindung kurz abbricht, verbinden sich automatisch neu und behalten ihre Punkte.

## Richtige Antworten eintragen
In `questions.json` steht bei jeder Quizfrage `"correct": null`. Ersetze das durch die Nummer der richtigen Antwort. **Gezählt wird ab 0:**

| Antwort | 1. | 2. | 3. | 4. |
|---|---|---|---|---|
| `"correct":` | `0` | `1` | `2` | `3` |

Solange `null` drinsteht, gibt die Frage 0 Punkte. Die Steuerleiste zeigt dann eine ⚠-Warnung.

## Fehlersuche
| Problem | Lösung |
|---|---|
| Render-Log zeigt `Cannot find module '/opt/render/project/src/server.js'` | Du hast den Ordner `live-quiz` statt seines Inhalts hochgeladen. Trage in Render unter *Settings → Root Directory* `live-quiz` ein, oder lade die Dateien neu hoch. |
| Render-Log zeigt `Konnte questions.json nicht laden` | In `questions.json` steckt ein Tippfehler, z. B. ein fehlendes Komma oder Anführungszeichen. Prüfe die Datei mit https://jsonlint.com. |
| Moderationsseite fragt nach dem Host-Key | Gib den Wert ein, den du bei `HOST_KEY` eingetragen hast. Groß- und Kleinschreibung zählen. |
| Erste Seite lädt etwa 1 Minute | Der Server ist eingeschlafen und wacht gerade auf. Das ist normal beim Free-Tarif. |
| Der QR-Code zeigt eine falsche Adresse | Füge bei Render die Environment-Variable `JOIN_URL` hinzu, z. B. `https://klausi60.onrender.com`. |
