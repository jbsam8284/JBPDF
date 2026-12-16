/* JB PDF app: screens, page pictures (pdf.js), saving. The engine that builds PDFs is engine.js (pdf-lib).
   Files are held in this page's memory only: they are never uploaded and never written to the browser's storage. */
import * as pdfjsLib from '../lib/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.min.mjs', import.meta.url).href;
const FONTS = new URL('../lib/standard_fonts/', import.meta.url).href;
const E = window.PSEngine, Z = window.PSZip, X = window.PSExamples;
const main = document.getElementById('main');
const SETTINGS = 'ps-settings-v1', THEME = 'ps-theme';
const STEPS = [['files', 'Files'], ['pages', 'Pages'], ['stamp', 'Watermark and numbers'], ['save', 'Save']];
const MAX_FILE = 300 * 1024 * 1024, MAX_PAGES = 3000;

// ---------- helpers ----------
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b, d) => { v = +v; return isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
function sizeText(b) { return b < 1024 ? b + ' bytes' : b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB'; }
function toast(msg, ms) {
  const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms || 3200);
}
function busy(on, text) {
  const b = document.getElementById('busy'); document.getElementById('busy-text').textContent = text || 'Working…'; b.hidden = !on;
}
const tick = () => new Promise(r => setTimeout(r, 0));

// ---------- settings (kept between visits; files are not) ----------
const DEFAULTS = {
  watermark: { on: false, text: 'COPY', size: 60, angle: 45, opacity: 20, color: 'grey', place: 'center', pages: 'all', range: '' },
  numbers: { on: false, format: 'pageof', style: 'arabic', custom: 'Page {n}', pos: 'bc', start: 1, first: 1, size: 10, margin: 10, box: false },
  imageLayout: { size: 'a4', margin: 10, orient: 'auto', quality: 'sharp', brighten: false },
  save: { mode: 'one', which: 'all', name: '', splitMode: 'every', every: 2, ranges: '', names: '', imgFormat: 'png', dpi: 150 }
};
function fresh() { return JSON.parse(JSON.stringify(DEFAULTS)); }
function merge(base, over) {
  const out = JSON.parse(JSON.stringify(base));
  for (const k in over || {}) if (out[k] && typeof out[k] === 'object' && over[k] && typeof over[k] === 'object') {
    for (const j in over[k]) if (j in out[k] && typeof over[k][j] === typeof out[k][j]) out[k][j] = over[k][j];
  }
  return out;
}
function loadSettings() { try { return merge(DEFAULTS, JSON.parse(localStorage.getItem(SETTINGS) || '{}')); } catch (e) { return fresh(); } }
function saveSettings() { try { localStorage.setItem(SETTINGS, JSON.stringify(S.set)); } catch (e) { } }

// ---------- state ----------
const S = { files: [], pages: [], undo: [], set: loadSettings(), example: null, result: null, preview: 1, viewer: -1 };
const fileById = id => S.files.find(f => f.id === id);
function snapshot() { S.undo.push(S.pages.map(p => Object.assign({}, p))); if (S.undo.length > 40) S.undo.shift(); }
function undo() { if (!S.undo.length) return; S.pages = S.undo.pop(); S.result = null; renderStep(); }
function selected() { return S.pages.filter(p => p.sel); }
function pageOf(p) {
  if (p.blank) return 'Blank page';
  const f = fileById(p.src); return f ? (f.type === 'image' ? 'Photo: ' + f.name : f.name + (f.count > 1 ? ', p. ' + (p.index + 1) : '')) : '';
}
function baseName() {
  if (S.set.save.name) return E.safeName(S.set.save.name);
  const f = S.files[0]; if (!f) return 'document';
  return E.safeName(S.files.length > 1 ? f.name.replace(/\.[a-z0-9]+$/i, '') + ' and more' : f.name.replace(/\.[a-z0-9]+$/i, ''));
}

// ---------- reading files ----------
async function addFiles(list) {
  list = Array.from(list || []); if (!list.length) return;
  let added = 0; const problems = [];
  busy(true, 'Opening ' + plural(list.length, 'file', 'files') + '…');
  for (const file of list) {
    try {
      if (file.size > MAX_FILE) throw Object.assign(new Error(), { code: 'big' });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf' || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
      if (S.pages.length >= MAX_PAGES) throw Object.assign(new Error(), { code: 'many' });
      if (isPdf) await addPdf(file.name, bytes); else await addImage(file.name, bytes, file.type);
      added++;
    } catch (e) {
      const why = e.code === 'locked' ? 'it is locked with a password or security settings. Open it in a PDF reader, print it to a new PDF, and add that copy.'
        : e.code === 'big' ? 'it is larger than 300 MB.' : e.code === 'many' ? 'JB PDF takes up to ' + MAX_PAGES + ' pages at a time.'
        : e.code === 'image' ? 'this browser cannot read this kind of picture. Save it as JPG or PNG first.'
        : e.code === 'empty' ? 'it has no pages.' : 'it could not be read as a PDF or a picture.';
      problems.push(file.name + ': ' + why);
    }
    await tick();
  }
  busy(false);
  if (added) { S.result = null; snapshotClear(); }
  if (problems.length) alert('Not added:\n\n' + problems.join('\n'));
  else if (added) toast(plural(added, 'file', 'files') + ' added.');
  renderStep();
}
function snapshotClear() { S.undo = []; }

async function addPdf(name, bytes) {
  const info = await E.loadPdf(bytes);
  const f = { id: uid(), name: name, type: 'pdf', bytes: bytes, size: bytes.length, count: info.count, sizes: info.sizes, lib: info.doc, js: null };
  S.files.push(f);
  for (let i = 0; i < info.count; i++) S.pages.push({ key: uid(), src: f.id, index: i, rot: 0, sel: false });
}
async function decode(bytes, type) {
  const blob = new Blob([bytes], { type: type || 'image/jpeg' });
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch (e) {
    return await new Promise((res, rej) => { const u = URL.createObjectURL(blob), im = new Image(); im.onload = () => { res(im); }; im.onerror = () => rej(Object.assign(new Error(), { code: 'image' })); im.src = u; });
  }
}
async function addImage(name, bytes, type) {
  let bmp;
  try { bmp = await decode(bytes, type); } catch (e) { throw Object.assign(new Error(), { code: 'image' }); }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  if (!w || !h) throw Object.assign(new Error(), { code: 'image' });
  const f = { id: uid(), name: name, type: 'image', bytes: bytes, mime: type, size: bytes.length, count: 1, w: w, h: h, bmp: bmp, prepared: {} };
  S.files.push(f);
  S.pages.push({ key: uid(), src: f.id, index: 0, rot: 0, sel: false });
}

// Picture ready for the PDF: stood up as the phone meant, shrunk, paper made whiter if asked; always JPEG.
async function preparedImage(f) {
  const L = S.set.imageLayout, key = L.quality + '|' + L.brighten;
  if (f.prepared[key]) return f.prepared[key];
  const max = L.quality === 'small' ? 1600 : 2400, k = Math.min(1, max / Math.max(f.w, f.h));
  const w = Math.max(1, Math.round(f.w * k)), h = Math.max(1, Math.round(f.h * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(f.bmp, 0, 0, w, h);
  if (L.brighten) whiten(g, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', L.quality === 'small' ? 0.72 : 0.86));
  const out = { type: 'image', kind: 'jpg', bytes: new Uint8Array(await blob.arrayBuffer()), w: w, h: h };
  f.prepared[key] = out; return out;
}
// Stretch the light and dark ends so the paper comes out near white and the ink dark.
function whiten(g, w, h) {
  const im = g.getImageData(0, 0, w, h), d = im.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 16) hist[(d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8]++;
  let total = 0; for (let i = 0; i < 256; i++) total += hist[i];
  let acc = 0, lo = 0, hi = 255;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.03) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.35) { hi = i; break; } }
  if (hi - lo < 40) return;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = Math.round(Math.pow(Math.min(1, Math.max(0, (i - lo) / (hi - lo))), 1.15) * 255);
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  g.putImageData(im, 0, 0);
}

// ---------- pdf.js: page pictures ----------
function jsDoc(f) {
  if (!f.js) f.js = pdfjsLib.getDocument({ data: f.bytes.slice(), standardFontDataUrl: FONTS, isEvalSupported: false, disableFontFace: false }).promise;
  return f.js;
}
async function renderPdfPage(doc, index, width, extraRot, maxH) {
  const page = await doc.getPage(index + 1);
  const rotation = ((page.rotate + (extraRot || 0)) % 360 + 360) % 360;
  const v1 = page.getViewport({ scale: 1, rotation: rotation });
  let scale = width / v1.width; if (maxH && v1.height * scale > maxH) scale = maxH / v1.height;
  const vp = page.getViewport({ scale: scale * (window.devicePixelRatio > 1 ? 1.5 : 1), rotation: rotation });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return c;
}
function imagePageCanvas(f, width, rot, maxH) {
  const L = S.set.imageLayout, sz = E.imagePageSize(f, L), mg = L.size === 'fit' ? 0 : L.margin * E.MM;
  let k = width / sz[0]; if (maxH && sz[1] * k > maxH) k = maxH / sz[1];
  const c = document.createElement('canvas'); c.width = Math.round(sz[0] * k); c.height = Math.round(sz[1] * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  const bw = (sz[0] - 2 * mg) * k, bh = (sz[1] - 2 * mg) * k, s = Math.min(bw / f.w, bh / f.h);
  g.drawImage(f.bmp, (c.width - f.w * s) / 2, (c.height - f.h * s) / 2, f.w * s, f.h * s);
  return turn(c, rot);
}
function blankCanvas(p, width, maxH) {
  let k = width / (p.w || 595); if (maxH && (p.h || 842) * k > maxH) k = maxH / (p.h || 842);
  const c = document.createElement('canvas'); c.width = Math.round((p.w || 595) * k); c.height = Math.round((p.h || 842) * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return turn(c, p.rot);
}
function turn(c, rot) {
  rot = ((rot || 0) % 360 + 360) % 360; if (!rot) return c;
  const o = document.createElement('canvas'), side = rot === 90 || rot === 270;
  o.width = side ? c.height : c.width; o.height = side ? c.width : c.height;
  const g = o.getContext('2d'); g.translate(o.width / 2, o.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}
async function pageCanvas(p, width, maxH) {
  if (p.blank) return blankCanvas(p, width, maxH);
  const f = fileById(p.src);
  if (f.type === 'image') return imagePageCanvas(f, width, p.rot, maxH);
  return renderPdfPage(await jsDoc(f), p.index, width, p.rot, maxH);
}

// Thumbnails: made once for each page, file and turn, two at a time, only when they come into view.
const thumbs = new Map(), queue = [], BUSY = {}; let running = 0;
function thumbKey(p) {
  if (p.blank) return 'blank|' + p.w + '|' + p.h + '|' + p.rot;
  const f = fileById(p.src), L = S.set.imageLayout;
  return p.src + '|' + p.index + '|' + p.rot + (f && f.type === 'image' ? '|' + L.size + L.margin + L.orient : '');
}
function wantThumb(p, img) {
  const k = thumbKey(p);
  if (thumbs.has(k)) { const t = thumbs.get(k); if (typeof t === 'string') { img.src = t; img.hidden = false; if (img.nextElementSibling) img.nextElementSibling.hidden = true; return; } }
  queue.push({ p: p, k: k }); pump();
}
function pump() {
  while (running < 2 && queue.length) {
    const job = queue.shift();
    if (thumbs.has(job.k) && typeof thumbs.get(job.k) === 'string') { fillThumbs(job.k); continue; }
    if (thumbs.get(job.k) === BUSY) continue;
    thumbs.set(job.k, BUSY); running++;
    pageCanvas(job.p, 150, 166).then(c => new Promise(r => c.toBlob(r, 'image/jpeg', 0.8))).then(b => {
      thumbs.set(job.k, URL.createObjectURL(b)); fillThumbs(job.k);
    }).catch(() => { thumbs.delete(job.k); }).finally(() => { running--; pump(); });
  }
}
function fillThumbs(k) {
  document.querySelectorAll('img[data-tk]').forEach(img => { if (img.dataset.tk === k) { img.src = thumbs.get(k); img.hidden = false; const w = img.nextElementSibling; if (w) w.hidden = true; } });
}
let observer = null;
function watchThumbs() {
  if (observer) observer.disconnect();
  const imgs = document.querySelectorAll('img[data-tk]');
  const go = img => { const p = S.pages.find(x => x.key === img.dataset.key); if (p) wantThumb(p, img); };
  if (!('IntersectionObserver' in window)) { imgs.forEach(go); return; }
  // Watch the frame, not the picture: a hidden picture has no size, so it never counts as on screen.
  observer = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { observer.unobserve(e.target); go(e.target.querySelector('img[data-tk]')); } }), { rootMargin: '300px' });
  imgs.forEach(img => { const t = thumbs.get(img.dataset.tk); if (typeof t === 'string') { img.src = t; img.hidden = false; img.nextElementSibling.hidden = true; } else observer.observe(img.parentElement); });
}

// ---------- building ----------
async function sourcesFor(pages) {
  const src = {};
  for (const p of pages) {
    if (p.blank || src[p.src]) continue;
    const f = fileById(p.src);
    src[p.src] = f.type === 'pdf' ? { type: 'pdf', doc: f.lib } : await preparedImage(f);
  }
  return src;
}
function plain(p) { return p.blank ? { blank: true, w: p.w, h: p.h, rot: p.rot } : { src: p.src, index: p.index, rot: p.rot }; }
async function build(pages, extra) {
  const src = await sourcesFor(pages), st = S.set;
  return E.buildPdf(pages.map(plain), src, Object.assign({ watermark: st.watermark, numbers: st.numbers, imageLayout: st.imageLayout, title: baseName() }, extra || {}));
}
function chosenPages() { return S.set.save.which === 'selected' && selected().length ? selected() : S.pages; }

// ---------- routing ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h === 'about') return renderAbout();
  const m = /^work\/(files|pages|stamp|save)$/.exec(h);
  if (m) return renderStep(m[1]);
  renderHome();
}
let current = 'files';
function go(step) { if (location.hash !== '#/work/' + step) location.hash = '#/work/' + step; else renderStep(step); }

