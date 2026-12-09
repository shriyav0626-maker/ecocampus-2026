// server.js - serves /public and issues sequential certificate numbers (MES00001, MES00002, ...)
// Storage: MongoDB if MONGODB_URI is set (use this on free hosts), otherwise data/certificates.json.
const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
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
const requirePin = (req, res, next) =>
  req.get('x-organizer-pin') === ORGANIZER_PIN ? next() : res.status(401).json({ error: 'Wrong PIN' });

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
