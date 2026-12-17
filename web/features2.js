// BAM Board 1.4 — شاشة الطلبة، إعادة الشرح، قوالب المواد، ستيكرز، كونيا، روابط، تصحيح، ملاحظات، تحويل الخط
// بيتحمّل بعد app.js و features.js وبيستخدم نفس المتغيرات.

/* =========================================================
   شاشة تانية للطلبة
   ========================================================= */

const aud = { win: null, cv: null, stream: null, timer: 0, watch: 0 };

async function toggleAudience() {
  if (aud.win && !aud.win.closed) { aud.win.close(); stopAudience(); return; }
  const n = window.native && window.native.displays ? await window.native.displays() : 1;
  const vr = viewport.getBoundingClientRect();
  const cv = document.createElement('canvas');
  cv.height = 1080;
  cv.width = Math.round(1080 * Math.min(Math.max(vr.width / vr.height, 1.2), 2.2) / 2) * 2;
  aud.cv = cv;
  aud.stream = cv.captureStream(30);
  aud.win = window.open('audience.html', 'bam-audience');
  if (!aud.win) { toast('مقدرتش أفتح شاشة الطلبة'); return; }
  const attach = () => {
    try {
      const v = aud.win.document.getElementById('v');
      if (!v) return false;
      v.srcObject = aud.stream;
      return true;
    } catch { return false; }
  };
  let tries = 0;
  const t = setInterval(() => { if (attach() || ++tries > 50) clearInterval(t); }, 100);
  // 30 صورة في الثانية
  aud.timer = setInterval(() => drawRecFrame(aud.cv), 33);
  aud.watch = setInterval(() => { if (!aud.win || aud.win.closed) stopAudience(); }, 700);
  $('#audienceBtn').classList.add('active');
  toast(n > 1 ? 'شاشة الطلبة اتفتحت على الشاشة التانية' : 'مفيش شاشة تانية موصّلة، فتحتها في نافذة. اسحبها للبروجيكتور ودوس F11', 3500);
}
function stopAudience() {
  clearInterval(aud.timer); clearInterval(aud.watch);
  if (aud.stream) aud.stream.getTracks().forEach((t) => t.stop());
  aud.win = null; aud.stream = null;
  $('#audienceBtn').classList.remove('active');
}
window.addEventListener('beforeunload', () => { if (aud.win && !aud.win.closed) aud.win.close(); });

/* =========================================================
   ملاحظاتي (لكل صفحة، مش بتظهر للطلبة)
   ========================================================= */

function toggleNotes(force) {
  const on = force == null ? $('#notesPanel').classList.contains('hidden') : force;
  $('#notesPanel').classList.toggle('hidden', !on);
  $('#notesBtn').classList.toggle('active', on);
  if (on) { refreshNotes(); setTimeout(() => $('#notesText').focus(), 30); }
}
function refreshNotes() {
  const p = curPage();
  if (!p) return;
  if (document.activeElement !== $('#notesText')) $('#notesText').value = p.notes || '';
  $('#notesPage').textContent = `صفحة ${S.cur + 1}`;
  $('#notesBtn').classList.toggle('has', !!(p.notes && p.notes.trim()));
}
$('#notesText').addEventListener('input', (e) => {
  const p = curPage();
  p.notes = e.target.value;
  $('#notesBtn').classList.toggle('has', !!p.notes.trim());
  changed();
});
$('#notesText').addEventListener('keydown', (e) => e.stopPropagation());

/* =========================================================
   إعادة الشرح خطوة بخطوة
   ========================================================= */

const replay = { p: null, objs: [], units: [], total: 0, t: 0, speed: 2, playing: false, raf: 0, last: 0 };
const unitsOf = (o) => (o.type === 'stroke' ? Math.max(4, o.pts.length) : 25);