function renderHome() {
  document.title = 'JB PDF';
  const html = [];
  html.push('<section class="hero"><h1>Join, split, sort, stamp and number PDF pages.</h1>' +
    '<p>Put an application together with its certificates, split a scanned bundle into one file per student, mark a circular COPY, number a project report, or turn phone photos into one PDF.</p>' +
    '<div class="hero-actions"><button type="button" class="primary" data-act="add">Add PDFs or photos</button>' +
    (S.files.length ? '<a class="secondary btn" href="#/work/pages">Back to my ' + plural(S.pages.length, 'page', 'pages') + '</a>' : '') + '</div>' +
    '<div class="privacy"><span class="lock" aria-hidden="true">🔒</span><p><strong>Your files never leave this device.</strong> JB PDF has no server. Every page is read, changed and saved inside your browser, and nothing is uploaded, even when you are online.</p></div></section>');
  html.push('<section class="install-banner" id="install-banner" hidden><div><strong>Install JB PDF</strong><p>Add it to your home screen. It works without internet.</p></div><button type="button" class="primary" id="install-main">Install app</button></section>');
  html.push('<h2 class="section-title">What do you want to do?</h2><ul class="tool-grid">');
  [['⧉', 'Join PDFs', 'Several PDFs and photos into one file', 'files'], ['✂', 'Split a PDF', 'Every few pages, by page ranges, or one file a page', 'save:split'],
    ['⟳', 'Sort and turn pages', 'Move, turn, remove or copy out pages', 'pages'], ['©', 'Watermark', 'COPY, DRAFT or your institution’s name across each page', 'stamp'],
    ['#', 'Page numbers', '“Page 1 of 10”, from any page, with i, ii, iii', 'stamp'], ['▣', 'Photos to PDF', 'Phone photos of papers into one A4 PDF', 'files'],
    ['◫', 'Pages to pictures', 'Each page as a PNG or JPG picture', 'save:images']].forEach(t => {
    html.push('<li><button type="button" class="tool-tile" data-act="tool" data-to="' + t[3] + '"><span class="ic" aria-hidden="true">' + t[0] + '</span><strong>' + esc(t[1]) + '</strong><span class="muted small">' + esc(t[2]) + '</span></button></li>');
  });
  html.push('</ul><h2 class="section-title">Try a real-life example</h2><ul class="template-grid">');
  X.forEach(t => {
    html.push('<li><button type="button" class="template" data-act="example" data-id="' + t.id + '"><span class="t-mark" aria-hidden="true">' + esc(t.mark) + '</span><strong>' + esc(t.title) + '</strong><span class="muted small">' + esc(t.blurb) + '</span></button></li>');
  });
  html.push('</ul><p class="footnote">The examples use invented files from an invented college (Sample Institute of Science and Technology); every sample page says so. PDFs locked with a password are not opened. <a href="#/about">How JB PDF works</a></p>');
  main.innerHTML = html.join('');
  refreshInstall();
}

