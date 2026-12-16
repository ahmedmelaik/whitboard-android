// BAM Board — إضافات الشرح: PDF، تسجيل فيديو، ستارة، كشاف، تايمر، دوال، جدول، أقلام مفضلة، مزامنة، تحديث
// الملف ده بيتحمّل بعد app.js وبيستخدم نفس المتغيرات (S, dom, host, ...).

/* =========================================================
   فتح PDF والكتابة عليه
   ========================================================= */

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = src;
    sc.onload = resolve;
    sc.onerror = () => reject(new Error('مقدرتش أحمّل ' + src));
    document.head.appendChild(sc);
  });
}

let pdfjsReady = null;
function loadPdfJs() {
  if (!pdfjsReady) {
    // بنشغّل الـ worker في نفس الصفحة (أضمن مع ملفات البرنامج المحلية)
    pdfjsReady = loadScript('lib/pdf.min.js')
      .then(() => loadScript('lib/pdf.worker.min.js'))
      .then(() => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; return window.pdfjsLib; });
    pdfjsReady.catch(() => { pdfjsReady = null; });
  }
  return pdfjsReady;
}

function pdfProgress(text, frac) {
  const box = $('#pdfProgress');
  if (text == null) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  $('#pdfProgressText').textContent = text;
  $('#pdfProgressBar').style.width = Math.round((frac || 0) * 100) + '%';
}

async function importPdf(bytes, name = 'PDF') {
  let doc;
  try {
    const lib = await loadPdfJs();
    pdfProgress('بفتح الـ PDF...', 0);
    doc = await lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: false }).promise;
  } catch (err) {
    console.error(err);
    pdfProgress(null);
    toast(/password/i.test(err && err.name) ? 'الـ PDF ده عليه باسورد' : 'مقدرتش أفتح ملف الـ PDF ده', 3500);
    return;
  }
  const n = doc.numPages;
  if (n > 150 && !(await confirmDialog(`الملف ده فيه ${n} صفحة، وده هياخد وقت ومساحة. أكمّل؟`, 'كمّل'))) { pdfProgress(null); return; }
  const pages = [];
  try {
    for (let i = 1; i <= n; i++) {
      pdfProgress(`بجهّز صفحة ${i} من ${n}`, (i - 1) / n);
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const orient = vp1.width > vp1.height ? 'landscape' : 'portrait';
      const [pw, ph] = PAGE_SIZES[orient];
      // جودة كويسة للكتابة والزووم من غير ما الملف يتقل قوي
      const longSide = Math.max(vp1.width, vp1.height);
      const scale = Math.min(2400 / longSide, 3);
      const vp = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const src = cv.toDataURL('image/jpeg', 0.86);
      const k = Math.min(pw / vp1.width, ph / vp1.height);
      const w = vp1.width * k, h = vp1.height * k;
      pages.push({ name: '', paper: 'plain', color: '#ffffff', orient, objects: [], bg: { src, x: r1((pw - w) / 2), y: r1((ph - h) / 2), w: r1(w), h: r1(h) } });
      page.cleanup();
    }
  } catch (err) {
    console.error(err);
    pdfProgress(null);
    toast('حصلت مشكلة وأنا بقرا الـ PDF', 3500);
    return;
  }
  pdfProgress(null);
  doc.destroy();
  // لو السبورة الحالية فاضية نحط الصفحات فيها، غير كده نفتح سبورة جديدة باسم الملف
  const empty = S.pages.length === 1 && !S.pages[0].objects.length && !S.pages[0].bg;
  if (empty) {
    S.pages.forEach((p) => { const d = dom.get(p.id); if (d) d.wrap.remove(); dom.delete(p.id); });
    S.pages = pages.map(normalizePage);
    S.name = name; $('#docName').value = name; updateTitle();
    S.cur = 0; S.undo = []; S.redo = [];
    layout(); fitZoom(); changed();
  } else {
    await openBoardData({ name, mode: S.mode, pages }, { fresh: true });
  }
  toast(`اتفتح الـ PDF (${n} ${n > 2 && n < 11 ? 'صفحات' : 'صفحة'}) — اكتب عليه براحتك`, 3000);
}

async function pickPdf() {
  const f = await pickFile('.pdf', [{ name: 'PDF', extensions: ['pdf'] }], 'افتح ملف PDF');
  if (f && f.pdf) importPdf(f.pdf, f.name);
  else if (f) toast('اختار ملف PDF');
}

/* =========================================================
   أقلام مفضلة
   ========================================================= */

const TOOL_LABEL = { pen: 'قلم', brush: 'ريشة', highlighter: 'فسفوري' };

function renderFavs() {
  const box = $('#favs');
  box.innerHTML = '';
  S.favs.forEach((f, i) => {
    const b = document.createElement('button');
    b.className = 'fav' + (S.tool === f.tool && S.color === f.color && S.size === f.size ? ' active' : '');
    b.title = `${TOOL_LABEL[f.tool] || 'قلم'} · سُمك ${f.size} (${i + 1})`;
    const dot = document.createElement('span');
    dot.className = 'fav-dot' + (f.tool === 'highlighter' ? ' hl' : f.tool === 'brush' ? ' brush' : '');
    const sz = clamp(4 + f.size * 0.7, 5, 22);
    dot.style.cssText = `width:${sz}px;height:${f.tool === 'highlighter' ? sz / 2 : sz}px;background:${f.color}`;
    const lbl = document.createElement('small');
    lbl.textContent = i + 1;
    b.append(dot, lbl);
    b.onclick = () => applyFav(i);
    b.oncontextmenu = (e) => { e.preventDefault(); saveFav(i); };
    let lp = 0;
    b.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') lp = setTimeout(() => { lp = -1; saveFav(i); }, 550); });
    b.addEventListener('pointerup', (e) => { if (lp > 0) clearTimeout(lp); if (lp === -1) { e.preventDefault(); } lp = 0; });
    b.addEventListener('pointerleave', () => { if (lp > 0) clearTimeout(lp); lp = 0; });
    box.appendChild(b);
  });
}

