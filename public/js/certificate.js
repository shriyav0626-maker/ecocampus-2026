// Certificate: gets a number from the server (shared sequence) and renders the certificate.
const LOCAL_KEY = 'ecocampus_cert_counter';

const pad = (n) => String(n).padStart(5, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function localNumber() {
  let n = 0;
  try { n = parseInt(localStorage.getItem(LOCAL_KEY) || '0', 10) || 0; } catch (e) {}
  n += 1;
  try { localStorage.setItem(LOCAL_KEY, String(n)); } catch (e) {}
  return 'MES' + pad(n);
}

/** Call once per quiz attempt. Returns the new certificate number (MES00001, MES00002, ...). */
export async function issueCertificateNumber({ name, institution, className, score, total }) {
  try {
    const res = await fetch('/api/certificates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, institution, className, score, total })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data.number) throw new Error('No number returned');
    return data.number;
  } catch (e) {
    console.warn('Server unavailable, using this browser\'s counter:', e);
    return localNumber();
  }
}

/** Shrinks a field's text (in cqw units) until it fits its line, so long names stay on the certificate. */
function fitText(root) {
  root.querySelectorAll('.f > span').forEach((el) => {
    if (!el.clientWidth) return; // hidden: nothing to measure
    const base = parseFloat(el.dataset.base || '0');
    if (!base) return;
    let size = base;
    el.style.fontSize = size + 'cqw';
    while (el.scrollWidth > el.clientWidth + 1 && size > base * 0.45) {
      size -= 0.05;
      el.style.fontSize = size.toFixed(2) + 'cqw';
    }
  });
}

const FONT_SPECS = ['italic 700 20px Lora', '600 20px Lora', '700 20px Lora'];
function fontsReady() {
  if (!document.fonts || !document.fonts.load) return Promise.resolve();
  return Promise.all(FONT_SPECS.map((f) => document.fonts.load(f))).catch(() => {});
}

/**
 * Draws the certificate into `mount` on top of the supplied template. Does not change the number.
 * Returns a promise that resolves once the text has been fitted (so it is safe to print).
 */
export function renderCertificate(mount, { name, institution, className, certNo, date = new Date() }) {
  const dateStr = date.toLocaleDateString('en-GB'); // 05/12/2026
  mount.innerHTML = `
    <div class="cert-wrap">
      <div class="cert" id="certificate">
        <img class="cert-bg" src="assets/certificate-template.jpg" alt="Certificate of Participation template" draggable="false">
        <div class="f f-name"><span data-base="4.4">${esc(name)}</span></div>
        <div class="f f-inst"><span data-base="1.75">${esc(institution)}</span></div>
        <div class="f f-class"><span data-base="1.75">${esc(className)}</span></div>
        <div class="f f-date"><span data-base="1.55">${esc(dateStr)}</span></div>
        <div class="f f-num"><span data-base="1.63">${esc(certNo)}</span></div>
      </div>
    </div>`;
  return new Promise((resolve) => {
    const img = mount.querySelector('.cert-bg');
    const run = () => fontsReady().then(() => requestAnimationFrame(() => { fitText(mount); resolve(); }));
    if (img.complete) run();
    else {
      img.addEventListener('load', run, { once: true });
      img.addEventListener('error', () => resolve(), { once: true });
    }
  });
}