function startReplay() {
  const p = curPage();
  if (!p.objects.length) { toast('الصفحة فاضية'); return; }
  if (S.sel) clearSelection();
  replay.p = p;
  replay.objs = p.objects.slice();
  replay.units = replay.objs.map(unitsOf);
  replay.total = replay.units.reduce((a, b) => a + b, 0) + 20;
  replay.t = 0;
  $('#replayBar').classList.remove('hidden');
  document.body.classList.add('replaying');
  playReplay();
}
function playReplay() {
  if (replay.t >= replay.total) replay.t = 0;
  replay.playing = true;
  replay.last = performance.now();
  cancelAnimationFrame(replay.raf);
  replay.raf = requestAnimationFrame(stepReplay);
  $('#replayToggle').innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>';
}
function pauseReplay() {
  replay.playing = false;
  cancelAnimationFrame(replay.raf);
  $('#replayToggle').innerHTML = '<svg viewBox="0 0 24 24"><path d="m8 5 11 7-11 7z"/></svg>';
}
function stepReplay(now) {
  if (!replay.playing) return;
  replay.t += (now - replay.last) / 1000 * 140 * replay.speed;
  replay.last = now;
  if (replay.t >= replay.total) { replay.t = replay.total; renderInk(replay.p); updateSeek(); pauseReplay(); return; }
  renderInk(replay.p);
  updateSeek();
  replay.raf = requestAnimationFrame(stepReplay);
}
function updateSeek() { $('#replaySeek').value = Math.round(replay.t / replay.total * 1000); }
function stopReplay() {
  if (!replay.p) return;
  pauseReplay();
  const p = replay.p;
  replay.p = null;
  $('#replayBar').classList.add('hidden');
  document.body.classList.remove('replaying');
  renderInk(p);
}
$('#replaySeek').addEventListener('input', (e) => {
  replay.t = e.target.value / 1000 * replay.total;
  if (replay.p) renderInk(replay.p);
});
$$('#replaySpeed button').forEach((b) => (b.onclick = () => {
  replay.speed = +b.dataset.sp;
  $$('#replaySpeed button').forEach((x) => x.classList.toggle('active', x === b));
}));
// أثناء الإعادة ما ينفعش نرسم
window.addEventListener('pointerdown', (e) => {
  if (replay.p && e.target.closest && e.target.closest('#pagesHost')) { e.stopPropagation(); e.preventDefault(); }
}, true);

// renderInk: وقت الإعادة بنرسم جزء بس، وفي العادي بنضيف علامة الرابط
const _renderInk = renderInk;
window.renderInk = function (p, extra) {
  if (replay.p === p) {
    const d = dom.get(p.id);
    if (!d || !d.active) return;
    const ctx = ctxFor(d.ink, d);
    let t = replay.t;
    for (let i = 0; i < replay.objs.length && t > 0; i++) {
      const o = replay.objs[i], u = replay.units[i];
      if (t >= u) drawObj(ctx, o);
      else if (o.type === 'stroke') drawObj(ctx, { ...o, pts: o.pts.slice(0, Math.max(1, Math.floor(o.pts.length * t / u))) });
      t -= u;
    }
    return;
  }
  _renderInk(p, extra);
  if (p.objects.some((o) => o.link)) drawLinkBadges(p);
};

/* =========================================================
   روابط
   ========================================================= */

function drawLinkBadges(p) {
  const d = dom.get(p.id);
  if (!d || !d.active) return;
  const ctx = d.ink.getContext('2d');
  const z = 1 / S.zoom;
  for (const o of p.objects) {
    if (!o.link) continue;
    const b = bbox(o);
    const x = b.r + 4 * z, y = b.t - 4 * z, r = 11 * z;
    ctx.save();
    ctx.fillStyle = '#8c7af2';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8 * z; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 4 * z, y + 4 * z); ctx.lineTo(x + 4 * z, y - 4 * z);
    ctx.moveTo(x - 1 * z, y - 4 * z); ctx.lineTo(x + 4 * z, y - 4 * z); ctx.lineTo(x + 4 * z, y + 1 * z);
    ctx.stroke();
    ctx.restore();
  }
}