function applyFav(i) {
  const f = S.favs[i];
  if (!f) return;
  setTool(f.tool);
  setColor(f.color);
  setSize(f.size);
  renderFavs();
  toast(`${TOOL_LABEL[f.tool]} ${i + 1}`, 900);
}

function saveFav(i) {
  const tool = ['pen', 'brush', 'highlighter'].includes(S.tool) ? S.tool : 'pen';
  S.favs[i] = { tool, color: S.color, size: S.size };
  saveSettings();
  renderFavs();
  toast(`اتحفظ القلم الحالي في رقم ${i + 1} ✓`, 1600);
}

/* =========================================================
   الستارة والكشاف
   ========================================================= */

const curtain = { on: false, top: 0.35 };
const spot = { on: false, x: 0, y: 0, r: 150 };

function toggleCurtain(force) {
  curtain.on = force == null ? !curtain.on : force;
  $('#curtain').classList.toggle('hidden', !curtain.on);
  $('#curtainBtn').classList.toggle('active', curtain.on);
  if (curtain.on) { curtain.top = 0.3; placeCurtain(); toast('اسحب حافة الستارة لتحت عشان تكشف الشرح', 2400); }
}
function placeCurtain() {
  const vh = viewport.clientHeight;
  $('#curtain').style.top = Math.round(curtain.top * vh) + 'px';
}
(() => {
  const h = $('#curtain .curtain-handle');
  let drag = null;
  h.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    h.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, top: curtain.top };
  });
  h.addEventListener('pointermove', (e) => {
    if (!drag) return;
    curtain.top = clamp(drag.top + (e.clientY - drag.y) / viewport.clientHeight, 0, 0.97);
    placeCurtain();
  });
  const end = () => { drag = null; };
  h.addEventListener('pointerup', end);
  h.addEventListener('pointercancel', end);
  window.addEventListener('resize', () => curtain.on && placeCurtain());
})();

function toggleSpot(force) {
  spot.on = force == null ? !spot.on : force;
  $('#spotlight').classList.toggle('hidden', !spot.on);
  $('#spotBtn').classList.toggle('active', spot.on);
  if (spot.on) {
    const r = viewport.getBoundingClientRect();
    if (!spot.x) { spot.x = r.width / 2; spot.y = r.height / 2; }
    placeSpot();
    toast('الكشاف بيمشي مع القلم. Shift + عجلة الماوس لتكبيره أو تصغيره', 2600);
  }
}
function placeSpot() {
  $('#spotlight').style.background = `radial-gradient(circle at ${spot.x}px ${spot.y}px, transparent ${spot.r}px, rgba(6,4,14,.86) ${spot.r + 3}px)`;
}
window.addEventListener('pointermove', (e) => {
  if (!spot.on) return;
  const r = viewport.getBoundingClientRect();
  spot.x = e.clientX - r.left; spot.y = e.clientY - r.top;
  placeSpot();
}, true);
viewport.addEventListener('wheel', (e) => {
  if (!spot.on || !e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  spot.r = clamp(spot.r * (e.deltaY > 0 ? 0.9 : 1.1), 40, 600);
  placeSpot();
}, { capture: true, passive: false });

/* =========================================================
   التايمر
   ========================================================= */

const timer = { on: false, mode: 'down', set: 300, left: 300, up: 0, running: false, last: 0, raf: 0, done: false };

function toggleTimer(force) {
  timer.on = force == null ? !timer.on : force;
  $('#timerBox').classList.toggle('hidden', !timer.on);
  $('#timerBtn').classList.toggle('active', timer.on);
  if (!timer.on) pauseTimer();
  showTimer();
}
const mmss = (sec) => {
  sec = Math.max(0, Math.ceil(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
};
function showTimer() {
  const v = timer.mode === 'down' ? timer.left : timer.up;
  $('#timerTime').textContent = mmss(timer.mode === 'down' ? v : Math.floor(v));
  $('#timerToggle').textContent = timer.running ? 'وقّف' : (timer.mode === 'down' && timer.left < timer.set) || (timer.mode === 'up' && timer.up > 0) ? 'كمّل' : 'ابدأ';
  $('#timerBox').classList.toggle('done', timer.done);
  $('#timerBox').classList.toggle('warn', timer.mode === 'down' && timer.running && timer.left <= 10);
}
function tick(t) {
  if (!timer.running) return;
  const dt = (t - timer.last) / 1000;
  timer.last = t;
  if (timer.mode === 'down') {
    timer.left -= dt;
    if (timer.left <= 0) { timer.left = 0; timer.running = false; timer.done = true; beep(); showTimer(); return; }
  } else timer.up += dt;
  showTimer();
  timer.raf = requestAnimationFrame(tick);
}
function startTimer() {
  if (timer.mode === 'down' && timer.left <= 0) timer.left = timer.set;
  timer.done = false;
  timer.running = true;
  timer.last = performance.now();
  timer.raf = requestAnimationFrame(tick);
  showTimer();
}
function pauseTimer() { timer.running = false; cancelAnimationFrame(timer.raf); showTimer(); }
function resetTimer() { pauseTimer(); timer.left = timer.set; timer.up = 0; timer.done = false; showTimer(); }
function adjTimer(min) {
  if (timer.mode !== 'down') return;
  timer.set = clamp(timer.set + min * 60, 60, 3 * 3600);
  timer.left = clamp(timer.left + min * 60, 0, 3 * 3600);
  if (!timer.running) timer.left = timer.set;
  timer.done = false;
  showTimer();
}
function beep() {
  try {
    const ac = new AudioContext();
    [0, 0.35, 0.7].forEach((d) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d + 0.28);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + d); o.stop(ac.currentTime + d + 0.3);
    });
  } catch { /* ignore */ }
}
$$('#timerMode button').forEach((b) => (b.onclick = () => {
  pauseTimer();
  timer.mode = b.dataset.tmode;
  $$('#timerMode button').forEach((x) => x.classList.toggle('active', x === b));
  $('#timerBox').classList.toggle('mode-up', timer.mode === 'up');
  resetTimer();
}));
// تحريك التايمر بالسحب
(() => {
  const box = $('#timerBox');
  let drag = null;
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = box.getBoundingClientRect(), vr = viewport.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, vr };
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { vr } = drag;
    box.style.left = clamp(e.clientX - drag.dx - vr.left, 0, vr.width - box.offsetWidth) + 'px';
    box.style.top = clamp(e.clientY - drag.dy - vr.top, 0, vr.height - box.offsetHeight) + 'px';
    box.style.right = 'auto';
  });
  box.addEventListener('pointerup', () => { drag = null; });
})();

