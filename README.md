# EcoCampus 2026 – E-Waste Awareness & Challenge

Flow: Register → Learn → Quiz → Result → Certificate → Pledge

## Run it (Windows / VS Code)
1. Install Node.js (LTS) from nodejs.org
2. Open this folder in VS Code, open a terminal and run:
   ```
   npm install
   npm start
   ```
3. Open http://localhost:3000 (do not double-click index.html)

## Certificate numbers
- A number is issued once per quiz attempt: MES00001, MES00002, ...
- The server keeps every issued certificate in `data/certificates.json`, so the sequence is shared by all devices.
- If the server cannot be reached, the browser falls back to its own counter (numbers may then repeat across devices).

## Organizer
Click **Organizer** in the header and enter the PIN to see all certificates and download a CSV.
Default PIN is `ecocampus2026`. Change it before the event:
```
set ORGANIZER_PIN=yourpin&& npm start        (Windows cmd)
$env:ORGANIZER_PIN="yourpin"; npm start      (PowerShell)
```

## Files
- `server.js` – Express server, numbering, organizer API
- `public/index.html` – all six steps and the organizer modal
- `public/js/main.js` – flow, quiz, organizer
- `public/js/certificate.js` – certificate number request and certificate layout
- `public/js/data.js` – quiz questions and learning cards (edit these)
- `public/css/styles.css` – quiz, stepper and certificate styles

## Hosting note
Needs a host that runs Node (Render, Railway, etc.). Free hosts may wipe `data/` on redeploy, which would restart numbering at 1.