let linkKind = 'page';
function openLink() {
  if (!S.sel) { toast('حدّد العنصر الأول بأداة التحديد'); return; }
  const cur = S.sel.objs.find((o) => o.link);
  linkKind = cur && cur.link.url ? 'url' : 'page';
  $('#linkPage').value = cur && cur.link.page ? cur.link.page : Math.min(S.pages.length, S.cur + 2);
  $('#linkPage').max = S.pages.length;
  $('#linkUrl').value = cur && cur.link.url ? cur.link.url : '';
  setLinkKind(linkKind);
  $('#linkModal').classList.remove('hidden');
}
function setLinkKind(k) {
  linkKind = k;
  $$('#linkKind button').forEach((b) => b.classList.toggle('active', b.dataset.lk === k));
  $('#linkPageField').classList.toggle('hidden', k !== 'page');
  $('#linkUrlField').classList.toggle('hidden', k !== 'url');
  setTimeout(() => (k === 'page' ? $('#linkPage') : $('#linkUrl')).focus(), 30);
}
$$('#linkKind button').forEach((b) => (b.onclick = () => setLinkKind(b.dataset.lk)));
function setLinkOnSelection(link) {
  const p = findPage(S.sel.pid);
  const items = S.sel.objs.map((o) => ({ obj: o, before: { ...cloneObj(o), link: o.link || null } }));
  S.sel.objs.forEach((o) => (o.link = link));
  items.forEach((it) => (it.after = { ...cloneObj(it.obj), link: it.obj.link || null }));
  pushUndo({ t: 'xform', pid: p.id, items });
  renderInk(p);
  renderSelection();
}
function doLink() {
  if (!S.sel) return;
  let link;
  if (linkKind === 'page') {
    const n = parseInt($('#linkPage').value, 10);
    if (!(n >= 1 && n <= S.pages.length)) { toast(`اكتب رقم صفحة من 1 لـ ${S.pages.length}`); return; }
    link = { page: n };
  } else {
    let u = $('#linkUrl').value.trim();
    if (!u) { toast('اكتب الرابط'); return; }
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    link = { url: u };
  }
  setLinkOnSelection(link);
  $('#linkModal').classList.add('hidden');
  toast('اتحط الرابط ✓ — افتحه بأداة الليزر أو اليد أو Ctrl + كليك', 3000);
}
function followLink(link) {
  if (link.page) { goToPage(clamp(link.page - 1, 0, S.pages.length - 1)); return; }
  if (link.url) {
    if (window.native && window.native.openUrl) window.native.openUrl(link.url);
    else window.open(link.url, '_blank', 'noopener');
  }
}
// الضغط على عنصر عليه رابط
window.addEventListener('pointerdown', (e) => {
  if (replay.p || !e.target.closest || !e.target.closest('#pagesHost')) return;
  const follow = e.ctrlKey || S.tool === 'laser' || S.tool === 'hand' || document.body.classList.contains('present');
  if (!follow) return;
  for (const p of S.pages) {
    const d = dom.get(p.id);
    if (!d || d.wrap.style.display === 'none') continue;
    const r = d.live.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
    const [x, y] = clientToPage(e.clientX, e.clientY, p);
    for (let i = p.objects.length - 1; i >= 0; i--) {
      const o = p.objects[i];
      if (!o.link) continue;
      const b = bbox(o);
      if (x >= b.l - 8 && x <= b.r + 20 && y >= b.t - 20 && y <= b.b + 8) {
        e.stopPropagation(); e.preventDefault();
        followLink(o.link);
        return;
      }
    }
  }
}, true);

/* =========================================================
   قوالب المواد
   ========================================================= */