// Esc بيقفل أدوات العرض الأول
function closePresentTools() {
  if (spot.on) { toggleSpot(false); return true; }
  if (curtain.on) { toggleCurtain(false); return true; }
  return false;
}

/* =========================================================
   رسم الدوال
   ========================================================= */

// محلل بسيط وآمن للمعادلات (من غير eval)
function parseExpr(src) {
  const ar = '٠١٢٣٤٥٦٧٨٩';
  let str = String(src).replace(/[٠-٩]/g, (d) => ar.indexOf(d)).replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/س/g, 'x').replace(/,/g, '.').trim();
  str = str.replace(/^\s*(y|f\s*\(\s*x\s*\)|ص)\s*=\s*/i, '');
  const toks = [];
  const re = /\s*(\d+\.?\d*|\.\d+|[a-zA-Z_]+|[-+*/^()|])/y;
  let m;
  re.lastIndex = 0;
  while (re.lastIndex < str.length) {
    const at = re.lastIndex;
    m = re.exec(str);
    if (!m) { if (/^\s*$/.test(str.slice(at))) break; throw new Error('حرف مش مفهوم: ' + str.slice(at).trim()[0]); }
    toks.push(m[1]);
  }
  const FN = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sign: Math.sign,
  };
  const CONST = { pi: Math.PI, e: Math.E };
  let i = 0;
  const peek = () => toks[i];
  const eat = (t) => { if (toks[i] !== t) throw new Error(`ناقص "${t}"`); i++; };
  const startsAtom = (t) => t != null && (/^[\d.]/.test(t) || /^[a-zA-Z_]/.test(t) || t === '(');
  function expr() {
    let f = term();
    while (peek() === '+' || peek() === '-') {
      const op = toks[i++], a = f, b = term();
      f = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    return f;
  }
  function term() {
    let f = unary();
    for (;;) {
      const t = peek();
      if (t === '*' || t === '/') { i++; const a = f, b = unary(); f = t === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x); }
      else if (startsAtom(t)) { const a = f, b = power(); f = (x) => a(x) * b(x); } // ضرب ضمني: 2x
      else return f;
    }
  }
  function unary() {
    if (peek() === '-') { i++; const a = unary(); return (x) => -a(x); }
    if (peek() === '+') { i++; return unary(); }
    return power();
  }
  function power() {
    const base = atom();
    if (peek() === '^') { i++; const ex = unary(); return (x) => Math.pow(base(x), ex(x)); }
    return base;
  }
  function atom() {
    const t = toks[i++];
    if (t == null) throw new Error('المعادلة ناقصة');
    if (/^[\d.]/.test(t)) { const v = parseFloat(t); return () => v; }
    if (t === '(') { const f = expr(); eat(')'); return f; }
    if (t === '|') { const f = expr(); eat('|'); return (x) => Math.abs(f(x)); }
    const w = t.toLowerCase();
    if (w === 'x') return (x) => x;
    if (w in CONST) { const v = CONST[w]; return () => v; }
    if (w in FN) {
      const fn = FN[w];
      if (peek() === '(') { i++; const a = expr(); eat(')'); return (x) => fn(a(x)); }
      const a = power(); return (x) => fn(a(x));
    }
    // xx أو 2pi مكتوبة لازقة
    if (/^x+$/.test(w)) { const n = w.length; return (x) => Math.pow(x, n); }
    throw new Error(`مش فاهم "${t}"`);
  }
  if (!toks.length) throw new Error('اكتب الدالة');
  const f = expr();
  if (i < toks.length) throw new Error(`مش فاهم "${toks[i]}"`);
  return f;
}

