import { FACTS, QUESTIONS } from './data.js';
import { issueCertificateNumber, renderCertificate } from './certificate.js';

const $ = (s) => document.querySelector(s);
const STEPS = ['Register', 'Learn', 'Quiz', 'Result', 'Certificate', 'Pledge'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fresh = () => ({ step: 1, name: '', institution: '', className: '', idx: 0, score: 0, locked: false, certNo: null, issuing: false });
const state = fresh();

function icons() { if (window.lucide) window.lucide.createIcons(); }

function goTo(n) {
  state.step = n;
  document.querySelectorAll('.step').forEach((el) => el.classList.toggle('hidden', el.id !== 'step-' + n));
  $('#stepper').innerHTML = STEPS.map((label, i) => {
    const num = i + 1;
    const cls = num === n ? 'active' : num < n ? 'done' : '';
    return `<div class="step-dot ${cls}" ${num === n ? 'aria-current="step"' : ''}><span class="dot">${num < n ? '✓' : num}</span>${label}</div>`;
  }).join('');
  window.scrollTo({ top: 0 });
  icons();
}

/* ---------- Step 1: register ---------- */
$('#registerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#fName').value.trim();
  const institution = $('#fInstitution').value.trim();
  const className = $('#fClass').value.trim();
  if (!name || !institution || !className) { $('#formError').classList.remove('hidden'); return; }
  $('#formError').classList.add('hidden');
  Object.assign(state, { name, institution, className });
  goTo(2);
});

/* ---------- Step 2: learn ---------- */
$('#factsGrid').innerHTML = FACTS.map((f) => `
  <div class="rounded-xl border border-slate-800 bg-slate-900 p-5">
    <i data-lucide="${f.icon}" class="w-6 h-6 text-eco-500 mb-3"></i>
    <h3 class="font-semibold mb-1">${esc(f.title)}</h3>
    <p class="text-sm text-slate-400">${esc(f.text)}</p>
  </div>`).join('');
$('#startQuiz').addEventListener('click', () => { state.idx = 0; state.score = 0; goTo(3); showQuestion(); });

/* ---------- Step 3: quiz ---------- */
function showQuestion() {
  const q = QUESTIONS[state.idx];
  state.locked = false;
  $('#quizCount').textContent = `Question ${state.idx + 1} of ${QUESTIONS.length}`;
  $('#quizScore').textContent = `Score: ${state.score}`;
  $('#quizBar').style.width = (state.idx / QUESTIONS.length) * 100 + '%';
  $('#quizQuestion').textContent = q.q;
  $('#quizOptions').innerHTML = q.options.map((o, i) => `<button class="opt" data-i="${i}">${esc(o)}</button>`).join('');
  $('#quizNext').classList.add('hidden');
  $('#quizNext').textContent = state.idx === QUESTIONS.length - 1 ? 'See my result' : 'Next question';
}

$('#quizOptions').addEventListener('click', (e) => {
  const btn = e.target.closest('.opt');
  if (!btn || state.locked) return;
  state.locked = true;
  const q = QUESTIONS[state.idx];
  const picked = Number(btn.dataset.i);
  if (picked === q.answer) state.score++;
  document.querySelectorAll('.opt').forEach((b) => {
    b.disabled = true;
    const i = Number(b.dataset.i);
    if (i === q.answer) b.classList.add('correct');
    else if (i === picked) b.classList.add('wrong');
  });
  $('#quizScore').textContent = `Score: ${state.score}`;
  $('#quizNext').classList.remove('hidden');
});

$('#quizNext').addEventListener('click', () => {
  if (state.idx < QUESTIONS.length - 1) { state.idx++; showQuestion(); }
  else finishQuiz();
});

/* ---------- Step 4: result + certificate number ---------- */
async function finishQuiz() {
  const total = QUESTIONS.length;
  $('#resScore').textContent = `${state.score} / ${total}`;
  $('#resMessage').textContent = state.score >= 8 ? 'Excellent work. You know your e-waste.'
    : state.score >= 5 ? 'Good effort. You have a solid base.' : 'Thanks for taking part. Read the learning cards again to improve next time.';
  $('#resCert').textContent = 'Preparing your certificate…';
  $('#viewCert').disabled = true;
  goTo(4);
  if (state.score >= 8 && window.confetti) window.confetti({ particleCount: 120, spread: 70, origin: { y: 0.7 } });

  // One attempt = one new number. Guard against double calls.
  if (state.issuing || state.certNo) return;
  state.issuing = true;
  state.certNo = await issueCertificateNumber({
    name: state.name, institution: state.institution, className: state.className,
    score: state.score, total
  });
  state.issuing = false;
  $('#resCert').textContent = `Your certificate number is ${state.certNo}.`;
  $('#viewCert').disabled = false;
}