// ملف القوالب كبير، فبنحمّله أول مرة تفتح المكتبة بس
let tplLoading = null;
function loadTemplates() {
  if (window.BAM_TEMPLATES) return Promise.resolve();
  return tplLoading || (tplLoading = new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'templates.js';
    sc.onload = res;
    sc.onerror = () => { tplLoading = null; rej(new Error('templates')); };
    document.head.appendChild(sc);
  }));
}
async function openLibrary() {
  try { await loadTemplates(); } catch { toast('مقدرتش أحمّل القوالب'); return; }
  const g = $('#libGrid');
  if (!g.childElementCount) {
    for (const t of window.BAM_TEMPLATES || []) {
      const b = document.createElement('button');
      b.className = 'lib-item';
      b.innerHTML = '<div class="lib-thumb"><img alt=""></div><span></span>';
      b.querySelector('img').src = t.src;
      b.querySelector('span').textContent = t.name;
      b.onclick = () => insertTemplate(t);
      g.appendChild(b);
    }
  }
  $('#libraryModal').classList.remove('hidden');
}
function insertTemplate(t) {
  const p = curPage();
  const [pw, ph] = dims(p);
  const k = Math.min((pw * 0.88) / t.w, (ph * 0.8) / t.h);
  const w = t.w * k, h = t.h * k;
  const { cx, cy } = viewBox(p, w / pw);
  const o = { type: 'image', src: t.src, x: r1(clamp(cx - w / 2, 0, pw - w)), y: r1(clamp(cy - h / 2, 0, Math.max(0, ph - h))), w: r1(w), h: r1(h) };
  getImage(o.src);
  $('#libraryModal').classList.add('hidden');
  // القالب بيتحط تحت الكتابة اللي موجودة
  listChange(p, [o, ...p.objects]);
  setTool('select');
  setSelection(p, [o]);
}

/* =========================================================
   ستيكرز وختم الدرجة
   ========================================================= */

const STICKERS = ['✅', '❌', '⭐', '🌟', '👍', '👏', '💯', '🏆', '🥇', '❤️', '🔥', '🎉', '😊', '😎', '🤔', '❓', '❗', '💡', '📌', '✏️', '📚', '🧠', '⏰', '🎯', '➡️', '⬅️', '⬆️', '⬇️', '✔️', '✖️'];
function openStickers() {
  const g = $('#stkGrid');
  if (!g.childElementCount) {
    for (const s of STICKERS) {
      const b = document.createElement('button');
      b.className = 'stk'; b.textContent = s;
      b.onclick = () => insertSticker(s);
      g.appendChild(b);
    }
  }
  $('#stickersModal').classList.remove('hidden');
}
function insertSticker(s) {
  const p = curPage();
  const { cx, cy } = viewBox(p, 0.1);
  const fs = 90;
  const w = measureTextW(s, fs);
  const o = { type: 'text', color: '#111111', fs, text: s, x: r1(cx + w / 2), y: r1(cy - fs / 2) };
  $('#stickersModal').classList.add('hidden');
  addObjects(p, [o]);
}
function insertGrade() {
  const v = $('#gradeVal').value.trim(), m = $('#gradeMax').value.trim();
  if (!v) { toast('اكتب الدرجة'); return; }
  const text = m ? `${v}/${m}` : v;
  const p = curPage();
  const [pw] = dims(p);
  const { cy } = viewBox(p, 0.2);
  const R = 70, cx = pw - R - 40, y = Math.max(R + 30, cy - 200);
  const fs = text.length > 5 ? 34 : 44;
  const w = measureTextW(text, fs);
  const red = '#dc2626';
  const objs = [
    { type: 'shape', shape: 'circle', color: red, size: 5, fill: false, dash: false, x1: r1(cx), y1: r1(y), x2: r1(cx + R), y2: r1(y) },
    { type: 'text', color: red, fs, text, x: r1(cx + w / 2), y: r1(y - fs * 0.62) },
  ];
  $('#stickersModal').classList.add('hidden');
  addObjects(p, objs);
}
$('#gradeVal').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') insertGrade(); });
$('#gradeMax').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') insertGrade(); });

/* =========================================================
   الكونيا (مسطرة مثلث)
   ========================================================= */

const SQ_PAD = 14;
const sqSt = { x: 0, y: 0, a: 0, on: false, kind: 45 };
function sqSize() { return sqSt.kind === 45 ? [380, 380] : [520, 300]; }
let sqInst = null;