function niceStep(range, target = 10) {
  const raw = range / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

// بيحسب الرسم في مساحة W×H (وحدات الصفحة) ويرجّع العناصر
function buildGraph(opts, W, H) {
  const f = parseExpr(opts.expr);
  let { x0, x1, y0, y1 } = opts;
  if (!(x1 > x0)) throw new Error('مدى x مش مظبوط');
  const N = 600, samples = [];
  for (let k = 0; k <= N; k++) {
    const x = x0 + (x1 - x0) * k / N;
    let y;
    try { y = f(x); } catch { y = NaN; }
    samples.push([x, Number.isFinite(y) ? y : NaN]);
  }
  if (!(Number.isFinite(y0) && Number.isFinite(y1) && y1 > y0)) {
    const ys = samples.map((s) => s[1]).filter(Number.isFinite).sort((a, b) => a - b);
    if (!ys.length) throw new Error('الدالة مش معرّفة في المدى ده');
    let lo = ys[Math.floor(ys.length * 0.02)], hi = ys[Math.ceil(ys.length * 0.98) - 1];
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.12;
    y0 = Math.min(lo - pad, 0 < lo ? lo - pad : lo - pad); y1 = hi + pad;
    if (lo > 0 && lo < (hi - lo) * 0.6) y0 = -pad;
    if (hi < 0 && -hi < (hi - lo) * 0.6) y1 = pad;
  }
  const X = (x) => (x - x0) / (x1 - x0) * W;
  const Y = (y) => H - (y - y0) / (y1 - y0) * H;
  const out = { strokes: [], axes: [], ticks: [], labels: [], grid: [] };
  // المنحنى (بيتقطع عند نقط مش معرفة أو قفزات كبيرة)
  let cur = [];
  const flush = () => { if (cur.length > 1) out.strokes.push(cur); cur = []; };
  for (let k = 0; k < samples.length; k++) {
    const [x, y] = samples[k];
    if (!Number.isFinite(y) || y < y0 - (y1 - y0) * 2 || y > y1 + (y1 - y0) * 2) { flush(); continue; }
    if (cur.length && Math.abs(y - samples[k - 1][1]) > (y1 - y0) * 0.8) flush();
    cur.push([X(x), clamp(Y(y), -H * 0.02, H * 1.02)]);
  }
  flush();
  // قص المنحنى لحدود الرسم
  out.strokes = out.strokes.flatMap((pts) => {
    const parts = []; let seg = [];
    for (const p of pts) { if (p[1] >= -0.5 && p[1] <= H + 0.5) seg.push(p); else { if (seg.length > 1) parts.push(seg); seg = []; } }
    if (seg.length > 1) parts.push(seg);
    return parts;
  });
  const ax = clamp(Y(0), 0, H), ay = clamp(X(0), 0, W);
  out.axes.push([0, ax, W, ax], [ay, H, ay, 0]);
  const sx = niceStep(x1 - x0), sy = niceStep(y1 - y0, 8);
  for (let v = Math.ceil(x0 / sx) * sx; v <= x1 + 1e-9; v += sx) {
    if (Math.abs(v) < sx / 1e6) continue;
    const px = X(v);
    out.grid.push([px, 0, px, H]);
    out.ticks.push([px, ax - 6, px, ax + 6]);
    out.labels.push({ x: px, y: ax + 10, t: +v.toFixed(6) + '', al: 'x' });
  }
  for (let v = Math.ceil(y0 / sy) * sy; v <= y1 + 1e-9; v += sy) {
    if (Math.abs(v) < sy / 1e6) continue;
    const py = Y(v);
    out.grid.push([0, py, W, py]);
    out.ticks.push([ay - 6, py, ay + 6, py]);
    out.labels.push({ x: ay - 10, y: py - 9, t: +v.toFixed(6) + '', al: 'y' });
  }
  return out;
}

const GRAPH_EXAMPLES = ['x^2', '2x + 1', 'sin(x)', 'x^3 - 3x', '1/x', 'sqrt(x)', 'abs(x)', 'e^x', 'ln(x)', '(x-1)(x+2)'];
function openGraph() {
  const ex = $('#graphExamples');
  if (!ex.childElementCount) {
    for (const e of GRAPH_EXAMPLES) {
      const b = document.createElement('button');
      b.className = 'ex-chip'; b.textContent = e; b.dir = 'ltr';
      b.onclick = () => { $('#graphExpr').value = 'y = ' + e; previewGraph(); };
      ex.appendChild(b);
    }
  }
  if (!$('#graphExpr').value) $('#graphExpr').value = 'y = x^2';
  $('#graphModal').classList.remove('hidden');
  previewGraph();
  setTimeout(() => $('#graphExpr').focus(), 30);
}
function graphOpts() {
  const num = (id) => { const v = $(id).value.trim(); return v === '' ? NaN : parseFloat(v); };
  return { expr: $('#graphExpr').value, x0: num('#gxMin'), x1: num('#gxMax'), y0: num('#gyMin'), y1: num('#gyMax'), grid: $('#graphGrid').checked };
}
function previewGraph() {
  const cv = $('#graphPreview');
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  const note = $('#graphNote');
  try {
    const W = cv.width - 30, H = cv.height - 30;
    const g = buildGraph(graphOpts(), W, H);
    ctx.save(); ctx.translate(15, 15);
    if ($('#graphGrid').checked) { ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1; for (const l of g.grid) { ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); ctx.stroke(); } }
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.4;
    for (const l of g.axes) { ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(l[2], l[3]); ctx.stroke(); }
    ctx.strokeStyle = '#7c3aed'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round';
    for (const s of g.strokes) { ctx.beginPath(); s.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke(); }
    ctx.restore();
    note.classList.remove('err');
    note.textContent = 'تقدر تكتب: + − × ÷ ^ ( ) و sin cos tan sqrt abs ln log exp pi. الرسم بيتحط على الصفحة وتقدر تحرّكه وتكبّره بأداة التحديد.';
    return true;
  } catch (err) {
    note.classList.add('err');
    note.textContent = err.message;
    return false;
  }
}
['#graphExpr', '#gxMin', '#gxMax', '#gyMin', '#gyMax', '#graphGrid'].forEach((id) => $(id).addEventListener('input', previewGraph));
$('#graphExpr').addEventListener('keydown', (e) => { if (e.key === 'Enter') doGraph(); });