function renderAbout() {
  document.title = 'How it works · JB PDF';
  main.innerHTML = '<article class="prose"><p><a href="#/" class="back">← Home</a></p><h1>How JB PDF works</h1>' +
    '<h2>Nothing is uploaded</h2><p>JB PDF is a web page that runs on your phone or computer. It has no server and no account. When you add a file, the browser reads it from your device into memory; JB PDF changes the pages there and hands the new file back to your device as a download. Your files are not kept after you close the page. Only your choices (such as the watermark text) are remembered, in this browser.</p>' +
    '<h2>Files and pages</h2><p>Add PDFs and photos (JPG, PNG, and on iPhone also HEIC). Every page goes into one list, in the order the files were added. On the Pages step you can drag pages into order on a computer, or use the arrow buttons on a phone; turn pages a quarter at a time; remove pages; copy pages; add a blank page; and select pages by number, such as 1-3, 8, 10-12.</p>' +
    '<h2>Photos</h2><p>Each photo becomes one page: A4, Letter, or the same shape as the photo, with a margin you choose. Photos are stood up the way the phone meant (phones store a note that says which way is up). “Make paper whiter” stretches the colours so grey paper comes out white and ink comes out dark. Photos are shrunk to at most 2400 pixels on the long side (1600 for a smaller file).</p>' +
    '<h2>Watermark</h2><p>The watermark is drawn on each page in a bold type at the angle, size and lightness you pick. The size is a share of the width the text can take across the page, so it looks the same on A4, Letter and landscape pages. It is drawn the right way up even on pages that were turned. A watermark marks a copy; it does not stop anyone from copying or editing the file.</p>' +
    '<h2>Page numbers</h2><p>Numbers can start on any page, with any first number, as 1, 2, 3 or i, ii, iii, at any corner or centre. “of 10” counts up to the last number printed. A white patch behind the number helps it show on scanned pages. Your own wording can use {n} for the number and {total} for the last number, for example “Annexure {n}”.</p>' +
    '<h2>Saving</h2><p>Save everything as one PDF, only the selected pages, several PDFs (every few pages, by page ranges, or one a page, named from a list), or the pages as pictures. Several files come together in one .zip file. On phones, Share sends the file straight to another app.</p>' +
    '<h2>What JB PDF does not do</h2><p>It does not remove passwords, compress files, read the words in scanned pages, or black out text. A black box drawn over words in a PDF often leaves the words underneath, so this is left out on purpose. Typed text in the watermark and page numbers uses English letters, numbers and common signs.</p>' +
    '<h2>Made with</h2><p>pdf-lib (MIT licence) builds the new PDFs and pdf.js (Apache 2.0 licence, from Mozilla) draws the page pictures. Both are inside the app, so it works offline.</p>' +
    '<p class="muted">The example files are invented. Check a file before you send or submit it.</p></article>';
}

function header(step) {
  const tabs = STEPS.map((s, i) => '<a href="#/work/' + s[0] + '" class="tab' + (s[0] === step ? ' active' : '') + '"' + (s[0] === step ? ' aria-current="page"' : '') + '><span class="n">' + (i + 1) + '</span>' + s[1] + '</a>').join('');
  const ex = S.example && X.find(x => x.id === S.example);
  const hint = ex && ex.hints[step] ? '<div class="guide"><p class="eyebrow">Example: ' + esc(ex.title) + '</p><p>' + esc(ex.hints[step]) + '</p></div>' : '';
  return '<div class="dhead"><a href="#/" class="back">← Home</a><div class="title-row"><h1 style="margin:0">' + (S.files.length ? esc(plural(S.pages.length, 'page', 'pages')) + ' from ' + esc(plural(S.files.length, 'file', 'files')) : 'Your files') + '</h1></div>' +
    '<nav class="tabs" aria-label="Steps">' + tabs + '</nav></div>' + hint;
}
function stepNav(step) {
  const i = STEPS.findIndex(s => s[0] === step), prev = STEPS[i - 1], next = STEPS[i + 1];
  return '<div class="step-nav">' + (prev ? '<a class="secondary btn" href="#/work/' + prev[0] + '">← ' + prev[1] + '</a>' : '<span></span>') +
    (next ? '<a class="primary btn" href="#/work/' + next[0] + '">' + next[1] + ' →</a>' : '<span></span>') + '</div>';
}
function renderStep(step) {
  step = step || current; current = step;
  document.title = STEPS.find(s => s[0] === step)[1] + ' · JB PDF';
  let body;
  if (!S.files.length && step !== 'files') body = '<div class="card empty"><p>Add PDFs or photos first.</p><button type="button" class="primary" data-act="add">Add PDFs or photos</button></div>';
  else body = step === 'files' ? viewFiles() : step === 'pages' ? viewPages() : step === 'stamp' ? viewStamp() : viewSave();
  main.innerHTML = header(step) + '<div id="step">' + body + '</div>' + (S.files.length ? stepNav(step) : '');
  if (step === 'pages') { watchThumbs(); bindDrag(); }
  if (step === 'stamp' && S.files.length) schedulePreview(0);
  if (step === 'files') bindDrop();
}