$('#viewCert').addEventListener('click', () => {
  goTo(5); // show the step first so the text can be measured and fitted
  renderCertificate($('#certMount'), {
    name: state.name, institution: state.institution, className: state.className, certNo: state.certNo
  });
});

/* ---------- Step 5 / 6 ---------- */
$('#printCert').addEventListener('click', () => window.print());
$('#toPledge').addEventListener('click', () => goTo(6));

$('#pledgeBtn').addEventListener('click', () => {
  const n = document.querySelectorAll('.pledge:checked').length;
  const msg = $('#pledgeMsg');
  msg.classList.remove('hidden');
  if (!n) { msg.textContent = 'Tick at least one action to make your pledge.'; return; }
  msg.textContent = `Thank you, ${state.name}. You pledged ${n} action${n > 1 ? 's' : ''}.`;
  if (window.confetti) window.confetti({ particleCount: 100, spread: 80, origin: { y: 0.7 } });
});

/* ---------- Organizer: sign in, then create certificates / see the list ---------- */
const modal = $('#organizerModal');
let orgPin = null; // kept in memory only; cleared on sign out or when the window is closed
let orgData = [];
const MAX_BULK = 300;

const ACTIVE_TAB = ['bg-eco-500', 'text-eco-950'];
const IDLE_TAB = ['text-slate-300', 'hover:bg-slate-800'];
function showTab(name) {
  ['bulk', 'list'].forEach((t) => {
    const on = t === name, btn = $('#tabBtn-' + t);
    $('#tab-' + t).classList.toggle('hidden', !on);
    btn.classList.remove(...ACTIVE_TAB, ...IDLE_TAB);
    btn.classList.add(...(on ? ACTIVE_TAB : IDLE_TAB));
    btn.setAttribute('aria-selected', on);
  });
  if (name === 'list') loadList();
}
$('#tabBtn-bulk').addEventListener('click', () => showTab('bulk'));
$('#tabBtn-list').addEventListener('click', () => showTab('list'));

function showOrganizerScreen() {
  const signedIn = !!orgPin;
  $('#orgLogin').classList.toggle('hidden', signedIn);
  $('#orgPanel').classList.toggle('hidden', !signedIn);
  $('#orgTitle').textContent = signedIn ? 'Organizer' : 'Organizer sign in';
  if (signedIn) showTab('bulk'); else $('#pinInput').focus();
}
function openModal() { modal.classList.remove('hidden'); showOrganizerScreen(); }
function closeModal() { // closing the window also signs out
  modal.classList.add('hidden');
  orgPin = null; orgData = [];
  $('#pinInput').value = '';
  ['#loginError', '#orgError', '#bulkError', '#bulkResult'].forEach((s) => $(s).classList.add('hidden'));
}
$('#openOrganizer').addEventListener('click', openModal);
$('#closeOrganizer').addEventListener('click', closeModal);
$('#signOut').addEventListener('click', closeModal);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal(); });

const networkMsg = 'Server not reachable. Check your internet and try again.';

/* Sign in */
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#loginError'), btn = $('#loginBtn'), pin = $('#pinInput').value;
  err.classList.add('hidden');
  if (!pin) { err.textContent = 'Enter the organizer PIN.'; err.classList.remove('hidden'); return; }
  btn.disabled = true; btn.textContent = 'Signing in…';
  try {
    const res = await fetch('/api/organizer/login', { method: 'POST', headers: { 'x-organizer-pin': pin } });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('That PIN is not correct.');
    if (res.status === 429) throw new Error(data.error || 'Too many attempts. Try again in a few minutes.');
    if (!res.ok) throw new Error('Could not sign in. Try again.');
    orgPin = pin;
    $('#pinInput').value = '';
    showOrganizerScreen();
  } catch (ex) {
    err.textContent = ex instanceof TypeError ? networkMsg : ex.message;
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'Sign in';
  }
});

/* Issued list */
async function loadList() {
  const err = $('#orgError');
  err.classList.add('hidden');
  try {
    const res = await fetch('/api/organizer/certificates', { headers: { 'x-organizer-pin': orgPin } });
    if (res.status === 401) throw new Error('Your session ended. Close this window and sign in again.');
    if (!res.ok) throw new Error('Could not load the list. Try again.');
    orgData = await res.json();
    $('#orgCount').textContent = `${orgData.length} certificate${orgData.length === 1 ? '' : 's'} issued`;
    $('#orgRows').innerHTML = orgData.slice().reverse().map((r) => `
      <tr class="border-t border-slate-800"><td class="py-2 pr-3 font-medium">${esc(r.number)}</td><td class="pr-3">${esc(r.name)}</td>
      <td class="pr-3">${esc(r.institution)}</td><td class="pr-3">${esc(r.className)}</td>
      <td class="pr-3">${r.source === 'bulk' ? 'Attended' : `${r.score}/${r.total}`}</td><td>${esc(new Date(r.issuedAt).toLocaleString('en-IN'))}</td></tr>`).join('');
  } catch (ex) {
    err.textContent = ex instanceof TypeError ? networkMsg : ex.message;
    err.classList.remove('hidden');
  }
}
$('#orgRefresh').addEventListener('click', loadList);