// مكان فاضي في نص الجزء الظاهر من الصفحة
function viewBox(p, wFrac = 0.6) {
  const [pw, ph] = dims(p);
  const hr = host.getBoundingClientRect();
  const [cx, cy] = clientToPage(hr.left + hr.width / 2, hr.top + hr.height / 2, p);
  const W = pw * wFrac;
  return { cx: clamp(cx, W / 2 + 20, pw - W / 2 - 20), cy: clamp(cy, 120, ph - 120), W };
}

function doGraph() {
  if (!previewGraph()) return;
  const p = curPage();
  const { cx, cy, W } = viewBox(p, 0.62);
  const H = W * 0.68;
  const g = buildGraph(graphOpts(), W, H);
  const ox = cx - W / 2, oy = cy - H / 2;
  const T = (x, y) => [r1(ox + x), r1(oy + y)];
  const objs = [];
  const line = (l, color, size, shape = 'line', extra = {}) => {
    const [a, b] = T(l[0], l[1]), [c, d] = T(l[2], l[3]);
    objs.push({ type: 'shape', shape, color, size, fill: false, dash: false, x1: a, y1: b, x2: c, y2: d, ...extra });
  };
  if ($('#graphGrid').checked) {
    for (const l of g.grid) line(l, '#cbd5e1', 1, 'line', { alpha: 0.8 });
    for (const l of g.ticks) line(l, '#334155', 1.5);
  }
  line(g.axes[0], '#334155', 2.2, 'arrow');
  line(g.axes[1], '#334155', 2.2, 'arrow');
  const color = S.color === '#1a1a1a' ? '#7c3aed' : S.color;
  for (const s of g.strokes) {
    // تقليل النقط
    const pts = [];
    for (const q of s) { const [x, y] = T(q[0], q[1]); const l = pts[pts.length - 1]; if (!l || Math.hypot(l[0] - x, l[1] - y) > 2) pts.push([x, y, 0.5]); }
    const last = T(...s[s.length - 1]);
    pts.push([last[0], last[1], 0.5]);
    if (pts.length > 1) objs.push({ type: 'stroke', tool: 'pen', color, size: Math.max(3, S.size), pts });
  }
  if ($('#graphGrid').checked) {
    for (const lb of g.labels) {
      const [x, y] = T(lb.x, lb.y);
      const fs = 15;
      const w = measureTextW(lb.t, fs);
      // النص متثبّت من اليمين
      objs.push({ type: 'text', color: '#334155', size: 4, fs, text: lb.t, x: r1(lb.al === 'x' ? x + w / 2 : x), y: r1(y) });
    }
  }
  const expr = $('#graphExpr').value.replace(/^\s*(y|ص)\s*=\s*/i, '');
  const [lx, ly] = T(W - 4, 4);
  objs.push({ type: 'text', color, size: 4, fs: 22, text: 'y = ' + expr, x: lx, y: ly });
  $('#graphModal').classList.add('hidden');
  addObjects(p, objs);
}

function measureTextW(t, fs) {
  measureCtx.font = `${fs}px ${FONT}`;
  return measureCtx.measureText(t).width;
}

function addObjects(p, objs) {
  listChange(p, [...p.objects, ...objs]);
  setTool('select');
  setSelection(p, objs);
  toast('تقدر تحرّكه أو تكبّره دلوقتي', 1800);
}

/* =========================================================
   الجدول
   ========================================================= */

function openTable() { $('#tableModal').classList.remove('hidden'); setTimeout(() => $('#tblRows').select(), 30); }
function doTable() {
  const rows = clamp(parseInt($('#tblRows').value, 10) || 3, 1, 30);
  const cols = clamp(parseInt($('#tblCols').value, 10) || 3, 1, 15);
  const p = curPage();
  const [pw] = dims(p);
  const cw = Math.min(150, (pw * 0.8) / cols), rh = 54;
  const W = cw * cols, H = rh * rows;
  const { cx, cy } = viewBox(p, Math.min(0.9, W / pw));
  const x0 = r1(cx - W / 2), y0 = r1(Math.max(40, cy - H / 2));
  const color = S.color, size = Math.max(1.5, Math.min(S.size, 4));
  const objs = [];
  if ($('#tblHead').checked) objs.push({ type: 'shape', shape: 'rect', color: '#a78bfa', size: 0.5, fill: true, dash: false, alpha: 0.28, x1: x0, y1: y0, x2: r1(x0 + W), y2: r1(y0 + rh) });
  objs.push({ type: 'shape', shape: 'rect', color, size, fill: false, dash: false, x1: x0, y1: y0, x2: r1(x0 + W), y2: r1(y0 + H) });
  for (let r = 1; r < rows; r++) objs.push({ type: 'shape', shape: 'line', color, size, fill: false, dash: false, x1: x0, y1: r1(y0 + r * rh), x2: r1(x0 + W), y2: r1(y0 + r * rh) });
  for (let c = 1; c < cols; c++) objs.push({ type: 'shape', shape: 'line', color, size, fill: false, dash: false, x1: r1(x0 + c * cw), y1: y0, x2: r1(x0 + c * cw), y2: r1(y0 + H) });
  $('#tableModal').classList.add('hidden');
  addObjects(p, objs);
  toast('الجدول اتحط. اكتب جواه بأداة النص (T)', 2400);
}

