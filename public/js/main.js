import { FACTS, QUESTIONS } from './data.js';
import { issueCertificateNumber, renderCertificate } from './certificate.js';

const $ = (s) => document.querySelector(s);
const STEPS = ['Register', 'Learn', 'Quiz', 'Result', 'Certificate', 'Pledge'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fresh = () => ({ step: 1, name: '', institution: '', className: '', idx: 0, score: 0, locked: false, certNo: null, issuing: false });
let state = fresh();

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

$('#restart').addEventListener('click', () => {
  state = fresh();
  $('#registerForm').reset();
  document.querySelectorAll('.pledge').forEach((c) => (c.checked = false));
  $('#pledgeMsg').classList.add('hidden');
  goTo(1);
});

/* ---------- Organizer modal ---------- */
let orgData = [];
const modal = $('#organizerModal');
$('#openOrganizer').addEventListener('click', () => { modal.classList.remove('hidden'); $('#pinInput').focus(); });
const closeModal = () => { modal.classList.add('hidden'); $('#pinInput').value = ''; $('#orgResult').classList.add('hidden'); $('#orgError').classList.add('hidden'); orgData = []; };
$('#closeOrganizer').addEventListener('click', closeModal);
modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal(); });

$('#pinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#orgError');
  err.classList.add('hidden');
  try {
    const res = await fetch('/api/organizer/certificates', { headers: { 'x-organizer-pin': $('#pinInput').value } });
    if (res.status === 401) throw new Error('That PIN is not correct.');
    if (!res.ok) throw new Error('Could not load the list. Try again.');
    orgData = await res.json();
    $('#orgCount').textContent = `${orgData.length} certificate${orgData.length === 1 ? '' : 's'} issued`;
    $('#orgRows').innerHTML = orgData.slice().reverse().map((r) => `
      <tr class="border-t border-slate-800"><td class="py-2 pr-3 font-medium">${esc(r.number)}</td><td class="pr-3">${esc(r.name)}</td>
      <td class="pr-3">${esc(r.institution)}</td><td class="pr-3">${esc(r.className)}</td>
      <td class="pr-3">${r.score}/${r.total}</td><td>${esc(new Date(r.issuedAt).toLocaleString('en-IN'))}</td></tr>`).join('');
    $('#orgResult').classList.remove('hidden');
  } catch (ex) {
    err.textContent = ex.message.includes('fetch') ? 'Server not reachable. Start it with npm start.' : ex.message;
    err.classList.remove('hidden');
  }
});

$('#orgCsv').addEventListener('click', () => {
  const cell = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@]/.test(t)) t = "'" + t; // stops spreadsheet formulas from running
    return `"${t.replace(/"/g, '""')}"`;
  };
  const rows = [['Number', 'Name', 'Institution', 'Class', 'Score', 'Total', 'Issued at']]
    .concat(orgData.map((r) => [r.number, r.name, r.institution, r.className, r.score, r.total, r.issuedAt]));
  const blob = new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ecocampus-certificates.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

goTo(1);