function drawSetSquare() {
  const [W, H] = sqSize();
  const el = $('#setSquare'), cv = $('#setSquareCanvas');
  const dpr = window.devicePixelRatio || 1;
  const BW = W + SQ_PAD * 2, BH = H + SQ_PAD * 2;
  el.style.width = BW + 'px'; el.style.height = BH + 'px';
  cv.width = BW * dpr; cv.height = BH * dpr;
  cv.style.width = BW + 'px'; cv.style.height = BH + 'px';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const A = [SQ_PAD, SQ_PAD], B = [SQ_PAD, SQ_PAD + H], C = [SQ_PAD + W, SQ_PAD + H];
  // اللمس بيشتغل على المثلث بس، والباقي بيعدّي للصفحة
  cv.style.clipPath = `polygon(${A[0] - 4}px ${A[1] - 8}px, ${B[0] - 4}px ${B[1] + 4}px, ${C[0] + 8}px ${C[1] + 4}px)`;
  // مثلث مفرّغ من جوه زي الكونيا الحقيقية (نفس الشكل مصغّر حوالين المركز الداخلي)
  const la = Math.hypot(C[0] - B[0], C[1] - B[1]), lb = Math.hypot(A[0] - C[0], A[1] - C[1]), lc = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const per = la + lb + lc;
  const I = [(la * A[0] + lb * B[0] + lc * C[0]) / per, (la * A[1] + lb * B[1] + lc * C[1]) / per];
  const rin = (W * H / 2) / (per / 2);
  const sc = (rin - 62) / rin;
  const inner = [A, B, C].map((v) => [I[0] + (v[0] - I[0]) * sc, I[1] + (v[1] - I[1]) * sc]);
  ctx.fillStyle = 'rgba(246,243,255,0.86)';
  ctx.strokeStyle = '#a99bf0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(...A); ctx.lineTo(...B); ctx.lineTo(...C); ctx.closePath();
  if (sc > 0.2) { ctx.moveTo(...inner[0]); ctx.lineTo(...inner[2]); ctx.lineTo(...inner[1]); ctx.closePath(); }
  ctx.fill('evenodd'); ctx.stroke();
  // تدريج بالسنتيمتر على الضلعين
  const mm = UNITS_PER_CM * S.zoom / 10;
  ctx.strokeStyle = '#3a2c78'; ctx.fillStyle = '#3a2c78';
  ctx.font = '10px Ubuntu, Arial';
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  for (let i = 0; B[0] + i * mm <= C[0] - 20; i++) {
    if (mm < 3 && i % 5) continue;
    const x = B[0] + i * mm, len = i % 10 === 0 ? 14 : i % 5 === 0 ? 9 : 5;
    ctx.beginPath(); ctx.moveTo(x, B[1]); ctx.lineTo(x, B[1] - len); ctx.stroke();
    if (i % 10 === 0 && i) ctx.fillText(String(i / 10), x, B[1] - 16);
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (let i = 0; B[1] - i * mm >= A[1] + 30; i++) {
    if (mm < 3 && i % 5) continue;
    const y = B[1] - i * mm, len = i % 10 === 0 ? 14 : i % 5 === 0 ? 9 : 5;
    ctx.beginPath(); ctx.moveTo(A[0], y); ctx.lineTo(A[0] + len, y); ctx.stroke();
    if (i % 10 === 0 && i) ctx.fillText(String(i / 10), A[0] + 17, y);
  }
  ctx.fillStyle = '#8c7af2';
  ctx.font = '12px Ubuntu, Arial';
  ctx.fillText(sqSt.kind === 45 ? '45°' : '30°', C[0] - 70, C[1] - 12);
  ctx.fillText(sqSt.kind === 45 ? '45°' : '60°', A[0] + 6, A[1] + (sqSt.kind === 45 ? 70 : 60));
  $('#setSquare [data-sqkind]').textContent = sqSt.kind === 45 ? '45°' : '30°/60°';
}

function initSetSquare() {
  const [W, H] = sqSize();
  sqInst = makeInstrument($('#setSquare'), sqSt, [SQ_PAD, SQ_PAD + H]);
  const stop = (fn) => (e) => { e.stopPropagation(); e.preventDefault(); fn(); };
  $('#setSquare .sq-close').addEventListener('pointerdown', stop(() => toggleSetSquare(false)));
  $('#setSquare [data-sqkind]').addEventListener('pointerdown', stop(() => {
    sqSt.kind = sqSt.kind === 45 ? 60 : 45;
    sqInst = makeInstrument($('#setSquare'), sqSt, [SQ_PAD, SQ_PAD + sqSize()[1]]);
    drawSetSquare(); sqInst.apply();
  }));
}
function toggleSetSquare(on = !sqSt.on) {
  sqSt.on = on;
  if (on && !sqInst) initSetSquare();
  $('#setSquare').classList.toggle('hidden', !on);
  $('#setSquareBtn').classList.toggle('active', on);
  if (on) {
    drawSetSquare();
    if (!sqSt.placed) {
      sqSt.placed = true;
      const [W, H] = sqSize();
      sqSt.x = viewport.clientWidth / 2 - W / 2; sqSt.y = viewport.clientHeight / 2 - H / 2;
    }
    sqInst.apply();
  }
}
// بداية الخط جنب ضلع من أضلاع الكونيا
function setSquareSnapStart(cx, cy) {
  if (!sqSt.on || !sqInst) return null;
  const r = viewport.getBoundingClientRect();
  const [lx, ly] = sqInst.toLocal(cx - r.left, cy - r.top);
  const [W, H] = sqSize();
  const A = [SQ_PAD, SQ_PAD], B = [SQ_PAD, SQ_PAD + H], C = [SQ_PAD + W, SQ_PAD + H];
  const hl = Math.hypot(W, H);
  const edges = [[A, B, [-1, 0]], [B, C, [0, 1]], [C, A, [H / hl, -W / hl]]];
  let best = null;
  for (const [a, b, n] of edges) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = ((lx - a[0]) * dx + (ly - a[1]) * dy) / L2;
    if (t < -0.05 || t > 1.05) continue;
    const d = (lx - a[0]) * n[0] + (ly - a[1]) * n[1];
    if (d < -4 || d > 40) continue;
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { sq: true, a, b, n, d };
  }
  return best;
}
function setSquareSnap(cx, cy, snap, off) {
  const r = viewport.getBoundingClientRect();
  const [lx, ly] = sqInst.toLocal(cx - r.left, cy - r.top);
  const { a, b, n } = snap;
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = ((lx - a[0]) * dx + (ly - a[1]) * dy) / L2;
  const px = a[0] + t * dx + n[0] * off, py = a[1] + t * dy + n[1] * off;
  const [vx, vy] = sqInst.toVp(px, py);
  return [vx + r.left, vy + r.top];
}
// التدريج بيتغير مع الزووم
const _drawRuler = drawRuler;
window.drawRuler = function () { _drawRuler(); if (sqSt.on) drawSetSquare(); };