/* =========================================================
   تسجيل الشرح فيديو بالصوت
   ========================================================= */

const rec = { on: false, paused: false, mr: null, chunks: [], stream: null, mic: null, cv: null, raf: 0, start: 0, acc: 0, timer: 0, mime: '', ext: '', q: 1080, pointer: null };

async function openRecord() {
  if (rec.on) return;
  if (!window.MediaRecorder) { toast('التسجيل مش مدعوم هنا'); return; }
  const sel = $('#recMic');
  sel.innerHTML = '<option value="">من غير صوت</option>';
  try {
    // لازم إذن الأول عشان أسماء المايكات تظهر
    const tmp = await navigator.mediaDevices.getUserMedia({ audio: true });
    tmp.getTracks().forEach((t) => t.stop());
  } catch { /* مفيش مايك أو مرفوض */ }
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    devs.filter((d) => d.kind === 'audioinput').forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId; o.textContent = d.label || `مايك ${i + 1}`;
      sel.appendChild(o);
    });
    const saved = localStorage.getItem('bam-rec-mic');
    if (saved != null && [...sel.options].some((o) => o.value === saved)) sel.value = saved;
    else if (sel.options.length > 1) sel.selectedIndex = 1;
  } catch { /* ignore */ }
  $('#recModal').classList.remove('hidden');
}
$$('#recQuality button').forEach((b) => (b.onclick = () => { $$('#recQuality button').forEach((x) => x.classList.toggle('active', x === b)); }));

function pickMime() {
  const list = [
    ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1,opus', 'mp4'], ['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'],
  ];
  return list.find(([m]) => MediaRecorder.isTypeSupported(m)) || ['', 'webm'];
}

async function startRecording() {
  const micId = $('#recMic').value;
  localStorage.setItem('bam-rec-mic', micId);
  rec.q = +($('#recQuality .active') || {}).dataset?.q || 1080;
  $('#recModal').classList.add('hidden');
  let mic = null;
  if (micId !== '') {
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: micId ? { exact: micId } : undefined, echoCancellation: true, noiseSuppression: true } }); }
    catch { toast('مقدرتش أفتح المايك — هسجّل من غير صوت', 3000); }
  }
  // عدّ تنازلي 3 2 1
  const cd = $('#recCount');
  cd.classList.remove('hidden');
  for (const n of [3, 2, 1]) { cd.textContent = n; await new Promise((r) => setTimeout(r, 700)); }
  cd.classList.add('hidden');

  const vr = viewport.getBoundingClientRect();
  const H = rec.q, W = Math.round(H * Math.min(vr.width / vr.height, 2.2) / 2) * 2;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  rec.cv = cv;
  const stream = cv.captureStream(30);
  if (mic) mic.getAudioTracks().forEach((t) => stream.addTrack(t));
  const [mime, ext] = pickMime();
  rec.mime = mime; rec.ext = ext;
  const mr = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: H >= 1080 ? 6e6 : 3.5e6, audioBitsPerSecond: 128000 });
  rec.chunks = [];
  mr.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  mr.onstop = finishRecording;
  Object.assign(rec, { on: true, paused: false, mr, stream, mic, start: performance.now(), acc: 0 });
  mr.start(1000);
  document.body.classList.add('recording');
  $('#recBtn').classList.add('hidden');
  $('#recPill').classList.remove('hidden');
  $('#recPauseBtn').classList.remove('on');
  rec.timer = setInterval(updateRecTime, 250);
  updateRecTime();
  const frame = () => { if (!rec.on) return; drawRecFrame(); rec.raf = requestAnimationFrame(frame); };
  frame();
  // عشان لو الشاشة اتقفلت أو الصفحة مش ظاهرة: نرسم كمان كل 100ms
  rec.bgTimer = setInterval(() => { if (document.hidden) drawRecFrame(); }, 100);
}

function recElapsed() { return rec.acc + (rec.paused ? 0 : performance.now() - rec.start); }
function updateRecTime() { $('#recTime').textContent = mmss(recElapsed() / 1000); }

function toggleRecPause() {
  if (!rec.on) return;
  if (rec.paused) { rec.mr.resume(); rec.start = performance.now(); rec.paused = false; }
  else { rec.mr.pause(); rec.acc += performance.now() - rec.start; rec.paused = true; }
  $('#recPauseBtn').classList.toggle('on', rec.paused);
  $('#recPill').classList.toggle('paused', rec.paused);
  updateRecTime();
}

function stopRecording() {
  if (!rec.on) return;
  rec.on = false;
  cancelAnimationFrame(rec.raf);
  clearInterval(rec.timer); clearInterval(rec.bgTimer);
  if (rec.mr.state !== 'inactive') rec.mr.stop();
}

