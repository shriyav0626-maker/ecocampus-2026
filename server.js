// server.js - serves /public and issues sequential certificate numbers (MES00001, MES00002, ...)
// Storage: MongoDB if MONGODB_URI is set (use this on free hosts), otherwise data/certificates.json.
const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
app.set('trust proxy', 1); // Render sits behind a proxy; this makes req.ip the visitor's real address
const PORT = process.env.PORT || 3000;
const ORGANIZER_PIN = process.env.ORGANIZER_PIN || 'ecocampus2026'; // set ORGANIZER_PIN on your host
const DATA_DIR = path.join(__dirname, 'data');
const LOG_FILE = path.join(DATA_DIR, 'certificates.json');
const MAX_BULK = 300; // students per batch

// Small body limit everywhere except the organizer-only bulk route, which has its own larger parser.
const smallJson = express.json({ limit: '10kb' });
app.use((req, res, next) => (req.path === '/api/organizer/bulk' ? next() : smallJson(req, res, next)));
app.use(express.static(path.join(__dirname, 'public'))); // only /public is exposed

const fmt = (seq) => 'MES' + String(seq).padStart(5, '0');

/* ---------- Storage option 1: MongoDB (survives restarts and redeploys) ---------- */
async function mongoStore(uri) {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'ecocampus');
  const counters = db.collection('counters');
  const certs = db.collection('certificates');
  return {
    kind: 'MongoDB',
    // Issues one number per item in `list`; returns the numbers in the same order.
    async issueMany(list) {
      // $inc is atomic, so simultaneous requests can never get overlapping numbers
      const doc = await counters.findOneAndUpdate(
        { _id: 'certificate' }, { $inc: { seq: list.length } }, { upsert: true, returnDocument: 'after' }
      );
      const first = doc.seq - list.length + 1;
      const issuedAt = new Date().toISOString();
      const docs = list.map((d, i) => ({ seq: first + i, number: fmt(first + i), ...d, issuedAt }));
      await certs.insertMany(docs);
      return docs.map((d) => d.number);
    },
    list: () => certs.find({}, { projection: { _id: 0 } }).sort({ seq: 1 }).toArray()
  };
}

/* ---------- Storage option 2: local JSON file (fine on your own PC or a host with a persistent disk) ---------- */
function fileStore() {
  let queue = Promise.resolve(); // requests are chained so numbers never repeat
  const readLog = async () => {
    try {
      const list = JSON.parse(await fs.readFile(LOG_FILE, 'utf8'));
      return Array.isArray(list) ? list : [];
    } catch {
      return []; // first run
    }
  };
  return {
    kind: 'local file',
    issueMany(list) {
      const job = queue.then(async () => {
        const log = await readLog();
        let seq = log.length ? log[log.length - 1].seq : 0;
        const issuedAt = new Date().toISOString();
        const numbers = [];
        for (const d of list) {
          seq += 1;
          log.push({ seq, number: fmt(seq), ...d, issuedAt });
          numbers.push(fmt(seq));
        }
        await fs.mkdir(DATA_DIR, { recursive: true });
        await fs.writeFile(LOG_FILE, JSON.stringify(log, null, 2));
        return numbers;
      });
      queue = job.catch(() => {});
      return job;
    },
    list: readLog
  };
}

let store;
const clean = (v, max = 100) => String(v ?? '').trim().slice(0, max);
// PIN check with a simple brute-force guard: 10 wrong attempts from one address locks it for 10 minutes.
const failures = new Map(); // ip -> { count, first }
const LOCK_WINDOW_MS = 10 * 60 * 1000, MAX_FAILURES = 10;
function requirePin(req, res, next) {
  const now = Date.now();
  let f = failures.get(req.ip);
  if (f && now - f.first > LOCK_WINDOW_MS) { failures.delete(req.ip); f = null; }
  if (f && f.count >= MAX_FAILURES) {
    return res.status(429).json({ error: 'Too many wrong PIN attempts. Please try again in a few minutes.' });
  }
  if (req.get('x-organizer-pin') === ORGANIZER_PIN) { failures.delete(req.ip); return next(); }
  if (f) f.count += 1; else failures.set(req.ip, { count: 1, first: now });
  res.status(401).json({ error: 'Wrong PIN' });
}

/* Quiz participants */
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
    const [number] = await store.issueMany([{ name, institution, className, score, total, source: 'quiz' }]);
    res.json({ number });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not issue certificate number' });
  }
});

/* Organizer: bulk certificates for attendees who did not take the quiz */
app.post('/api/organizer/bulk', requirePin, express.json({ limit: '300kb' }), async (req, res) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ error: 'No names received.' });
  if (rows.length > MAX_BULK) return res.status(400).json({ error: `Please send at most ${MAX_BULK} students at a time.` });
  const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.eventDate || '') ? req.body.eventDate : '';

  const cleaned = rows.map((r) => ({
    name: clean(r.name, 60), institution: clean(r.institution, 80), className: clean(r.className, 30)
  }));
  const bad = cleaned.findIndex((r) => !r.name || !r.institution || !r.className);
  if (bad !== -1) return res.status(400).json({ error: `Row ${bad + 1}: name, school and class are all required.` });

  try {
    const numbers = await store.issueMany(
      cleaned.map((r) => ({ ...r, score: 0, total: 0, source: 'bulk', eventDate }))
    );
    res.json({ certificates: cleaned.map((r, i) => ({ ...r, number: numbers[i] })) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not create certificates. Please try again.' });
  }
});

/* Organizer sign-in check (the PIN is sent in a header, never stored in the page) */
app.post('/api/organizer/login', requirePin, (req, res) => res.json({ ok: true }));

app.get('/api/organizer/certificates', requirePin, async (req, res) => {
  try {
    res.json(await store.list());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load certificates' });
  }
});

(async () => {
  try {
    store = process.env.MONGODB_URI ? await mongoStore(process.env.MONGODB_URI) : fileStore();
    app.listen(PORT, () => console.log(`EcoCampus running on port ${PORT} (storage: ${store.kind})`));
  } catch (err) {
    console.error('Could not start:', err.message);
    process.exit(1);
  }
})();