/* =========================================================
   تصحيح الواجبات
   ========================================================= */

function startGrading() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = 'image/*,.pdf';
  inp.onchange = async () => {
    const files = [...inp.files];
    if (!files.length) return;
    const pdf = files.find((f) => /\.pdf$/i.test(f.name));
    if (pdf) { importPdf(new Uint8Array(await pdf.arrayBuffer()), 'تصحيح - ' + pdf.name.replace(/\.[^.]+$/, '')); afterGrading(); return; }
    const pages = [];
    for (const [i, f] of files.entries()) {
      pdfProgress(`بجهّز ورقة ${i + 1} من ${files.length}`, i / files.length);
      try {
        const im = await prepareImage(f);
        const orient = im.w > im.h ? 'landscape' : 'portrait';
        const [pw, ph] = PAGE_SIZES[orient];
        const k = Math.min(pw / im.w, ph / im.h);
        const w = im.w * k, h = im.h * k;
        pages.push({ name: f.name.replace(/\.[^.]+$/, ''), paper: 'plain', color: '#ffffff', orient, objects: [], bg: { src: im.src, x: r1((pw - w) / 2), y: r1((ph - h) / 2), w: r1(w), h: r1(h) } });
      } catch { /* صورة بايظة */ }
    }
    pdfProgress(null);
    if (!pages.length) { toast('مقدرتش أفتح الصور دي'); return; }
    const d = new Date();
    await openBoardData({ name: `تصحيح ${d.getDate()}/${d.getMonth() + 1}`, mode: 'flip', pages }, { fresh: true });
    afterGrading();
  };
  inp.click();
}
function afterGrading() {
  setTool('pen');
  setColor('#dc2626');
  setSize(3);
  toast('صحّح بالأحمر، وحط الدرجة من ستيكرز ← ختم درجة. وفي الآخر: تصدير ← صور، كل ورقة لوحدها', 5000);
}