async function finishRecording() {
  rec.stream.getTracks().forEach((t) => t.stop());
  if (rec.mic) rec.mic.getTracks().forEach((t) => t.stop());
  document.body.classList.remove('recording');
  $('#recBtn').classList.remove('hidden');
  $('#recPill').classList.add('hidden');
  $('#recPill').classList.remove('paused');
  const blob = new Blob(rec.chunks, { type: rec.mime || 'video/webm' });
  rec.chunks = [];
  if (!blob.size) { toast('التسجيل فاضي'); return; }
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
  const name = `${sanitize(S.name) || 'شرح'} - ${stamp}.${rec.ext}`;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const saved = await saveOne(name, [{ name: 'فيديو', extensions: [rec.ext] }], bytes, blob.type);
  if (saved) toast('الفيديو اتحفظ ✓', 3000);
  else if (await confirmDialog('مش هتحفظ الفيديو؟ لو قفلت التسجيل هيضيع.', 'احفظه')) {
    const again = await saveOne(name, [{ name: 'فيديو', extensions: [rec.ext] }], bytes, blob.type);
    if (again) toast('الفيديو اتحفظ ✓', 3000);
  }
}

// بنرسم اللي ظاهر في مساحة السبورة على كانفاس التسجيل
function drawRecFrame(cv = rec.cv) {
  const ctx = cv.getContext('2d');
  const vr = viewport.getBoundingClientRect();
  const k = Math.min(cv.width / vr.width, cv.height / vr.height);
  const ox = (cv.width - vr.width * k) / 2, oy = (cv.height - vr.height * k) / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--rec-bg').trim() || '#16112b';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(k, 0, 0, k, ox, oy);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, vr.width, vr.height); ctx.clip();
  for (const p of S.pages) {
    const d = dom.get(p.id);
    if (!d || !d.active || d.wrap.style.display === 'none') continue;
    const r = d.live.getBoundingClientRect();
    if (r.bottom < vr.top || r.top > vr.bottom || r.right < vr.left || r.left > vr.right) continue;
    const x = r.left - vr.left, y = r.top - vr.top;
    ctx.fillStyle = p.color;
    ctx.fillRect(x, y, r.width, r.height);
    for (const c of [d.bg, d.ink, d.live]) if (c.width) ctx.drawImage(c, x, y, r.width, r.height);
  }
  // المسطرة والمنقلة
  for (const id of ['#ruler', '#protractor']) {
    const el = $(id);
    if (el.classList.contains('hidden')) continue;
    const c = el.querySelector('canvas');
    const st = getComputedStyle(el);
    const m = new DOMMatrix(st.transform === 'none' ? undefined : st.transform);
    const er = el.offsetParent ? el.offsetParent.getBoundingClientRect() : vr;
    ctx.save();
    ctx.translate(er.left - vr.left + el.offsetLeft + el.offsetWidth / 2, er.top - vr.top + el.offsetTop + el.offsetHeight / 2);
    ctx.transform(m.a, m.b, m.c, m.d, 0, 0);
    ctx.globalAlpha = 0.92;
    ctx.drawImage(c, -el.offsetWidth / 2, -el.offsetHeight / 2, el.offsetWidth, el.offsetHeight);
    ctx.restore();
  }
  // الستارة
  if (curtain.on) {
    const top = curtain.top * vr.height;
    const g = ctx.createLinearGradient(0, top, 0, vr.height);
    g.addColorStop(0, '#2a1d5c'); g.addColorStop(1, '#151030');
    ctx.fillStyle = g;
    ctx.fillRect(0, top, vr.width, vr.height - top);
    ctx.fillStyle = '#b59cff';
    ctx.fillRect(vr.width / 2 - 40, top + 8, 80, 6);
  }
  // الكشاف
  if (spot.on) {
    ctx.fillStyle = 'rgba(6,4,14,.86)';
    ctx.beginPath();
    ctx.rect(0, 0, vr.width, vr.height);
    ctx.arc(spot.x, spot.y, spot.r, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
  }
  // التايمر
  if (timer.on) {
    const tb = $('#timerBox').getBoundingClientRect();
    ctx.fillStyle = 'rgba(30,22,64,.88)';
    roundRect(ctx, tb.left - vr.left, tb.top - vr.top, tb.width, 64, 14); ctx.fill();
    ctx.fillStyle = timer.done ? '#ff7a8a' : '#fff';
    ctx.font = '700 38px Ubuntu, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText($('#timerTime').textContent, tb.left - vr.left + tb.width / 2, tb.top - vr.top + 33);
  }
  // مكان الماوس / القلم
  if (lastPointer && !spot.on && performance.now() - lastPointer.t < 2500) {
    const { x, y } = lastPointer;
    ctx.fillStyle = 'rgba(140,122,242,.35)';
    ctx.beginPath(); ctx.arc(x - vr.left, y - vr.top, 9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
let lastPointer = null;
window.addEventListener('pointermove', (e) => { lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);

/* =========================================================
   المزامنة (Google Drive / OneDrive)
   ========================================================= */

const sync = { dir: null, last: null, busy: false };

async function refreshSyncUI() {
  const box = $('.sync-box');
  if (!window.native || !window.native.sync) {
    $('#syncNote').textContent = 'المزامنة شغالة في برنامج الويندوز بس.';
    $$('.sync-box .btn').forEach((b) => (b.disabled = true));
    return;
  }
  const st = await window.native.sync.get();
  sync.dir = st.dir; sync.last = st.lastSync;
  box.classList.toggle('on', !!st.dir);
  $('#syncChip').textContent = st.dir ? 'شغالة ✓' : 'مقفولة';
  $('#syncChip').classList.toggle('on', !!st.dir);
  $('#syncNowBtn').classList.toggle('hidden', !st.dir);
  $('#syncOffBtn').classList.toggle('hidden', !st.dir);
  $('#syncNote').textContent = st.dir
    ? `السبورات بتتحفظ كمان في: ${st.dir}\\BAM Board` + (st.lastSync ? ` · آخر مزامنة ${fmtDate(st.lastSync)}` : '')
    : 'اختار فولدر Google Drive أو OneDrive اللي على الجهاز، والسبورات هتتزامن لوحدها مع أي جهاز تاني عليه BAM Board ونفس الحساب.';
  const c = $('#syncCands');
  c.innerHTML = '';
  if (!st.dir) {
    for (const cand of st.candidates) {
      const b = document.createElement('button');
      b.className = 'btn sync-cand';
      b.innerHTML = '<b></b><small dir="ltr"></small>';
      b.querySelector('b').textContent = cand.name;
      b.querySelector('small').textContent = cand.dir;
      b.onclick = () => setSyncDir(cand.dir);
      c.appendChild(b);
    }
  }
}

async function setSyncDir(dir) {
  const r = await window.native.sync.set(dir);
  if (!r.ok) return;
  if (r.dir) { toast('المزامنة اشتغلت ✓', 2400); afterSync(r.result); }
  else toast('المزامنة وقفت');
  refreshSyncUI();
}

async function runSync(manual) {
  if (!window.native || !window.native.sync || sync.busy) return;
  if (!sync.dir && !manual) return;
  sync.busy = true;
  try {
    await flushSave();
    const r = await window.native.sync.now();
    if (r && r.ok) afterSync(r, manual);
  } catch (err) { console.error(err); } finally { sync.busy = false; }
}

async function afterSync(r, manual) {
  if (!r || !r.ok) return;
  if (r.pulled.includes(S.boardId) && !dirty) {
    const text = await store.load(S.boardId);
    if (text) {
      const keep = { cur: S.cur };
      loadData(JSON.parse(text));
      if (keep.cur < S.pages.length) goToPage(keep.cur, false);
      toast('السبورة اتحدّثت من جهاز تاني', 2200);
    }
  }
  if (!$('#historyModal').classList.contains('hidden')) renderHistory();
  if (manual) toast(`اتزامنت ✓ (${r.pulled.length} جت، ${r.pushed} اترفعت)`, 2600);
  refreshSyncUI();
}

/* =========================================================
   ربط الأزرار
   ========================================================= */

Object.assign(actions, {
  'pdf': pickPdf,
  'graph': openGraph,
  'close-graph': () => $('#graphModal').classList.add('hidden'),
  'do-graph': doGraph,
  'table': openTable,
  'close-table': () => $('#tableModal').classList.add('hidden'),
  'do-table': doTable,
  'curtain': () => toggleCurtain(),
  'spotlight': () => toggleSpot(),
  'timer': () => toggleTimer(),
  'timer-toggle': () => (timer.running ? pauseTimer() : startTimer()),
  'timer-plus': () => adjTimer(1),
  'timer-minus': () => adjTimer(-1),
  'timer-reset': resetTimer,
  'record': openRecord,
  'close-rec': () => $('#recModal').classList.add('hidden'),
  'rec-start': startRecording,
  'rec-pause': toggleRecPause,
  'rec-stop': stopRecording,
  'sync-pick': () => setSyncDir('pick'),
  'sync-now': () => runSync(true),
  'sync-off': () => setSyncDir(null),
});

for (const id of ['#graphModal', '#tableModal', '#recModal']) {
  $(id).addEventListener('pointerdown', (e) => { if (e.target === $(id)) $(id).classList.add('hidden'); });
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const id of ['#graphModal', '#tableModal', '#recModal']) if (!$(id).classList.contains('hidden')) { $(id).classList.add('hidden'); e.stopImmediatePropagation(); return; }
}, true);
$('#tblRows').addEventListener('keydown', (e) => { if (e.key === 'Enter') doTable(); });
$('#tblCols').addEventListener('keydown', (e) => { if (e.key === 'Enter') doTable(); });

$('#autoShapeChk').addEventListener('change', (e) => { S.autoShape = e.target.checked; saveSettings(); });
$('#barrelSel').addEventListener('change', (e) => { S.barrel = e.target.value; saveSettings(); });

// الأقلام المفضلة بتتحدث مع أي تغيير في الأداة أو اللون أو السُّمك
for (const fn of ['setTool', 'setColor', 'setSize']) {
  const orig = window[fn];
  window[fn] = function (...args) { const r = orig.apply(this, args); if ($('#favs')) renderFavs(); return r; };
}

window.addEventListener('load', () => {
  renderFavs();
  refreshSyncUI().then(() => runSync(false));
  setInterval(() => runSync(false), 60 * 1000);
  window.addEventListener('focus', () => runSync(false));
});
// لما الباك أب يتفتح نحدّث حالة المزامنة
const _openBackup = actions.backup;
actions.backup = async () => { await _openBackup(); refreshSyncUI(); };

window.__wb && Object.assign(window.__wb, { importPdf, parseExpr, buildGraph, recognizeShape, doGraph, doTable, applyFav, saveFav, drawRecFrame, rec, compass });