// ---------- step 1: files ----------
function viewFiles() {
  const h = [];
  h.push('<div class="drop card" id="drop"><button type="button" class="primary" data-act="add">Add PDFs or photos</button><p class="muted small">or drop files here. PDF, JPG, PNG. Add as many as you need; they are joined in this order.</p></div>');
  if (S.files.length) {
    const total = S.files.reduce((s, f) => s + f.size, 0);
    h.push('<section class="card"><div class="ov-head"><h2>Files, in order</h2><button type="button" class="link-btn" data-act="clear">Remove all</button></div><ul class="file-list">');
    S.files.forEach((f, i) => {
      const n = S.pages.filter(p => p.src === f.id).length;
      h.push('<li class="file-row"><span class="f-badge' + (f.type === 'image' ? ' img' : '') + '" aria-hidden="true">' + (f.type === 'image' ? 'IMG' : 'PDF') + '</span>' +
        '<div class="f-main"><strong title="' + esc(f.name) + '">' + esc(f.name) + '</strong><span class="muted small">' + (f.type === 'image' ? 'Photo, ' + f.w + ' × ' + f.h + ' pixels' : plural(f.count, 'page', 'pages') + (n !== f.count ? ' (' + n + ' in use)' : '')) + ' · ' + sizeText(f.size) + '</span></div>' +
        '<div class="f-btns"><button type="button" class="icon-btn" data-act="file-up" data-i="' + i + '" aria-label="Move ' + esc(f.name) + ' up"' + (i ? '' : ' disabled') + '>↑</button>' +
        '<button type="button" class="icon-btn" data-act="file-down" data-i="' + i + '" aria-label="Move ' + esc(f.name) + ' down"' + (i < S.files.length - 1 ? '' : ' disabled') + '>↓</button>' +
        '<button type="button" class="icon-btn" data-act="file-del" data-i="' + i + '" aria-label="Remove ' + esc(f.name) + '">✕</button></div></li>');
    });
    h.push('</ul><p class="muted small mt">' + plural(S.pages.length, 'page', 'pages') + ' in all, ' + sizeText(total) + '. Moving a file puts all its pages together again in the new order.</p></section>');
    if (S.files.some(f => f.type === 'image')) {
      const L = S.set.imageLayout;
      h.push('<section class="card"><h2>Photos</h2><div class="opt-grid">' +
        selectField('Page size', 'imageLayout.size', L.size, [['a4', 'A4'], ['letter', 'Letter'], ['legal', 'Legal'], ['fit', 'Same shape as the photo']]) +
        selectField('Page', 'imageLayout.orient', L.orient, [['auto', 'Upright or sideways, to suit the photo'], ['portrait', 'Always upright'], ['landscape', 'Always sideways']]) +
        selectField('Margin', 'imageLayout.margin', String(L.margin), [['0', 'None'], ['5', 'Small (5 mm)'], ['10', 'Normal (10 mm)'], ['20', 'Wide (20 mm)']]) +
        selectField('Picture quality', 'imageLayout.quality', L.quality, [['sharp', 'Sharp (up to 2400 pixels)'], ['small', 'Smaller file (up to 1600 pixels)']]) +
        '</div><label class="check"><input type="checkbox" data-set="imageLayout.brighten"' + (L.brighten ? ' checked' : '') + '> Make paper whiter (for photos of papers)</label></section>');
    }
  } else {
    h.push('<p class="muted">Nothing added yet. Your files stay on this device: JB PDF reads them in the browser and uploads nothing.</p>');
  }
  return h.join('');
}
function selectField(label, path, val, opts) {
  return '<label class="field"><span>' + esc(label) + '</span><select data-set="' + path + '">' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></label>';
}
function bindDrop() {
  const d = document.getElementById('drop'); if (!d) return;
  ['dragenter', 'dragover'].forEach(ev => d.addEventListener(ev, e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) { e.preventDefault(); d.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach(ev => d.addEventListener(ev, () => d.classList.remove('over')));
  d.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
}
function moveFile(i, dir) {
  const j = i + dir; if (j < 0 || j >= S.files.length) return;
  snapshot();
  const t = S.files[i]; S.files[i] = S.files[j]; S.files[j] = t;
  const order = S.files.map(f => f.id), blanks = S.pages.filter(p => p.blank);
  S.pages = order.flatMap(id => S.pages.filter(p => p.src === id)).concat(blanks);
  S.result = null; renderStep();
}
function removeFile(i) {
  const f = S.files[i]; if (!f) return;
  S.files.splice(i, 1); S.pages = S.pages.filter(p => p.src !== f.id); S.undo = []; S.result = null;
  if (f.js) f.js.then(d => d.destroy()).catch(() => {});
  if (!S.files.length) { S.pages = []; S.example = null; }
  renderStep();
}

// ---------- step 2: pages ----------
function viewPages() {
  const sel = selected().length, h = [];
  h.push('<div class="toolbar" role="toolbar" aria-label="Page tools"><span class="count">' + (sel ? sel + ' selected' : plural(S.pages.length, 'page', 'pages')) + '</span>' +
    '<button type="button" class="secondary small-btn" data-act="sel-all">' + (sel === S.pages.length ? 'Select none' : 'Select all') + '</button>' +
    '<form class="sel-range" data-act="sel-range"><label class="sr" for="sel-in">Select pages by number</label><input id="sel-in" type="text" inputmode="numeric" placeholder="e.g. 1-3, 8" autocomplete="off"><button type="submit" class="secondary small-btn">Select</button></form>' +
    '<span class="grow"></span>' +
    '<button type="button" class="secondary small-btn" data-act="undo"' + (S.undo.length ? '' : ' disabled') + '>↶ Undo</button>' +
    '<details class="menu"><summary aria-label="More page tools" title="More">⋯</summary><div class="menu-list"><button type="button" data-act="blank">Add a blank page' + (sel ? ' after the selected pages' : ' at the end') + '</button><button type="button" data-act="reverse">Reverse the order of all pages</button></div></details></div>');
  h.push('<div class="btn-row" style="margin:0 0 12px">' + (sel ? ['<button type="button" class="secondary small-btn" data-act="turn-sel" data-d="-90">⟲ Turn left</button>',
    '<button type="button" class="secondary small-btn" data-act="turn-sel" data-d="90">⟳ Turn right</button>',
    '<button type="button" class="secondary small-btn" data-act="move-start">Move to start</button>',
    '<button type="button" class="secondary small-btn" data-act="move-end">Move to end</button>',
    '<button type="button" class="secondary small-btn" data-act="copy-sel">Copy</button>',
    '<button type="button" class="secondary small-btn" data-act="extract">Save these pages</button>',
    '<button type="button" class="secondary small-btn" data-act="del-sel">Remove</button>'].join('')
    : '<span class="muted small">Tap a page to see it bigger. Tick pages to turn, move, copy, save or remove them together.' + (matchMedia('(pointer: fine)').matches ? ' Drag a page to move it.' : '') + '</span>') +
    '</div>');
  h.push('<ul class="page-grid" id="grid">');
  S.pages.forEach((p, i) => {
    const k = thumbKey(p), r = ((p.rot % 360) + 360) % 360;
    h.push('<li class="ptile' + (p.sel ? ' sel' : '') + '" draggable="true" data-key="' + p.key + '">' +
      '<div class="p-head"><input type="checkbox" data-act="sel" data-key="' + p.key + '" aria-label="Select page ' + (i + 1) + '"' + (p.sel ? ' checked' : '') + '><span class="pn">' + (i + 1) + '</span>' +
      (r ? '<span class="turned">turned ' + r + '°</span>' : '') + '<span class="ps" title="' + esc(pageOf(p)) + '">' + esc(S.files.length > 1 || p.blank ? (p.blank ? 'Blank' : (fileById(p.src) || {}).name) : '') + '</span></div>' +
      '<button type="button" class="thumb" data-act="view" data-key="' + p.key + '" aria-label="See page ' + (i + 1) + ' bigger"><img alt="" data-tk="' + esc(k) + '" data-key="' + p.key + '" hidden><span class="wait">Page ' + (i + 1) + '</span></button>' +
      '<div class="p-btns"><button type="button" class="icon-btn" data-act="left" data-key="' + p.key + '" aria-label="Move page ' + (i + 1) + ' back"' + (i ? '' : ' disabled') + '>◀</button>' +
      '<button type="button" class="icon-btn" data-act="turn" data-key="' + p.key + '" aria-label="Turn page ' + (i + 1) + ' right">⟳</button>' +
      '<button type="button" class="icon-btn" data-act="del" data-key="' + p.key + '" aria-label="Remove page ' + (i + 1) + '">✕</button>' +
      '<button type="button" class="icon-btn" data-act="right" data-key="' + p.key + '" aria-label="Move page ' + (i + 1) + ' on"' + (i < S.pages.length - 1 ? '' : ' disabled') + '>▶</button></div></li>');
  });
  h.push('</ul>');
  if (!S.pages.length) h.push('<div class="card empty"><p>Every page has been removed.</p><button type="button" class="secondary" data-act="undo"' + (S.undo.length ? '' : ' disabled') + '>Undo</button></div>');
  return h.join('');
}
function idx(key) { return S.pages.findIndex(p => p.key === key); }
function changed() { S.result = null; renderStep(); }
function movePage(key, dir) { const i = idx(key), j = i + dir; if (i < 0 || j < 0 || j >= S.pages.length) return; snapshot(); const t = S.pages[i]; S.pages[i] = S.pages[j]; S.pages[j] = t; changed(); focusLater('[data-act="' + (dir < 0 ? 'left' : 'right') + '"][data-key="' + key + '"]'); }
function focusLater(sel) { setTimeout(() => { const el = document.querySelector(sel); if (el && !el.disabled) el.focus(); }, 0); }
function moveGroup(keys, beforeIndex) {
  const set = new Set(keys), moving = S.pages.filter(p => set.has(p.key));
  let count = 0; for (let i = 0; i < beforeIndex; i++) if (set.has(S.pages[i].key)) count++;
  const rest = S.pages.filter(p => !set.has(p.key)), at = Math.max(0, Math.min(rest.length, beforeIndex - count));
  S.pages = rest.slice(0, at).concat(moving, rest.slice(at));
}
let dragKey = null;
function bindDrag() {
  const grid = document.getElementById('grid'); if (!grid) return;
  const clear = () => grid.querySelectorAll('.drop-before,.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
  grid.addEventListener('dragstart', e => {
    const li = e.target.closest && e.target.closest('.ptile'); if (!li) return;
    dragKey = li.dataset.key; li.classList.add('dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); } catch (x) { }
  });
  grid.addEventListener('dragend', () => { dragKey = null; clear(); grid.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging')); });
  grid.addEventListener('dragover', e => {
    if (!dragKey) return; const li = e.target.closest('.ptile'); if (!li) return;
    e.preventDefault(); clear();
    const r = li.getBoundingClientRect(); li.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  });
  grid.addEventListener('drop', e => {
    if (!dragKey) return; const li = e.target.closest('.ptile'); if (!li) return;
    e.preventDefault();
    const r = li.getBoundingClientRect(), after = e.clientX >= r.left + r.width / 2, target = idx(li.dataset.key) + (after ? 1 : 0);
    const dragged = S.pages.find(p => p.key === dragKey), keys = dragged && dragged.sel ? selected().map(p => p.key) : [dragKey];
    snapshot(); moveGroup(keys, target); dragKey = null; changed();
  });
}
function selectByText(text) {
  const r = E.parseRanges(text, S.pages.length);
  if (r.errors.length || !r.ranges.length) { toast(r.errors.length ? 'Pages not found: ' + r.errors.join(', ') + '. There are ' + S.pages.length + ' pages.' : 'Type page numbers, such as 1-3, 8.'); return; }
  const want = new Set(E.rangeList(r.ranges));
  S.pages.forEach((p, i) => { p.sel = want.has(i + 1); });
  renderStep();
}

// Big view
async function openViewer(i) {
  const dlg = document.getElementById('viewer'); S.viewer = i;
  if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  await drawViewer();
}
async function drawViewer() {
  const i = S.viewer, p = S.pages[i], body = document.getElementById('viewer-body');
  if (!p) { closeViewer(); return; }
  document.getElementById('viewer-title').textContent = 'Page ' + (i + 1) + ' of ' + S.pages.length;
  body.innerHTML = '<span class="muted">Drawing the page…</span>';
  const w = Math.min(880, window.innerWidth - 40), maxH = Math.max(320, window.innerHeight - 150);
  try { const c = await pageCanvas(p, w, maxH); if (S.viewer === i) { body.innerHTML = ''; c.style.width = Math.min(w, c.width) + 'px'; body.appendChild(c); } }
  catch (e) { body.innerHTML = '<p>This page could not be drawn. It will still be saved as it is.</p>'; }
}
function closeViewer() { const dlg = document.getElementById('viewer'); if (dlg.open) dlg.close(); S.viewer = -1; if (current === 'pages' && /work\/pages/.test(location.hash)) renderStep(); }
document.getElementById('viewer').addEventListener('click', e => {
  const b = e.target.closest('[data-vact]'); if (!b) { if (e.target.id === 'viewer') closeViewer(); return; }
  const a = b.dataset.vact, i = S.viewer;
  if (a === 'close') closeViewer();
  else if (a === 'prev' && i > 0) { S.viewer--; drawViewer(); }
  else if (a === 'next' && i < S.pages.length - 1) { S.viewer++; drawViewer(); }
  else if (a === 'turn' && S.pages[i]) { snapshot(); S.pages[i].rot = (S.pages[i].rot + 90) % 360; S.result = null; drawViewer(); }
  else if (a === 'delete' && S.pages[i]) { snapshot(); S.pages.splice(i, 1); S.result = null; if (!S.pages.length) closeViewer(); else { S.viewer = Math.min(i, S.pages.length - 1); drawViewer(); } }
});
document.getElementById('viewer').addEventListener('close', () => { if (S.viewer >= 0) { S.viewer = -1; if (/work\/pages/.test(location.hash)) renderStep(); } });

// ---------- step 3: watermark and numbers ----------
const COLOURS = [['grey', 'Grey', '#737373'], ['red', 'Red', '#c71717'], ['blue', 'Blue', '#1a40ad'], ['green', 'Green', '#0d7333'], ['black', 'Black', '#000000']];
function slider(label, path, val, min, max, step, unit) {
  return '<label class="field"><span>' + esc(label) + '</span><span class="slider-row"><input type="range" data-set="' + path + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"><output>' + val + unit + '</output></span></label>';
}
function viewStamp() {
  const w = S.set.watermark, n = S.set.numbers, count = S.pages.length, h = [];
  if (S.preview > count) S.preview = 1;
  h.push('<div class="stamp-grid"><div>');
  // watermark
  h.push('<section class="card"><div class="switch-head"><h2>Watermark</h2><label class="switch"><input type="checkbox" data-set="watermark.on" aria-label="Watermark"' + (w.on ? ' checked' : '') + '><span></span></label></div>' +
    '<div class="' + (w.on ? '' : 'off-body') + '"><label class="field"><span>Text</span><input type="text" data-set="watermark.text" maxlength="60" value="' + esc(w.text) + '"></label>' +
    '<div class="chips">' + ['COPY', 'DRAFT', 'SAMPLE', 'CONFIDENTIAL', 'FOR OFFICE USE ONLY', 'NOT FOR CIRCULATION'].map(t => '<button type="button" class="chip" data-act="wm-text" data-t="' + t + '">' + t + '</button>').join('') + '</div>' +
    '<p class="field-err" id="wm-err" hidden></p>' +
    '<div class="field"><span>Colour</span><div class="swatches">' + COLOURS.map(c => '<button type="button" class="sw" style="--sw:' + c[2] + '" data-act="wm-colour" data-c="' + c[0] + '" aria-label="' + c[1] + '" aria-pressed="' + (w.color === c[0]) + '"></button>').join('') + '</div></div>' +
    slider('Size (share of the page it reaches across)', 'watermark.size', w.size, 15, 100, 5, '%') +
    slider('Angle', 'watermark.angle', w.angle, -90, 90, 5, '°') +
    '<div class="chips" style="margin:-6px 0 8px"><button type="button" class="chip" data-act="wm-angle" data-a="45">Across, rising</button><button type="button" class="chip" data-act="wm-angle" data-a="0">Flat</button><button type="button" class="chip" data-act="wm-angle" data-a="-45">Across, falling</button></div>' +
    slider('Lightness (how strong it shows)', 'watermark.opacity', w.opacity, 5, 100, 5, '%') +
    '<div class="form-grid">' + selectField('Where', 'watermark.place', w.place, [['center', 'Middle of the page'], ['top', 'Near the top'], ['bottom', 'Near the bottom']]) +
    selectField('On which pages', 'watermark.pages', w.pages, [['all', 'Every page'], ['first', 'First page only'], ['range', 'Pages I choose']]) + '</div>' +
    (w.pages === 'range' ? '<label class="field"><span>Pages</span><input type="text" data-set="watermark.range" inputmode="numeric" placeholder="e.g. 1-3, 8" value="' + esc(w.range) + '"><small class="muted">Page numbers as they are now, out of ' + count + '.</small></label>' : '') +
    '</div></section>');
  // numbers
  h.push('<section class="card"><div class="switch-head"><h2>Page numbers</h2><label class="switch"><input type="checkbox" data-set="numbers.on" aria-label="Page numbers"' + (n.on ? ' checked' : '') + '><span></span></label></div>' +
    '<div class="' + (n.on ? '' : 'off-body') + '"><div class="form-grid">' +
    selectField('Wording', 'numbers.format', n.format, [['n', '1'], ['page', 'Page 1'], ['pageof', 'Page 1 of 10'], ['slash', '1 / 10'], ['dash', '- 1 -'], ['custom', 'My own wording']]) +
    selectField('Numbers as', 'numbers.style', n.style, [['arabic', '1, 2, 3'], ['roman', 'i, ii, iii'], ['ROMAN', 'I, II, III']]) + '</div>' +
    (n.format === 'custom' ? '<label class="field"><span>My own wording</span><input type="text" data-set="numbers.custom" maxlength="80" value="' + esc(n.custom) + '"><small class="muted">{n} is the number and {total} the last number, for example “Annexure {n}” or “Sheet {n} of {total}”.</small></label>' : '') +
    '<p class="field-err" id="nb-err" hidden></p>' +
    '<div class="field"><span>Where</span><div class="pos-grid" role="group" aria-label="Where on the page">' +
    [['tl', 'Top left'], ['tc', 'Top middle'], ['tr', 'Top right']].map(posBtn).join('') + '<span class="mid">page</span>' +
    [['bl', 'Bottom left'], ['bc', 'Bottom middle'], ['br', 'Bottom right']].map(posBtn).join('') + '</div></div>' +
    '<div class="form-grid"><label class="field"><span>Start on page</span><input type="number" min="1" max="' + count + '" data-set="numbers.start" value="' + n.start + '"><small class="muted">Pages before it get no number, such as a cover.</small></label>' +
    '<label class="field"><span>First number</span><input type="number" min="0" max="9999" data-set="numbers.first" value="' + n.first + '"></label></div>' +
    slider('Size', 'numbers.size', n.size, 7, 20, 1, ' pt') +
    slider('Distance from the edge', 'numbers.margin', n.margin, 5, 30, 1, ' mm') +
    '<label class="check"><input type="checkbox" data-set="numbers.box"' + (n.box ? ' checked' : '') + '> White patch behind the number (for scanned pages)</label>' +
    '</div></section>');
  h.push('</div><div class="stamp-preview"><section class="card"><h2>How it will look</h2><div class="pv-box" id="pv-box"><span class="muted">Drawing…</span></div>' +
    '<div class="pv-nav"><button type="button" class="secondary small-btn" data-act="pv" data-d="-1" aria-label="Previous page">‹</button>' +
    '<select id="pv-sel" aria-label="Page to show">' + S.pages.map((p, i) => '<option value="' + (i + 1) + '"' + (i + 1 === S.preview ? ' selected' : '') + '>Page ' + (i + 1) + ' of ' + count + '</option>').join('') + '</select>' +
    '<button type="button" class="secondary small-btn" data-act="pv" data-d="1" aria-label="Next page">›</button></div></section></div></div>');
  return h.join('');
}
function posBtn(p) { return '<button type="button" data-act="nb-pos" data-p="' + p[0] + '" aria-label="' + p[1] + '" aria-pressed="' + (S.set.numbers.pos === p[0]) + '">' + (S.set.numbers.pos === p[0] ? '1' : '') + '</button>'; }
let pvTimer = null, pvGen = 0;
function schedulePreview(ms) { clearTimeout(pvTimer); pvTimer = setTimeout(drawPreview, ms == null ? 250 : ms); }
async function drawPreview() {
  const box = document.getElementById('pv-box'); if (!box) return;
  const gen = ++pvGen, i = S.preview - 1, p = S.pages[i]; if (!p) return;
  const we = document.getElementById('wm-err'), ne = document.getElementById('nb-err');
  const wbad = S.set.watermark.on ? E.badChars(S.set.watermark.text) : [], nbad = S.set.numbers.on && S.set.numbers.format === 'custom' ? E.badChars(S.set.numbers.custom) : [];
  if (we) { we.hidden = !wbad.length; we.textContent = wbad.length ? 'These can’t be used: ' + wbad.join(' ') + '. Use English letters, numbers and common signs.' : ''; }
  if (ne) { ne.hidden = !nbad.length; ne.textContent = nbad.length ? 'These can’t be used: ' + nbad.join(' ') + '.' : ''; }
  try {
    const extra = { base: i, total: S.pages.length };
    if (wbad.length) extra.watermark = Object.assign({}, S.set.watermark, { on: false });
    if (nbad.length) extra.numbers = Object.assign({}, S.set.numbers, { on: false });
    const bytes = await build([p], extra);
    if (gen !== pvGen) return;
    const doc = await pdfjsLib.getDocument({ data: bytes, standardFontDataUrl: FONTS, isEvalSupported: false }).promise;
    const c = await renderPdfPage(doc, 0, Math.min(520, box.clientWidth - 24), 0, 560);
    doc.destroy();
    if (gen !== pvGen) return;
    c.style.width = (c.width / (window.devicePixelRatio > 1 ? 1.5 : 1)) + 'px';
    box.innerHTML = ''; box.appendChild(c);
  } catch (e) { if (gen === pvGen) box.innerHTML = '<p class="muted">The preview could not be drawn.</p>'; }
}

// ---------- step 4: save ----------
function splitGroups() {
  const s = S.set.save, list = chosenPages(), n = list.length;
  const plan = E.splitPlan(s.splitMode, s.splitMode === 'every' ? s.every : s.ranges, n);
  const names = E.splitNames(baseName(), plan.groups.length, s.names.split('\n'));
  return { plan: plan, names: names, list: list };
}
function viewSave() {
  const s = S.set.save, sel = selected().length, h = [];
  h.push('<section class="card"><h2>What to save</h2><div class="seg" role="group" aria-label="What to save">' +
    [['one', 'One PDF'], ['split', 'Several PDFs'], ['images', 'Pages as pictures']].map(m => '<button type="button" data-act="mode" data-m="' + m[0] + '" aria-pressed="' + (s.mode === m[0]) + '">' + m[1] + '</button>').join('') + '</div>');
  h.push('<div class="form-grid mt"><label class="field"><span>File name</span><input type="text" data-set="save.name" maxlength="80" placeholder="' + esc(baseName()) + '" value="' + esc(s.name) + '"></label>' +
    selectField('Pages', 'save.which', sel ? s.which : 'all', [['all', 'All ' + S.pages.length + ' pages']].concat(sel ? [['selected', 'Only the ' + plural(sel, 'selected page', 'selected pages')]] : [])) + '</div>');
  const n = chosenPages().length;
  if (s.mode === 'one') {
    h.push('<p class="muted small">' + plural(n, 'page', 'pages') + ' in one PDF' + stampNote() + '.</p>');
  } else if (s.mode === 'split') {
    const g = splitGroups();
    h.push('<div class="field"><span>Split</span><div class="seg" role="group" aria-label="How to split">' +
      [['every', 'Every few pages'], ['ranges', 'By page ranges'], ['each', 'One file a page']].map(m => '<button type="button" data-act="split" data-m="' + m[0] + '" aria-pressed="' + (s.splitMode === m[0]) + '">' + m[1] + '</button>').join('') + '</div></div>');
    if (s.splitMode === 'every') h.push('<label class="field" style="max-width:260px"><span>Pages in each file</span><input type="number" min="1" max="' + n + '" data-set="save.every" value="' + s.every + '"></label>');
    if (s.splitMode === 'ranges') h.push('<label class="field"><span>Page ranges, one file each</span><input type="text" data-set="save.ranges" placeholder="e.g. 1-4, 5-9, 10" value="' + esc(s.ranges) + '"><small class="muted">Separate files with commas. 10- means page 10 to the end.</small></label>' +
      (g.plan.errors.length ? '<p class="field-err">Not understood or past page ' + n + ': ' + esc(g.plan.errors.join(', ')) + '</p>' : ''));
    h.push('<label class="field"><span>File names, one a line (optional)</span><textarea data-set="save.names" rows="4" placeholder="e.g. register numbers or names, in order">' + esc(s.names) + '</textarea><small class="muted">Lines left out get “' + esc(baseName()) + ' part 01” and so on.</small></label>');
    h.push('<h3>' + plural(g.plan.groups.length, 'file', 'files') + stampNote() + '</h3><ul class="split-list">' + g.plan.groups.slice(0, 200).map((gr, i) => '<li><span class="nm">' + esc(g.names[i]) + '</span><span class="pg">' + pagesText(gr) + '</span></li>').join('') + '</ul>');
    if (S.set.numbers.on) h.push('<p class="muted small">Each file is numbered from its own first page.</p>');
  } else {
    h.push('<div class="form-grid">' + selectField('Picture type', 'save.imgFormat', s.imgFormat, [['png', 'PNG (sharp, larger)'], ['jpg', 'JPG (smaller)']]) +
      selectField('Sharpness', 'save.dpi', String(s.dpi), [['72', 'Screen (72 dpi)'], ['100', 'Normal (100 dpi)'], ['150', 'Clear (150 dpi)'], ['200', 'Very clear (200 dpi)'], ['300', 'Print (300 dpi)']]) + '</div>' +
      '<p class="muted small">' + plural(n, 'picture', 'pictures') + stampNote() + (n > 1 ? ', together in one .zip file' : '') + '.</p>');
  }
  h.push('<div class="btn-row"><button type="button" class="primary" data-act="make">' + (s.mode === 'one' ? 'Make the PDF' : s.mode === 'split' ? 'Make the files' : 'Make the pictures') + '</button></div></section>');
  if (S.result) h.push(viewResult());
  return h.join('');
}
function stampNote() {
  const a = []; if (S.set.watermark.on && S.set.watermark.text.trim()) a.push('the watermark “' + S.set.watermark.text.trim() + '”'); if (S.set.numbers.on) a.push('page numbers');
  return a.length ? ', with ' + a.join(' and ') : '';
}
function pagesText(gr) { return gr.length === 1 ? 'page ' + gr[0] : gr.length === gr[gr.length - 1] - gr[0] + 1 ? 'pages ' + gr[0] + '–' + gr[gr.length - 1] : plural(gr.length, 'page', 'pages'); }
function viewResult() {
  const r = S.result, h = ['<section class="card result" id="result"><h2>Ready</h2>'];
  r.items.forEach((it, i) => {
    h.push('<div class="result-row"><span class="nm">' + esc(it.name) + ' <span class="muted small">' + (it.pages ? plural(it.pages, 'page', 'pages') + ' · ' : '') + sizeText(it.blob.size) + '</span></span><span class="btn-row" style="margin:0">' +
      '<button type="button" class="primary small-btn" data-act="dl" data-i="' + i + '">Download</button>' +
      (canShare(it) ? '<button type="button" class="secondary small-btn" data-act="share" data-i="' + i + '">Share</button>' : '') +
      (/pdf$/.test(it.blob.type) ? '<button type="button" class="secondary small-btn" data-act="open" data-i="' + i + '">Open</button>' : '') + '</span></div>');
  });
  if (r.note) h.push('<p class="muted small">' + esc(r.note) + '</p>');
  h.push('<p class="muted small">Made on this device. Check the file before you send or submit it.</p></section>');
  return h.join('');
}
function canShare(it) { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([it.blob], it.name, { type: it.blob.type })] })); } catch (e) { return false; } }

async function make() {
  const s = S.set.save, list = chosenPages();
  if (!list.length) return toast('There are no pages to save.');
  if (S.set.watermark.on && E.badChars(S.set.watermark.text).length) return toast('The watermark has letters JB PDF can’t write. Change it on the Watermark step.');
  try {
    if (s.mode === 'one') {
      busy(true, 'Making the PDF…'); await tick();
      const bytes = await build(list);
      S.result = { items: [{ name: baseName() + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }), pages: list.length }] };
    } else if (s.mode === 'split') {
      const g = splitGroups();
      if (g.plan.errors.length) { busy(false); return toast('Fix the page ranges first: ' + g.plan.errors.join(', ')); }
      if (!g.plan.groups.length) { busy(false); return toast('Type the page ranges for the files.'); }
      const files = [];
      for (let i = 0; i < g.plan.groups.length; i++) {
        busy(true, 'Making file ' + (i + 1) + ' of ' + g.plan.groups.length + '…'); await tick();
        const bytes = await build(g.plan.groups[i].map(x => g.list[x - 1]), { title: g.names[i].replace(/\.pdf$/, '') });
        files.push({ name: g.names[i], data: bytes, pages: g.plan.groups[i].length });
      }
      if (files.length === 1) S.result = { items: [{ name: files[0].name, blob: new Blob([files[0].data], { type: 'application/pdf' }), pages: files[0].pages }] };
      else {
        busy(true, 'Putting ' + files.length + ' files into one .zip…'); await tick();
        const zip = Z.make(files.map(f => ({ name: f.name, data: f.data })));
        S.result = { items: [{ name: baseName() + ' (' + files.length + ' files).zip', blob: new Blob([zip], { type: 'application/zip' }) }].concat(files.map(f => ({ name: f.name, blob: new Blob([f.data], { type: 'application/pdf' }), pages: f.pages }))),
          note: 'The .zip holds all ' + files.length + ' files. Each file is also listed on its own.' };
      }
    } else {
      busy(true, 'Making the pages…'); await tick();
      const bytes = await build(list);
      const doc = await pdfjsLib.getDocument({ data: bytes, standardFontDataUrl: FONTS, isEvalSupported: false }).promise;
      const out = [], pad = Math.max(2, String(doc.numPages).length), type = s.imgFormat === 'jpg' ? 'image/jpeg' : 'image/png';
      for (let i = 1; i <= doc.numPages; i++) {
        busy(true, 'Picture ' + i + ' of ' + doc.numPages + '…'); await tick();
        const page = await doc.getPage(i), vp = page.getViewport({ scale: s.dpi / 72 });
        if (vp.width * vp.height > 40e6) throw Object.assign(new Error(), { code: 'huge' });
        const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        const blob = await new Promise(r => c.toBlob(r, type, 0.88));
        out.push({ name: baseName() + ' page ' + String(i).padStart(pad, '0') + (type === 'image/png' ? '.png' : '.jpg'), blob: blob });
        c.width = c.height = 0;
      }
      doc.destroy();
      if (out.length === 1) S.result = { items: out };
      else {
        const files = []; for (const o of out) files.push({ name: o.name, data: new Uint8Array(await o.blob.arrayBuffer()) });
        S.result = { items: [{ name: baseName() + ' pictures.zip', blob: new Blob([Z.make(files)], { type: 'application/zip' }) }], note: 'The .zip holds ' + out.length + ' pictures, one a page.' };
      }
    }
  } catch (e) {
    busy(false);
    toast(e && e.code === 'chars' ? e.message : e && e.code === 'huge' ? 'A page is too large for that sharpness. Choose a lower one.' : 'The file could not be made. Try again, or remove the last file you added.', 5000);
    console.error(e); return;
  }
  busy(false); renderStep();
  const r = document.getElementById('result'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const urls = [];
function blobUrl(b) { const u = URL.createObjectURL(b); urls.push(u); if (urls.length > 20) URL.revokeObjectURL(urls.shift()); return u; }
function download(it) { const a = document.createElement('a'); a.href = blobUrl(it.blob); a.download = it.name; document.body.appendChild(a); a.click(); a.remove(); }
async function share(it) {
  try { await navigator.share({ files: [new File([it.blob], it.name, { type: it.blob.type })], title: it.name }); }
  catch (e) { if (e && e.name !== 'AbortError') toast('Sharing did not work here. Use Download instead.'); }
}

// ---------- examples ----------
async function startExample(id) {
  const ex = X.find(x => x.id === id); if (!ex) return;
  if (S.files.length && !confirm('This closes the ' + plural(S.files.length, 'file', 'files') + ' you have open and opens the example. Go on?')) return;
  clearAll();
  busy(true, 'Opening the example…');
  try {
    const files = [];
    for (const n of ex.files) {
      const res = await fetch('samples/' + n); if (!res.ok) throw new Error('missing');
      const b = await res.blob(); files.push(new File([b], n, { type: b.type || (/\.pdf$/.test(n) ? 'application/pdf' : 'image/jpeg') }));
    }
    S.set = merge(DEFAULTS, ex.settings); saveSettings();
    busy(false); await addFiles(files);
    S.example = id; if (ex.preview) S.preview = ex.preview; go(ex.step);
  } catch (e) { busy(false); toast('The example files could not be opened. Open JB PDF once with internet, then try again.', 5000); }
}
function clearAll() {
  S.files.forEach(f => { if (f.js) f.js.then(d => d.destroy()).catch(() => {}); });
  S.files = []; S.pages = []; S.undo = []; S.result = null; S.example = null; S.preview = 1;
  thumbs.forEach(v => { if (typeof v === 'string') URL.revokeObjectURL(v); }); thumbs.clear(); queue.length = 0;
}

// ---------- events ----------
function setPath(path, value) {
  const [a, b] = path.split('.'); const cur = S.set[a][b];
  S.set[a][b] = typeof cur === 'number' ? (isFinite(+value) ? +value : cur) : typeof cur === 'boolean' ? !!value : String(value);
  saveSettings();
}
const addInput = document.getElementById('add-file');
addInput.addEventListener('change', () => { const f = addInput.files; if (f && f.length) addFiles(f).then(() => { addInput.value = ''; }); });

main.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t || t.tagName === 'FORM') return;
  const a = t.dataset.act, key = t.dataset.key;
  if (a === 'add') { if (!/work\//.test(location.hash)) go('files'); addInput.click(); }
  else if (a === 'tool') {
    const [step, mode] = t.dataset.to.split(':');
    if (mode) { S.set.save.mode = mode; if (mode === 'split') S.set.save.splitMode = S.set.save.splitMode || 'every'; saveSettings(); }
    if (step === 'stamp') { S.set[t.textContent.indexOf('Page numbers') >= 0 ? 'numbers' : 'watermark'].on = true; saveSettings(); }
    S.example = null;
    if (!S.files.length) { go('files'); addInput.click(); } else go(step);
  }
  else if (a === 'example') startExample(t.dataset.id);
  else if (a === 'clear') { if (confirm('Remove all files from JB PDF? (They stay on your device.)')) { clearAll(); renderStep(); } }
  else if (a === 'file-up') moveFile(+t.dataset.i, -1);
  else if (a === 'file-down') moveFile(+t.dataset.i, 1);
  else if (a === 'file-del') removeFile(+t.dataset.i);
  else if (a === 'sel') { const p = S.pages[idx(key)]; if (p) { p.sel = t.checked; renderStep(); focusLater('input[data-act="sel"][data-key="' + key + '"]'); } }
  else if (a === 'sel-all') { const all = selected().length === S.pages.length; S.pages.forEach(p => { p.sel = !all; }); renderStep(); }
  else if (a === 'undo') undo();
  else if (a === 'left') movePage(key, -1);
  else if (a === 'right') movePage(key, 1);
  else if (a === 'turn') { const p = S.pages[idx(key)]; if (p) { snapshot(); p.rot = (p.rot + 90) % 360; changed(); focusLater('[data-act="turn"][data-key="' + key + '"]'); } }
  else if (a === 'del') { const i = idx(key); if (i >= 0) { snapshot(); S.pages.splice(i, 1); changed(); toast('Page ' + (i + 1) + ' removed. Undo brings it back.'); } }
  else if (a === 'view') openViewer(idx(key));
  else if (a === 'turn-sel') { snapshot(); const d = +t.dataset.d; selected().forEach(p => { p.rot = ((p.rot + d) % 360 + 360) % 360; }); changed(); }
  else if (a === 'move-start') { snapshot(); moveGroup(selected().map(p => p.key), 0); changed(); }
  else if (a === 'move-end') { snapshot(); moveGroup(selected().map(p => p.key), S.pages.length); changed(); }
  else if (a === 'copy-sel') {
    snapshot(); const sel = selected(), last = idx(sel[sel.length - 1].key);
    const copies = sel.map(p => Object.assign({}, p, { key: uid(), sel: false }));
    S.pages.splice(last + 1, 0, ...copies); changed(); toast(plural(copies.length, 'copy', 'copies') + ' added after page ' + (last + 1) + '.');
  }
  else if (a === 'del-sel') { const n = selected().length; snapshot(); S.pages = S.pages.filter(p => !p.sel); changed(); toast(plural(n, 'page', 'pages') + ' removed. Undo brings them back.'); }
  else if (a === 'extract') { S.set.save.mode = 'one'; S.set.save.which = 'selected'; saveSettings(); go('save'); }
  else if (a === 'blank') {
    snapshot(); const sel = selected(), at = sel.length ? idx(sel[sel.length - 1].key) + 1 : S.pages.length;
    const ref = S.pages[Math.max(0, at - 1)], sz = refSize(ref);
    S.pages.splice(at, 0, { key: uid(), blank: true, w: sz[0], h: sz[1], rot: 0, sel: false }); changed(); toast('Blank page added as page ' + (at + 1) + '.');
  }
  else if (a === 'reverse') { snapshot(); S.pages.reverse(); changed(); }
  else if (a === 'wm-text') { S.set.watermark.text = t.dataset.t; S.set.watermark.on = true; saveSettings(); renderStep(); }
  else if (a === 'wm-colour') { S.set.watermark.color = t.dataset.c; saveSettings(); main.querySelectorAll('[data-act="wm-colour"]').forEach(b => b.setAttribute('aria-pressed', b === t)); schedulePreview(); }
  else if (a === 'wm-angle') { S.set.watermark.angle = +t.dataset.a; saveSettings(); const r = main.querySelector('input[data-set="watermark.angle"]'); if (r) { r.value = t.dataset.a; r.nextElementSibling.textContent = t.dataset.a + '°'; } schedulePreview(); }
  else if (a === 'nb-pos') { S.set.numbers.pos = t.dataset.p; S.set.numbers.on = true; saveSettings(); renderStep(); }
  else if (a === 'pv') { const n = S.preview + +t.dataset.d; if (n >= 1 && n <= S.pages.length) { S.preview = n; const s = document.getElementById('pv-sel'); if (s) s.value = n; schedulePreview(0); } }
  else if (a === 'mode') { S.set.save.mode = t.dataset.m; saveSettings(); S.result = null; renderStep(); }
  else if (a === 'split') { S.set.save.splitMode = t.dataset.m; saveSettings(); S.result = null; renderStep(); }
  else if (a === 'make') make();
  else if (a === 'dl') download(S.result.items[+t.dataset.i]);
  else if (a === 'share') share(S.result.items[+t.dataset.i]);
  else if (a === 'open') { const w = window.open(blobUrl(S.result.items[+t.dataset.i].blob), '_blank'); if (!w) download(S.result.items[+t.dataset.i]); }
});
function refSize(p) {
  if (!p || p.blank) return p ? [p.w, p.h] : [595.28, 841.89];
  const f = fileById(p.src); if (!f) return [595.28, 841.89];
  if (f.type === 'image') return E.imagePageSize(f, S.set.imageLayout);
  const s = f.sizes[p.index], r = ((s.rot + p.rot) % 360 + 360) % 360; return r === 90 || r === 270 ? [s.h, s.w] : [s.w, s.h];
}
main.addEventListener('submit', e => {
  const f = e.target.closest('form[data-act="sel-range"]'); if (!f) return;
  e.preventDefault(); selectByText(f.querySelector('input').value);
});
function onSetting(e, final) {
  const el = e.target; if (!el.dataset || !el.dataset.set) return;
  const path = el.dataset.set, v = el.type === 'checkbox' ? el.checked : el.value;
  setPath(path, v);
  if (el.type === 'range' && el.nextElementSibling) el.nextElementSibling.textContent = el.value + (path.endsWith('angle') ? '°' : path.endsWith('size') && path.startsWith('numbers') ? ' pt' : path.endsWith('margin') ? ' mm' : '%');
  S.result = null;
  const rerender = /^(watermark\.on|numbers\.on|watermark\.pages|numbers\.format|save\.which|imageLayout\.|save\.every|save\.ranges|save\.names|save\.imgFormat|save\.dpi)/.test(path);
  if (current === 'stamp') {
    if (/^(watermark\.on|numbers\.on|watermark\.pages|numbers\.format)$/.test(path) && final) renderStep(); else schedulePreview();
  } else if (current === 'files' && /^imageLayout\./.test(path)) { if (final) renderStep(); }
  else if (current === 'save') { if (final && rerender) { const pos = el.selectionStart; renderStep(); const n = main.querySelector('[data-set="' + path + '"]'); if (n && n.type !== 'checkbox' && n.tagName !== 'SELECT') { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { } } } }
}
main.addEventListener('input', e => onSetting(e, false));
main.addEventListener('change', e => {
  if (e.target.id === 'pv-sel') { S.preview = +e.target.value; schedulePreview(0); return; }
  if (e.target.dataset && e.target.dataset.act === 'sel') return;
  onSetting(e, true);
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && current === 'pages' && /work\/pages/.test(location.hash) && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); }
});
// Files dropped anywhere on the page are added too.
document.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) e.preventDefault(); });
document.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length && !e.defaultPrevented) { e.preventDefault(); if (!/work\//.test(location.hash)) go('files'); addFiles(e.dataTransfer.files); } });
window.addEventListener('beforeunload', e => { if (S.files.length && S.result === null && S.pages.length) { e.preventDefault(); e.returnValue = ''; } });

// ---------- theme ----------
const themeBtn = document.getElementById('theme');
function applyTheme(t) {
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
  themeBtn.textContent = t === 'light' ? 'Light' : t === 'dark' ? 'Dark' : 'Auto';
  themeBtn.setAttribute('aria-label', 'Theme: ' + themeBtn.textContent + '. Change theme');
}
themeBtn.addEventListener('click', () => {
  let cur = 'auto'; try { cur = localStorage.getItem(THEME) || 'auto'; } catch (e) { }
  const next = cur === 'auto' ? 'light' : cur === 'light' ? 'dark' : 'auto';
  try { localStorage.setItem(THEME, next); } catch (e) { }
  applyTheme(next);
});
try { applyTheme(localStorage.getItem(THEME) || 'auto'); } catch (e) { applyTheme('auto'); }

// ---------- install ----------
let installPrompt = null, workerReady = !('serviceWorker' in navigator);
const ua = navigator.userAgent || '';
const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function isInstalled() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function refreshInstall() {
  const can = !isInstalled() && ((installPrompt !== null && workerReady) || isIOS);
  const banner = document.getElementById('install-banner'), top = document.getElementById('install-top');
  if (banner) banner.hidden = !can;
  if (top) top.hidden = !can || !!banner;
}
function startInstall() {
  if (installPrompt) { const p = installPrompt; p.prompt(); p.userChoice.then(c => { if (c && c.outcome === 'accepted') installPrompt = null; refreshInstall(); }); return; }
  if (isIOS) { const dlg = document.getElementById('ios-install'); if (dlg && dlg.showModal) dlg.showModal(); else alert('To install: tap Share, then Add to Home Screen.'); }
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; refreshInstall(); });
window.addEventListener('appinstalled', () => { installPrompt = null; refreshInstall(); });
document.addEventListener('click', e => {
  const t = e.target; if (t && (t.id === 'install-main' || t.id === 'install-top')) startInstall();
  document.querySelectorAll('details.menu[open]').forEach(d => { if (!d.contains(t)) d.open = false; });
});
window.addEventListener('hashchange', () => { refreshInstall(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { });
  navigator.serviceWorker.ready.then(() => { workerReady = true; refreshInstall(); });
}

window.addEventListener('hashchange', route);
window.PSApp = { S, addFiles, startExample, make };
route();