/* =========================================================
   تحويل خط الإيد لكتابة مطبوعة
   ========================================================= */

const hwr = (() => { try { return { on: false, lang: 'ar', online: false, ...JSON.parse(localStorage.getItem('bam-hwr') || '{}') }; } catch { return { on: false, lang: 'ar', online: false }; } })();
function saveHwr() { localStorage.setItem('bam-hwr', JSON.stringify(hwr)); updateHwrUI(); }
function updateHwrUI() {
  $('#hwrOn').checked = hwr.on;
  $('#hwrOnline').checked = hwr.online;
  $('#hwrOpts').classList.toggle('disabled', !hwr.on);
  $$('#hwrLang button').forEach((b) => b.classList.toggle('active', b.dataset.lang === hwr.lang));
  const strokes = S.sel ? S.sel.objs.filter((o) => o.type === 'stroke' && o.tool !== 'eraser') : [];
  $('#hwrBtn').classList.toggle('hidden', !(hwr.on && strokes.length));
}
$('#hwrOn').addEventListener('change', (e) => { hwr.on = e.target.checked; saveHwr(); if (hwr.on) toast('اتفعّل ✓ حدّد الكلام بأداة التحديد ودوس "حوّل لكتابة مطبوعة"', 3500); });
$('#hwrOnline').addEventListener('change', (e) => { hwr.online = e.target.checked; saveHwr(); });
$$('#hwrLang button').forEach((b) => (b.onclick = () => { hwr.lang = b.dataset.lang; saveHwr(); }));

async function convertHandwriting() {
  if (!S.sel) return;
  const p = findPage(S.sel.pid);
  const strokes = S.sel.objs.filter((o) => o.type === 'stroke' && o.tool !== 'eraser');
  if (!strokes.length) return;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const o of strokes) { const bb = bbox(o); l = Math.min(l, bb.l); t = Math.min(t, bb.t); r = Math.max(r, bb.r); b = Math.max(b, bb.b); }
  const data = strokes.map((o) => o.pts.flatMap((q) => [r1(q[0] - l), r1(q[1] - t)]));
  if (!window.native || !window.native.hwr) { toast('تحويل الخط شغال في برنامج الويندوز بس'); return; }
  $('#hwrBtn').disabled = true;
  toast('بقرا الخط...', 20000);
  let res;
  try { res = await window.native.hwr({ strokes: data, lang: hwr.lang, online: hwr.online, w: r - l, h: b - t }); }
  catch (err) { res = { ok: false, error: err.message }; }
  $('#hwrBtn').disabled = false;
  if (!res || !res.ok || !res.text || !res.text.trim()) {
    const why = res && res.error === 'not-windows' ? 'دي محتاجة ويندوز'
      : res && res.error === 'offline' ? 'مفيش نت للتعرف أونلاين'
      : hwr.online ? 'مقدرتش أقرا الخط، جرّب تكتب أوضح'
      : `ويندوز مقدرش يقرا الخط. اتأكد إن الكتابة بالإيد للغة ${hwr.lang === 'ar' ? 'العربية' : 'الإنجليزية'} متسطّبة، أو فعّل التعرف أونلاين من الإعدادات`;
    toast(why, 6000);
    return;
  }
  const text = res.text.trim();
  const fs = clamp(Math.round((b - t) * 0.62), 18, 120);
  const rtl = isRTL(text);
  const w = measureTextW(text, fs);
  const color = strokes[0].color;
  const obj = { type: 'text', text, color, fs, x: r1(rtl ? r : l + w), y: r1(t + (b - t - fs * 1.25) / 2) };
  const gone = new Set(strokes);
  listChange(p, [...p.objects.filter((o) => !gone.has(o)), obj]);
  setSelection(p, [obj]);
  toast(`"${text}" ✓ — لو غلط دوس Ctrl+Z`, 3500);
}

function openSettings() {
  updateHwrUI();
  const v = window.native && window.native.version ? window.native.version() : Promise.resolve('');
  v.then((ver) => { $('#aboutLine').textContent = `BAM Board ${ver || ''}`; });
  $('#settingsModal').classList.remove('hidden');
}