$('#orgCsv').addEventListener('click', () => {
  const cell = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@]/.test(t)) t = "'" + t; // stops spreadsheet formulas from running
    return `"${t.replace(/"/g, '""')}"`;
  };
  const rows = [['Number', 'Name', 'Institution', 'Class', 'Type', 'Score', 'Total', 'Issued at']]
    .concat(orgData.map((r) => [r.number, r.name, r.institution, r.className, r.source === 'bulk' ? 'Attended (no quiz)' : 'Quiz', r.score, r.total, r.issuedAt]));
  const blob = new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ecocampus-certificates.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- Bulk certificates (no quiz) ---------- */
const todayInput = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
$('#bulkDate').value = todayInput();

// Accepts: Name | Name, Class | Name, School, Class   (commas or tabs, so Excel columns can be pasted)
function parseBulk(text, defInstitution, defClass) {
  const rows = [], problems = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const cells = (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) => c.trim());
    if (i === 0 && /^name$/i.test(cells[0])) return; // skip a header row
    let institution = defInstitution, className = defClass;
    if (cells.length === 2) className = cells[1] || defClass;
    else if (cells.length >= 3) { institution = cells[1] || defInstitution; className = cells[2] || defClass; }
    if (!cells[0]) { problems.push(`Line ${i + 1}: name is missing.`); return; }
    if (!institution || !className) { problems.push(`Line ${i + 1} (${cells[0]}): school or class is missing.`); return; }
    rows.push({ name: cells[0].slice(0, 60), institution: institution.slice(0, 80), className: className.slice(0, 30) });
  });
  return { rows, problems };
}

function dateFromInput(v) { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); }

// Draws every certificate into an off-screen sheet; the print CSS shows it one certificate per page.
async function renderBulkSheet(certs, dateVal) {
  let sheet = $('#bulkSheet');
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'bulkSheet';
    sheet.setAttribute('aria-hidden', 'true');
    document.body.appendChild(sheet);
  }
  sheet.innerHTML = '';
  const date = dateFromInput(dateVal);
  await Promise.all(certs.map((c) => {
    const item = document.createElement('div');
    item.className = 'bulk-item';
    sheet.appendChild(item);
    return renderCertificate(item, { name: c.name, institution: c.institution, className: c.className, certNo: c.number, date });
  }));
}

function printBulk() {
  document.body.classList.add('print-bulk');
  window.print();
}
window.addEventListener('afterprint', () => document.body.classList.remove('print-bulk'));

$('#bulkGenerate').addEventListener('click', async () => {
  const err = $('#bulkError'), btn = $('#bulkGenerate');
  const fail = (msg) => { err.textContent = msg; err.classList.remove('hidden'); };
  err.classList.add('hidden');

  if (!orgPin) return fail('Please sign in first.');
  const dateVal = $('#bulkDate').value;
  if (!dateVal) return fail('Choose the date of the programme.');
  const { rows, problems } = parseBulk($('#bulkNames').value, $('#bulkInstitution').value.trim(), $('#bulkClass').value.trim());
  if (problems.length) return fail(problems.slice(0, 4).join(' ') + (problems.length > 4 ? ` …and ${problems.length - 4} more.` : ''));
  if (!rows.length) return fail('Add at least one student name.');
  if (rows.length > MAX_BULK) return fail(`Please do ${MAX_BULK} students at a time. You have ${rows.length}.`);
  if (!confirm(`Create ${rows.length} certificate${rows.length === 1 ? '' : 's'}? This uses up ${rows.length} certificate number${rows.length === 1 ? '' : 's'}.`)) return;

  btn.disabled = true; btn.textContent = 'Creating certificates…';
  try {
    const res = await fetch('/api/organizer/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-organizer-pin': orgPin },
      body: JSON.stringify({ rows, eventDate: dateVal })
    });
    if (res.status === 401) throw new Error('Your session ended. Close this window and sign in again.');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not create the certificates. Try again.');
    await renderBulkSheet(data.certificates, dateVal);
    const first = data.certificates[0].number, last = data.certificates[data.certificates.length - 1].number;
    $('#bulkSummary').textContent = `${data.certificates.length} certificate${data.certificates.length === 1 ? '' : 's'} created: ${first} to ${last}.`;
    $('#bulkResult').classList.remove('hidden');
    printBulk();
  } catch (ex) {
    fail(ex instanceof TypeError ? networkMsg : ex.message);
  } finally {
    btn.disabled = false; btn.textContent = 'Create certificates (PDF)';
  }
});
$('#bulkReprint').addEventListener('click', printBulk);

goTo(1);
