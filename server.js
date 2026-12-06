// server.js - serves /public and issues sequential certificate numbers (MES00001, MES00002, ...)
const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const ORGANIZER_PIN = process.env.ORGANIZER_PIN || 'ecocampus2026'; // change this before the event
const DATA_DIR = path.join(__dirname, 'data');
const LOG_FILE = path.join(DATA_DIR, 'certificates.json');

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public'))); // only /public is exposed

// Requests are chained so two simultaneous submissions never get the same number.
let queue = Promise.resolve();

async function readLog() {
  try {
    const list = JSON.parse(await fs.readFile(LOG_FILE, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // first run
  }
}

const clean = (v, max = 100) => String(v ?? '').trim().slice(0, max);

function issue(details) {
  const job = queue.then(async () => {
    const log = await readLog();
    const last = log.length ? log[log.length - 1].seq : 0;
    const seq = last + 1;
    const number = 'MES' + String(seq).padStart(5, '0');
    log.push({ seq, number, ...details, issuedAt: new Date().toISOString() });
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(LOG_FILE, JSON.stringify(log, null, 2));
    return number;
  });
  queue = job.catch(() => {});
  return job;
}

app.post('/api/certificates', async (req, res) => {
  const name = clean(req.body.name);
  const institution = clean(req.body.institution);
  const className = clean(req.body.className, 40);
  const score = Number.isInteger(req.body.score) ? req.body.score : 0;
  const total = Number.isInteger(req.body.total) ? req.body.total : 0;
  if (!name || !institution || !className) {
    return res.status(400).json({ error: 'name, institution and className are required' });
  }
  try {
    res.json({ number: await issue({ name, institution, className, score, total }) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not issue certificate number' });
  }
});

app.get('/api/organizer/certificates', async (req, res) => {
  if (req.get('x-organizer-pin') !== ORGANIZER_PIN) {
    return res.status(401).json({ error: 'Wrong PIN' });
  }
  res.json(await readLog());
});

app.listen(PORT, () => console.log(`EcoCampus running at http://localhost:${PORT}`));