/* =========================================================
   ربط الأزرار
   ========================================================= */

Object.assign(actions, {
  'audience': toggleAudience,
  'notes': () => toggleNotes(),
  'replay': () => (replay.p ? stopReplay() : startReplay()),
  'replay-toggle': () => (replay.playing ? pauseReplay() : playReplay()),
  'replay-stop': stopReplay,
  'library': openLibrary,
  'close-library': () => $('#libraryModal').classList.add('hidden'),
  'stickers': openStickers,
  'close-stickers': () => $('#stickersModal').classList.add('hidden'),
  'do-grade': insertGrade,
  'setsquare': () => toggleSetSquare(),
  'sel-link': openLink,
  'do-link': doLink,
  'link-remove': () => { if (S.sel) setLinkOnSelection(null); $('#linkModal').classList.add('hidden'); },
  'close-link': () => $('#linkModal').classList.add('hidden'),
  'grading': startGrading,
  'screenshot': takeScreenshot,
  'hwr': convertHandwriting,
  'settings': openSettings,
  'close-settings': () => $('#settingsModal').classList.add('hidden'),
});

/* =========================================================
   لقطة شاشة: الجزء الظاهر من السبورة (من غير الأدوات)
   ========================================================= */
async function takeScreenshot() {
  const vr = host.getBoundingClientRect();
  const k = window.devicePixelRatio || 1;
  const cv = document.createElement('canvas');
  cv.width = Math.round(vr.width * k); cv.height = Math.round(vr.height * k);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = isDark(curPage().color) ? '#16112b' : '#e9e6f5';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(k, 0, 0, k, -vr.left * k, -vr.top * k);
  for (const p of S.pages) {
    const d = dom.get(p.id);
    if (!d || !d.active || d.wrap.style.display === 'none') continue;
    for (const c of [d.bg, d.ink]) {
      const r = c.getBoundingClientRect();
      if (r.bottom < vr.top || r.top > vr.bottom) continue;
      ctx.drawImage(c, r.left, r.top, r.width, r.height);
    }
  }
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  let copied = false;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); copied = true; } catch { /* ignore */ }
  const t = new Date(), z = (n) => String(n).padStart(2, '0');
  const name = `لقطة ${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())} ${z(t.getHours())}-${z(t.getMinutes())}-${z(t.getSeconds())}.png`;
  if (window.native && window.native.saveShot) {
    await window.native.saveShot(name, new Uint8Array(await blob.arrayBuffer()));
    toast((copied ? 'اتنسخت واتحفظت في ' : 'اتحفظت في ') + 'الصور ← BAM Board ✓', 3000);
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(copied ? 'اتنسخت واتحفظت ✓' : 'اتحفظت ✓');
  }
}
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyS') { e.preventDefault(); e.stopImmediatePropagation(); takeScreenshot(); }
}, true);

const MODALS2 = ['#libraryModal', '#stickersModal', '#linkModal', '#settingsModal'];
for (const id of MODALS2) {
  $(id).addEventListener('pointerdown', (e) => { if (e.target === $(id)) $(id).classList.add('hidden'); });
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const id of MODALS2) if (!$(id).classList.contains('hidden')) { $(id).classList.add('hidden'); e.stopImmediatePropagation(); return; }
  if (replay.p) { stopReplay(); e.stopImmediatePropagation(); }
}, true);
['#linkPage', '#linkUrl'].forEach((id) => $(id).addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doLink(); }));

// تحديثات مع تغيير الصفحة والتحديد
const _updatePageUI = updatePageUI;
window.updatePageUI = function () { _updatePageUI(); refreshNotes(); if (replay.p && replay.p !== curPage()) stopReplay(); };
const _updateSelUI = updateSelUI;
window.updateSelUI = function () { _updateSelUI(); updateHwrUI(); };

window.addEventListener('load', () => { updateHwrUI(); refreshNotes(); });

window.__wb && Object.assign(window.__wb, { startReplay, stopReplay, replay, insertTemplate, insertSticker, insertGrade, toggleSetSquare, setSquareSnapStart, sqSt, convertHandwriting, hwr, toggleAudience, aud, followLink });
