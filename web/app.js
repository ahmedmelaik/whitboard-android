'use strict';
/* =========================================================
   السبورة البيضاء — منطق التطبيق
   كل الرسومات محفوظة كعناصر (vector) فتُعاد رسمها بأي دقة
   ========================================================= */

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const PAGE_SIZES = { portrait: [1000, 1414], landscape: [1414, 1000], board: [3200, 2000], infinite: [1414, 2000] }; // نسبة A4 + صفحة كبيرة للخرايط الذهنية
const UNITS_PER_CM = 1000 / 21; // عرض A4 = 21 سم
const COLORS = ['#1a1a1a', '#ffffff', '#6b7280', '#dc2626', '#ea580c',
  '#f59e0b', '#facc15', '#16a34a', '#0d9488', '#0ea5e9',
  '#2563eb', '#7c3aed', '#db2777', '#92400e', '#065f46'];
const TEMPLATES = [
  ['plain', 'فاضي'], ['lined', 'أسطر'], ['lined-narrow', 'أسطر ضيقة'], ['cornell', 'كورنيل (مذاكرة)'],
  ['handwriting', 'تحسين خط'], ['columns', 'عمودين'], ['grid', 'مربعات'], ['grid-small', 'مربعات صغيرة'],
  ['graph', 'ورق بياني (ملّي)'], ['dots', 'نقاط'], ['isometric', 'أيزومتري'], ['music', 'نوتة موسيقى'],
];
const PAGE_COLORS = [
  ['#ffffff', 'أبيض'], ['#fbf6e9', 'كريمي'], ['#fff8c5', 'أصفر فاتح'], ['#e8f1fb', 'أزرق فاتح'],
  ['#e7f6ee', 'نعناعي'], ['#fdeef3', 'وردي'], ['#efeafd', 'لافندر'], ['#eceff3', 'رمادي فاتح'],
  ['#1f4a37', 'سبورة خضرا'], ['#1c1f24', 'سبورة سودا'], ['#1b2238', 'كحلي'], ['#221a3d', 'بنفسجي غامق'],
];
const AUTOSAVE_KEY = 'wb-autosave-v1'; // القديم (قبل الهيستوري)
const LAST_KEY = 'bam-last-board';
const SETTINGS_KEY = 'wb-settings-v1';
const FONT = '"Ubuntu", "Noto Kufi Arabic", "Segoe UI", Tahoma, sans-serif';

const S = {
  tool: 'pen', shape: 'line', color: '#1a1a1a', size: 4, fill: false, dash: false,
  eraserMode: 'pixel', pressureOn: true, sens: 65, sim: false, penOnly: false,
  mode: 'continuous', zoom: 1, pages: [], cur: 0, name: 'سبورة جديدة',
  undo: [], redo: [], sel: null, theme: 'dark',
  autoShape: true, barrel: 'eraser',
  favs: [
    { tool: 'pen', color: '#1a1a1a', size: 3 },
    { tool: 'pen', color: '#2563eb', size: 4 },
    { tool: 'pen', color: '#dc2626', size: 4 },
    { tool: 'highlighter', color: '#facc15', size: 24 },
  ],
};
let uid = 1;
const dom = new Map(); // page.id -> عناصر الصفحة

const host = $('#pagesHost');
const pagesEl = $('#pages');
const viewport = $('#viewport');

/* ---------------- أدوات مساعدة ---------------- */
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// البورد المفتوحة: عرض ثابت وطول بيزيد كل ما تنزل
const INF_W = 1414, INF_MIN = 2000, INF_STEP = 1000;
const dims = (p) => (p.orient === 'infinite' ? [INF_W, Math.max(INF_MIN, p.h || INF_MIN)] : (PAGE_SIZES[p.orient] || PAGE_SIZES.portrait));
const pageIndex = (p) => S.pages.indexOf(p);
const curPage = () => S.pages[S.cur];
const findPage = (id) => S.pages.find((p) => p.id === id);
const isRTL = (s) => /[֐-ࣿיִ-ﻼ]/.test(s);
const sanitize = (s) => (s || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
const cloneObj = (o) => ({ ...o, pts: o.pts ? o.pts.map((p) => p.slice()) : undefined });

function isDark(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

function confirmDialog(text, yesLabel = 'نعم') {
  return new Promise((resolve) => {
    $('#confirmText').textContent = text;
    $('#confirmYes').textContent = yesLabel;
    $('#confirmModal').classList.remove('hidden');
    const done = (v) => {
      $('#confirmModal').classList.add('hidden');
      $('#confirmYes').onclick = $('#confirmNo').onclick = null;
      resolve(v);
    };
    $('#confirmYes').onclick = () => done(true);
    $('#confirmNo').onclick = () => done(false);
  });
}

function newPage(o = {}) {
  const ref = curPage();
  return {
    id: uid++,
    name: o.name || '',
    paper: o.paper || (ref ? ref.paper : 'plain'),
    color: o.color || (ref ? ref.color : '#ffffff'),
    orient: o.orient || (ref ? ref.orient : 'infinite'),
    objects: o.objects || [],
    bg: o.bg || null,
  };
}

/* =========================================================
   رسم الورق (القوالب)
   ========================================================= */

function hLines(ctx, w, from, to, step, x0 = 0, x1 = w) {
  ctx.beginPath();
  for (let y = from; y < to; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.stroke();
}

function gridLines(ctx, w, h, step) {
  ctx.beginPath();
  for (let x = step; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = step; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}

function drawPaper(ctx, pattern, color, w, h) {
  color = color || '#ffffff';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  const dark = isDark(color);
  const C = dark
    ? { line: 'rgba(255,255,255,0.17)', strong: 'rgba(255,255,255,0.3)', faint: 'rgba(255,255,255,0.07)', margin: 'rgba(255,150,170,0.45)', dot: 'rgba(255,255,255,0.35)' }
    : { line: '#b9d0ee', strong: '#93acd0', faint: '#e3eaf3', margin: '#f2a3a3', dot: '#a9b5c6' };
  ctx.save();
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = C.line;
  switch (pattern) {
    case 'lined':
      hLines(ctx, w, 120, h - 30, 40);
      marginLine(ctx, w, h, C);
      break;
    case 'lined-narrow':
      hLines(ctx, w, 100, h - 24, 28);
      marginLine(ctx, w, h, C);
      break;
    case 'columns':
      hLines(ctx, w, 120, h - 30, 40);
      ctx.strokeStyle = C.strong;
      ctx.beginPath(); ctx.moveTo(w / 2, 80); ctx.lineTo(w / 2, h - 40); ctx.stroke();
      break;
    case 'cornell': {
      const top = 120, bottom = h - Math.round(h * 0.16), cue = w - Math.round(w * 0.28);
      hLines(ctx, w, top + 34, bottom, 34, 0, cue);
      ctx.strokeStyle = C.strong; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, top); ctx.lineTo(w, top);
      ctx.moveTo(cue, top); ctx.lineTo(cue, bottom);
      ctx.moveTo(0, bottom); ctx.lineTo(w, bottom);
      ctx.stroke();
      break;
    }
    case 'handwriting':
      for (let y = 110; y + 90 < h - 30; y += 140) {
        ctx.strokeStyle = C.line; ctx.lineWidth = 1.2; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.moveTo(0, y + 90); ctx.lineTo(w, y + 90); ctx.stroke();
        ctx.setLineDash([8, 7]);
        ctx.beginPath(); ctx.moveTo(0, y + 30); ctx.lineTo(w, y + 30); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = C.margin; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, y + 60); ctx.lineTo(w, y + 60); ctx.stroke();
      }
      break;
    case 'grid':
      ctx.lineWidth = 1; ctx.strokeStyle = dark ? C.line : '#d5dde9';
      gridLines(ctx, w, h, 32);
      break;
    case 'grid-small':
      ctx.lineWidth = 0.9; ctx.strokeStyle = dark ? C.faint : '#e0e7f1';
      gridLines(ctx, w, h, 19);
      ctx.strokeStyle = dark ? C.line : '#c8d3e3'; ctx.lineWidth = 1.1;
      gridLines(ctx, w, h, 95);
      break;
    case 'graph':
      ctx.strokeStyle = C.faint; ctx.lineWidth = 0.8;
      gridLines(ctx, w, h, 10);
      ctx.strokeStyle = dark ? C.line : '#b8c8dc'; ctx.lineWidth = 1.2;
      gridLines(ctx, w, h, 50);
      break;
    case 'dots':
      ctx.fillStyle = C.dot;
      for (let y = 28; y < h; y += 28)
        for (let x = 28; x < w; x += 28) { ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill(); }
      break;
    case 'isometric': {
      ctx.fillStyle = C.dot;
      const s = 30, rh = s * Math.sin(Math.PI / 3);
      let row = 0;
      for (let y = 20; y < h; y += rh, row++)
        for (let x = (row % 2 ? s / 2 : 0) + 10; x < w; x += s) { ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case 'music':
      ctx.strokeStyle = dark ? C.strong : '#8fa3c0'; ctx.lineWidth = 1.2;
      for (let y = 120; y + 48 < h - 40; y += 112) {
        ctx.beginPath();
        for (let k = 0; k < 5; k++) { ctx.moveTo(50, y + k * 12); ctx.lineTo(w - 50, y + k * 12); }
        ctx.moveTo(50, y); ctx.lineTo(50, y + 48); ctx.moveTo(w - 50, y); ctx.lineTo(w - 50, y + 48);
        ctx.stroke();
      }
      break;
  }
  if (dark && pattern === 'plain') {
    ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, w - 14, h - 14);
  }
  ctx.restore();
}

function marginLine(ctx, w, h, C) {
  ctx.save();
  ctx.strokeStyle = C.margin; // هامش أحمر على اليمين (كراسة عربي)
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(w - 80, 0); ctx.lineTo(w - 80, h); ctx.stroke();
  ctx.restore();
}

/* =========================================================
   رسم العناصر
   ========================================================= */

function strokeWidth(o) {
  switch (o.tool) {
    case 'highlighter': return o.size * 2.5 + 10;
    case 'eraser': return o.size * 2.5 + 12;
    case 'brush': return o.size * 2 + 4;
    default: return o.size;
  }
}

// السُّمك حسب الضغط: p = 0.5 يعطي نفس السُّمك المختار
function pressureWidth(w, p, sens) {
  const f = 0.12 + 1.76 * p;
  return Math.max(0.6, w * (1 + (f - 1) * sens));
}

function drawObj(ctx, o) {
  if (o.type === 'stroke') drawStroke(ctx, o);
  else if (o.type === 'shape') drawShape(ctx, o);
  else if (o.type === 'text') drawText(ctx, o);
  else if (o.type === 'image') drawImage(ctx, o);
}

// الخطوط بتتحسب مرة واحدة (Path2D) وتتخزن، فإعادة الرسم بعد كده سريعة
const pathCache = new WeakMap();

function strokeGeom(o) {
  const pts = o.pts;
  const w = strokeWidth(o);
  const sens = o.ps == null ? 0.65 : o.ps;
  const key = `${pts.length}|${w}|${sens}|${o.pr ? 1 : 0}|${o.tool}`;
  const c = pathCache.get(o);
  if (c && c.pts === pts && c.key === key) return c;
  const g = { pts, key, fills: [], strokes: [], lw: w };
  const tiny = pts.every((p) => Math.abs(p[0] - pts[0][0]) < 0.5 && Math.abs(p[1] - pts[0][1]) < 0.5);
  if (tiny) {
    const r = (o.pr && o.tool === 'pen' ? pressureWidth(w, pts[0][2], sens) : w) / 2;
    const d = new Path2D();
    d.arc(pts[0][0], pts[0][1], r, 0, Math.PI * 2);
    g.fills.push(d);
  } else if (o.tool === 'brush') {
    nibPath(g, pts, w, o.pr ? sens : 0);
  } else if (o.pr && o.tool === 'pen') {
    varStrokePath(g, pts, w, sens);
  } else {
    const d = new Path2D();
    d.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const l = pts[pts.length - 1];
    d.lineTo(l[0], l[1]);
    g.strokes.push(d);
  }
  if (!o._live) pathCache.set(o, g);
  return g;
}

function drawStroke(ctx, o) {
  if (!o.pts || !o.pts.length) return;
  const g = strokeGeom(o);
  ctx.save();
  if (o.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = ctx.fillStyle = '#000';
  } else {
    ctx.strokeStyle = ctx.fillStyle = o.color;
  }
  if (o.tool === 'highlighter' && !o._opaque) ctx.globalAlpha = 0.35;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const f of g.fills) ctx.fill(f, 'nonzero');
  if (g.strokes.length) {
    ctx.lineWidth = g.lw;
    for (const st of g.strokes) ctx.stroke(st);
  }
  if (g.thin) { ctx.lineWidth = g.thinW; ctx.stroke(g.thin); }
  ctx.restore();
}

// تنعيم النقاط (منحنيات تربيعية) وأخذ عينات كثيفة منها
function smoothSample(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  let px = pts[0][0], py = pts[0][1], pp = pts[0][2];
  for (let i = 1; i < pts.length; i++) {
    const last = i === pts.length - 1;
    const nx = last ? pts[i][0] : (pts[i][0] + pts[i + 1][0]) / 2;
    const ny = last ? pts[i][1] : (pts[i][1] + pts[i + 1][1]) / 2;
    const np = last ? pts[i][2] : (pts[i][2] + pts[i + 1][2]) / 2;
    const cx = pts[i][0], cy = pts[i][1];
    const len = Math.hypot(cx - px, cy - py) + Math.hypot(nx - cx, ny - cy);
    const steps = Math.max(1, Math.ceil(len / 1.5));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, u = 1 - t;
      out.push([u * u * px + 2 * u * t * cx + t * t * nx, u * u * py + 2 * u * t * cy + t * t * ny, pp + (np - pp) * t]);
    }
    px = nx; py = ny; pp = np;
  }
  return out;
}

// يضيف شكل رباعي للمسار بنفس اتجاه الدوران (حتى يندمج بدون فواصل)
function addQuad(ctx, q) {
  let area = 0;
  for (let k = 0; k < 4; k++) { const m = q[k], n = q[(k + 1) % 4]; area += m[0] * n[1] - n[0] * m[1]; }
  if (area < 0) q.reverse();
  ctx.moveTo(q[0][0], q[0][1]);
  for (let k = 1; k < 4; k++) ctx.lineTo(q[k][0], q[k][1]);
  ctx.closePath();
}

// قلم بضغط (Wacom / Huawei / Surface): شكل واحد مملوء بسُمك متغيّر وناعم
// (حدود الخط من الناحيتين + أطراف مدوّرة، ودواير بس عند اللفات الحادة)
function varStrokePath(g, raw, w, sens) {
  const pts = smoothSample(raw);
  const n = pts.length;
  const R = pts.map((q) => pressureWidth(w, q[2], sens) / 2);
  const body = new Path2D(), joins = new Path2D();
  if (n < 2) { body.arc(pts[0][0], pts[0][1], R[0], 0, Math.PI * 2); g.fills.push(body); return; }
  const L = new Array(n), Rr = new Array(n), A = new Array(n);
  let prevA = null;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const len = Math.hypot(tx, ty);
    let ang;
    if (len < 1e-6) ang = prevA == null ? 0 : prevA;
    else ang = Math.atan2(ty, tx);
    A[i] = ang;
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    L[i] = [pts[i][0] + nx * R[i], pts[i][1] + ny * R[i]];
    Rr[i] = [pts[i][0] - nx * R[i], pts[i][1] - ny * R[i]];
    // لفة حادة: الحدود الداخلية بتتطوي، فنحط دايرة تسد المكان
    if (prevA != null) {
      let da = Math.abs(ang - prevA);
      if (da > Math.PI) da = 2 * Math.PI - da;
      const step = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) || 0.01;
      if (da * R[i] > step * 0.6) { joins.moveTo(pts[i][0] + R[i], pts[i][1]); joins.arc(pts[i][0], pts[i][1], R[i], 0, Math.PI * 2); }
    }
    prevA = ang;
  }
  body.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < n; i++) body.lineTo(L[i][0], L[i][1]);
  const ae = A[n - 1] + Math.PI / 2;
  body.arc(pts[n - 1][0], pts[n - 1][1], R[n - 1], ae, ae - Math.PI, true);
  for (let i = n - 1; i >= 0; i--) body.lineTo(Rr[i][0], Rr[i][1]);
  const as = A[0] + Math.PI / 2;
  body.arc(pts[0][0], pts[0][1], R[0], as + Math.PI, as, true);
  body.closePath();
  g.fills.push(body, joins);
}
// للتوافق مع أي كود قديم
function drawVarStroke(ctx, raw, w, sens) { const g = { fills: [] }; varStrokePath(g, raw, w, sens); for (const f of g.fills) ctx.fill(f); }

function nibPath(g, raw, w, sens) {
  const pts = smoothSample(raw);
  const ang = -Math.PI / 4;
  const ux = Math.cos(ang) / 2, uy = Math.sin(ang) / 2;
  const wid = (p) => (sens ? pressureWidth(w, p, sens) : w);
  const body = new Path2D();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const wa = wid(a[2]), wb = wid(b[2]);
    const q = [
      [a[0] + ux * wa, a[1] + uy * wa], [b[0] + ux * wb, b[1] + uy * wb],
      [b[0] - ux * wb, b[1] - uy * wb], [a[0] - ux * wa, a[1] - uy * wa],
    ];
    let area = 0;
    for (let k = 0; k < 4; k++) { const m = q[k], n = q[(k + 1) % 4]; area += m[0] * n[1] - n[0] * m[1]; }
    if (area < 0) q.reverse();
    body.moveTo(q[0][0], q[0][1]);
    for (let k = 1; k < 4; k++) body.lineTo(q[k][0], q[k][1]);
    body.closePath();
  }
  const line = new Path2D();
  line.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) line.lineTo(p[0], p[1]);
  g.fills.push(body);
  g.thin = line;
  g.thinW = Math.max(1, w * 0.14);
}
function drawNib(ctx, raw, w, sens) { const g = { fills: [] }; nibPath(g, raw, w, sens); for (const f of g.fills) ctx.fill(f); ctx.lineWidth = g.thinW; ctx.stroke(g.thin); }

function arrowHead(ctx, x1, y1, x2, y2, size) {
  const len = Math.max(12, size * 4);
  const a = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - len * Math.cos(a - 0.45), y2 - len * Math.sin(a - 0.45));
  ctx.lineTo(x2 - len * Math.cos(a + 0.45), y2 - len * Math.sin(a + 0.45));
  ctx.closePath();
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fill();
  ctx.restore();
}

function regularPoly(cx, cy, rx, ry, n, rot) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = rot + (i * 2 * Math.PI) / n;
    pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return pts;
}

function shapePoints(o) {
  const { x1, y1, x2, y2 } = o;
  const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), b = Math.max(y1, y2);
  const w = r - l, h = b - t, cx = (l + r) / 2, cy = (t + b) / 2;
  switch (o.shape) {
    case 'rect': case 'square': return [[l, t], [r, t], [r, b], [l, b]];
    case 'triangle': return [[cx, t], [r, b], [l, b]];
    case 'rtriangle': return [[x1, y1], [x1, y2], [x2, y2]];
    case 'diamond': return [[cx, t], [r, cy], [cx, b], [l, cy]];
    case 'pentagon': return regularPoly(cx, cy, w / 2, h / 2, 5, -Math.PI / 2);
    case 'hexagon': return regularPoly(cx, cy, w / 2, h / 2, 6, 0);
    case 'parallelogram': return [[l + w * 0.25, t], [r, t], [r - w * 0.25, b], [l, b]];
    case 'trapezoid': return [[l + w * 0.2, t], [r - w * 0.2, t], [r, b], [l, b]];
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const k = i % 2 ? 0.4 : 1;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([cx + (w / 2) * k * Math.cos(a), cy + (h / 2) * k * Math.sin(a)]);
      }
      return pts;
    }
  }
  return null;
}

function drawShape(ctx, o) {
  const { x1, y1, x2, y2 } = o;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = o.color;
  ctx.lineWidth = o.size;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (o.alpha) ctx.globalAlpha = o.alpha;
  if (o.dash) ctx.setLineDash([o.size * 3 + 6, o.size * 2 + 6]);
  const fillAndStroke = () => {
    if (o.fill) { ctx.save(); ctx.globalAlpha = 0.28; ctx.fill(); ctx.restore(); }
    ctx.stroke();
  };

  if (o.shape === 'line' || o.shape === 'arrow' || o.shape === 'darrow') {
    const head = Math.max(12, o.size * 4) * 0.7;
    const a = Math.atan2(y2 - y1, x2 - x1);
    let sx = x1, sy = y1, ex = x2, ey = y2;
    if (o.shape !== 'line') { ex -= head * Math.cos(a); ey -= head * Math.sin(a); }
    if (o.shape === 'darrow') { sx += head * Math.cos(a); sy += head * Math.sin(a); }
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    if (o.shape !== 'line') arrowHead(ctx, x1, y1, x2, y2, o.size);
    if (o.shape === 'darrow') arrowHead(ctx, x2, y2, x1, y1, o.size);
  } else if (o.shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
    fillAndStroke();
  } else if (o.shape === 'circle') {
    const rad = Math.hypot(x2 - x1, y2 - y1);
    ctx.beginPath(); ctx.arc(x1, y1, rad, 0, Math.PI * 2);
    fillAndStroke();
    ctx.beginPath(); ctx.arc(x1, y1, Math.max(1.5, o.size * 0.6), 0, Math.PI * 2); ctx.fill();
  } else if (o.shape === 'axes') {
    const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), b = Math.max(y1, y2);
    const cx = (l + r) / 2, cy = (t + b) / 2;
    ctx.beginPath(); ctx.moveTo(l, cy); ctx.lineTo(r, cy); ctx.moveTo(cx, b); ctx.lineTo(cx, t); ctx.stroke();
    arrowHead(ctx, l, cy, r, cy, o.size);
    arrowHead(ctx, cx, b, cx, t, o.size);
    ctx.setLineDash([]);
    ctx.lineWidth = Math.max(1, o.size * 0.6);
    const step = 25, tk = 5 + o.size;
    ctx.beginPath();
    for (let x = cx + step; x < r - step * 0.8; x += step) { ctx.moveTo(x, cy - tk); ctx.lineTo(x, cy + tk); }
    for (let x = cx - step; x > l + step * 0.3; x -= step) { ctx.moveTo(x, cy - tk); ctx.lineTo(x, cy + tk); }
    for (let y = cy - step; y > t + step * 0.8; y -= step) { ctx.moveTo(cx - tk, y); ctx.lineTo(cx + tk, y); }
    for (let y = cy + step; y < b - step * 0.3; y += step) { ctx.moveTo(cx - tk, y); ctx.lineTo(cx + tk, y); }
    ctx.stroke();
  } else {
    const pts = shapePoints(o);
    if (pts) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      fillAndStroke();
    }
  }
  ctx.restore();
}

function textMetrics(o) {
  measureCtx.font = `${o.fs}px ${FONT}`;
  const lines = o.text.split('\n');
  const maxW = Math.max(...lines.map((l) => measureCtx.measureText(l).width));
  return { lines, maxW };
}

function drawText(ctx, o) {
  const { lines, maxW } = textMetrics(o);
  const rtl = isRTL(o.text);
  ctx.save();
  ctx.font = `${o.fs}px ${FONT}`;
  ctx.fillStyle = o.color;
  ctx.textBaseline = 'top';
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  const x = rtl ? o.x : o.x - maxW;
  lines.forEach((line, i) => ctx.fillText(line, x, o.y + o.fs * 0.125 + i * o.fs * 1.25));
  ctx.restore();
}

const imageCache = new Map();
function getImage(src) {
  let img = imageCache.get(src);
  if (!img) {
    img = new Image();
    img.onload = () => {
      for (const p of S.pages) {
        if (p.bg && p.bg.src === src) renderBg(p);
        if (p.objects.some((o) => o.src === src)) renderInk(p);
      }
    };
    img.src = src;
    imageCache.set(src, img);
  }
  return img;
}
// خلفية الصفحة (صفحة PDF مثلاً): بتترسم تحت الكتابة والممحاة ما بتمسحهاش
function drawPageBg(ctx, p) {
  if (!p.bg) return;
  const img = getImage(p.bg.src);
  if (img.complete && img.naturalWidth) ctx.drawImage(img, p.bg.x, p.bg.y, p.bg.w, p.bg.h);
}
function drawImage(ctx, o) {
  const img = getImage(o.src);
  if (img.complete && img.naturalWidth) ctx.drawImage(img, o.x, o.y, o.w, o.h);
}
async function imagesReady() {
  const all = [];
  for (const p of S.pages) {
    if (p.bg) all.push(getImage(p.bg.src));
    for (const o of p.objects) if (o.type === 'image') all.push(getImage(o.src));
  }
  await Promise.all(all.map((img) => (img.complete ? null : img.decode().catch(() => null))));
}

/* ---------------- حدود العناصر واللمس ---------------- */
const bboxCache = new WeakMap();
function bbox(o) {
  if (o.type === 'stroke') {
    const c = bboxCache.get(o.pts);
    if (c && c.k === o.size + '|' + o.tool + '|' + o.pr) return c.b;
    const w = strokeWidth(o) / 2 * (o.pr ? 1.9 : 1);
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const p of o.pts) { if (p[0] < l) l = p[0]; if (p[0] > r) r = p[0]; if (p[1] < t) t = p[1]; if (p[1] > b) b = p[1]; }
    const bb = { l: l - w, t: t - w, r: r + w, b: b + w };
    if (!o._live) bboxCache.set(o.pts, { k: o.size + '|' + o.tool + '|' + o.pr, b: bb });
    return bb;
  }
  if (o.type === 'shape') {
    const s = o.size / 2 + (o.shape.includes('arrow') || o.shape === 'axes' ? o.size * 2 + 6 : 0);
    if (o.shape === 'circle') {
      const rad = Math.hypot(o.x2 - o.x1, o.y2 - o.y1) + s;
      return { l: o.x1 - rad, t: o.y1 - rad, r: o.x1 + rad, b: o.y1 + rad };
    }
    return { l: Math.min(o.x1, o.x2) - s, t: Math.min(o.y1, o.y2) - s, r: Math.max(o.x1, o.x2) + s, b: Math.max(o.y1, o.y2) + s };
  }
  if (o.type === 'text') {
    const { lines, maxW } = textMetrics(o);
    return { l: o.x - maxW, t: o.y, r: o.x, b: o.y + lines.length * o.fs * 1.25 + o.fs * 0.15 };
  }
  if (o.type === 'image') return { l: o.x, t: o.y, r: o.x + o.w, b: o.y + o.h };
  return { l: 0, t: 0, r: 0, b: 0 };
}

function hitObj(o, x, y, tol) {
  if (o.type === 'stroke') {
    if (o.tool === 'eraser') return false;
    const w = strokeWidth(o) / 2 + tol;
    const bb = bbox(o);
    if (x < bb.l - tol || x > bb.r + tol || y < bb.t - tol || y > bb.b + tol) return false;
    const pts = o.pts;
    if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) < w;
    for (let i = 1; i < pts.length; i++)
      if (distSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) < w) return true;
    return false;
  }
  if (o.type === 'shape' && ['line', 'arrow', 'darrow'].includes(o.shape))
    return distSeg(x, y, o.x1, o.y1, o.x2, o.y2) < o.size / 2 + tol;
  const b = bbox(o);
  return x >= b.l - tol && x <= b.r + tol && y >= b.t - tol && y <= b.b + tol;
}

// تحريك / تكبير عنصر من نسخته الأصلية
function applyXform(o, orig, fx, s = 1) {
  if (o.type === 'stroke') o.pts = orig.pts.map((p) => { const [x, y] = fx(p[0], p[1]); return [r1(x), r1(y), p[2]]; });
  else if (o.type === 'shape') {
    [o.x1, o.y1] = fx(orig.x1, orig.y1).map(r1);
    [o.x2, o.y2] = fx(orig.x2, orig.y2).map(r1);
  } else if (o.type === 'text') {
    [o.x, o.y] = fx(orig.x, orig.y).map(r1);
    o.fs = Math.max(6, r1(orig.fs * s));
  } else if (o.type === 'image') {
    const [ax, ay] = fx(orig.x, orig.y), [bx, by] = fx(orig.x + orig.w, orig.y + orig.h);
    o.x = r1(Math.min(ax, bx)); o.y = r1(Math.min(ay, by));
    o.w = r1(Math.abs(bx - ax)); o.h = r1(Math.abs(by - ay));
  }
}

/* =========================================================
   الصفحات في الواجهة
   ========================================================= */

// أقصى عدد بكسلات للكانفاس الواحد: أكتر من كده الزووم بيبقى تقيل على كروت الشاشة الضعيفة
const MAX_CANVAS_PX = 6e6;
function resFactor() {
  return Math.min(S.zoom * (window.devicePixelRatio || 1), 2.5);
}

let lowLatency = true;
// بيبني الصفحات من الأول (لازم عشان نغيّر نوع كانفاس الكتابة)
function rebuildPages(fast) {
  if (lowLatency === fast) return;
  lowLatency = fast;
  if (drawing) cancelDrawing();
  for (const d of dom.values()) d.wrap.remove();
  dom.clear();
  layout();
}

function createPageDom(p) {
  const wrap = document.createElement('div');
  wrap.className = 'page';
  const bg = document.createElement('canvas');
  const ink = document.createElement('canvas');
  const live = document.createElement('canvas');
  live.className = 'live';
  // كانفاس سريع للكتابة (أقل تأخير مع القلم). في ملء الشاشة بنقفله: بعض كروت الشاشة بتعرضه أسود
  try { live.getContext('2d', { desynchronized: lowLatency }); } catch { /* ignore */ }
  const label = document.createElement('div');
  label.className = 'page-label';
  wrap.append(bg, ink, live, label);
  live.addEventListener('pointerdown', (e) => onDown(e, p));
  live.addEventListener('pointermove', (e) => onMove(e, p));
  live.addEventListener('pointerup', (e) => onUp(e, p));
  live.addEventListener('pointercancel', (e) => onUp(e, p, true));
  live.addEventListener('pointerleave', () => { hideEraserCursor(); if (!drawing && !laser.down && !selDrag) { clearLive(p); if (S.sel && S.sel.pid === p.id) renderSelection(); } });
  live.addEventListener('contextmenu', (e) => e.preventDefault());
  const d = { wrap, bg, ink, live, label, active: false, res: 0 };
  dom.set(p.id, d);
  return d;
}

function labelFor(p, i) { return `صفحة ${i + 1}` + (p.name ? ` — ${p.name}` : ''); }

// يبني ترتيب الصفحات في الواجهة ويحدّث أحجامها
function layout(animate) {
  const ids = new Set(S.pages.map((p) => p.id));
  for (const [id, d] of dom) if (!ids.has(id)) { d.wrap.remove(); dom.delete(id); }
  S.pages.forEach((p, i) => {
    const d = dom.get(p.id) || createPageDom(p);
    if (pagesEl.children[i] !== d.wrap) pagesEl.insertBefore(d.wrap, pagesEl.children[i] || null);
    const [w, h] = dims(p);
    d.wrap.style.width = w * S.zoom + 'px';
    d.wrap.style.height = h * S.zoom + 'px';
    d.wrap.style.background = p.color;
    d.wrap.style.display = S.mode === 'flip' && i !== S.cur ? 'none' : '';
    d.label.textContent = labelFor(p, i);
    if (d.active && d.dims !== w + 'x' + h) d.active = false;
  });
  if (animate && S.mode === 'flip') {
    const d = dom.get(curPage().id);
    d.wrap.classList.remove('flip-anim');
    void d.wrap.offsetWidth;
    d.wrap.classList.add('flip-anim');
  }
  refreshVisibility();
  updatePageUI();
  updateCursor();
  scheduleRerez();
}

// بعد التكبير/التصغير: نعيد رسم الصفحات بدقة جديدة (بعد ما الحركة تهدى)
let rerezTimer = 0;
function scheduleRerez() {
  clearTimeout(rerezTimer);
  rerezTimer = setTimeout(() => {
    const res = resFactor();
    for (const p of S.pages) {
      const d = dom.get(p.id);
      if (d && d.active && Math.abs(d.res - res) > 0.01) activate(p, d);
    }
    renderSelection();
  }, 140);
}

// نجهّز الـ canvas للصفحات القريبة من الشاشة فقط (لتوفير الذاكرة)
function refreshVisibility() {
  const vr = host.getBoundingClientRect();
  S.pages.forEach((p, i) => {
    const d = dom.get(p.id);
    if (!d) return;
    let near = false;
    if (!(S.mode === 'flip' && i !== S.cur)) {
      const r = d.wrap.getBoundingClientRect();
      near = r.bottom > vr.top - vr.height && r.top < vr.bottom + vr.height;
    }
    if (near && !d.active) activate(p, d);
    else if (!near && d.active) deactivate(d);
    else if (near && p.orient === 'infinite' && !drawing && !selDrag) {
      const wv = infWindow(p, d), h = dims(p)[1];
      if ((wv.vt < d.oy && d.oy > 0) || (wv.vb > d.oy + d.wh && d.oy + d.wh < h)) activate(p, d);
    }
  });
  growNearBottom();
}

// لما تنزل لآخر البورد المفتوحة بتكبر لوحدها
function growNearBottom() {
  const vr = host.getBoundingClientRect();
  let grew = false;
  S.pages.forEach((p, i) => {
    if (p.orient !== 'infinite' || (S.mode === 'flip' && i !== S.cur)) return;
    const d = dom.get(p.id);
    if (!d) return;
    const r = d.wrap.getBoundingClientRect();
    if (r.bottom < vr.bottom + vr.height * 0.6 && r.top < vr.bottom) { p.h = dims(p)[1] + INF_STEP; grew = true; }
  });
  if (grew) setTimeout(layout, 0);
}
function growFor(p, y) {
  if (p.orient !== 'infinite') return;
  const h = dims(p)[1];
  if (y > h - 800) { p.h = Math.ceil((y + 1600) / INF_STEP) * INF_STEP; layout(); }
}

// البورد المفتوحة: الكانفاس بيغطي الجزء اللي قدامك بس (وشوية فوق وتحت)
function infWindow(p, d) {
  const [, h] = dims(p);
  const vr = host.getBoundingClientRect(), r = d.wrap.getBoundingClientRect();
  const k = h / (r.height || 1);
  const vt = (vr.top - r.top) * k, vb = (vr.bottom - r.top) * k, m = Math.max(500, vb - vt);
  const oy = clamp(Math.floor((vt - m) / 500) * 500, 0, h);
  const ob = clamp(Math.ceil((vb + m) / 500) * 500, oy + 500, h);
  return { oy, wh: Math.max(1, ob - oy), vt, vb };
}

function activate(p, d) {
  const [w, h] = dims(p);
  let oy = 0, wh = h;
  if (p.orient === 'infinite') ({ oy, wh } = infWindow(p, d));
  // الصفحة الكبيرة: بنحدد حجم الكانفاس عشان الذاكرة
  const res = Math.min(resFactor(), Math.sqrt(MAX_CANVAS_PX / (w * wh)));
  for (const c of [d.bg, d.ink, d.live]) {
    c.width = Math.round(w * res);
    c.height = Math.round(wh * res);
    c.style.top = (oy / h * 100) + '%';
    c.style.height = (wh / h * 100) + '%';
  }
  d.oy = oy; d.wh = wh;
  d.res = res;
  d.dims = w + 'x' + h;
  d.active = true;
  renderBg(p);
  renderInk(p);
  if (S.sel && S.sel.pid === p.id) renderSelection();
}

function deactivate(d) {
  for (const c of [d.bg, d.ink, d.live]) { c.width = 1; c.height = 1; }
  d.active = false;
  d.res = 0;
}

// كانفاس الكتابة من غير ما نمسحه (عشان نضيف الخط الجديد بس)
function inkCtx(d) {
  const ctx = d.ink.getContext('2d');
  ctx.setTransform(d.res, 0, 0, d.res, 0, -(d.oy || 0) * d.res);
  return ctx;
}
function liveCtx(d) {
  const ctx = d.live.getContext('2d');
  ctx.setTransform(d.res, 0, 0, d.res, 0, -(d.oy || 0) * d.res);
  return ctx;
}

function ctxFor(canvas, d) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(d.res, 0, 0, d.res, 0, -(d.oy || 0) * d.res);
  return ctx;
}

function renderBg(p) {
  const d = dom.get(p.id);
  if (!d) return;
  d.wrap.style.background = p.color;
  if (!d.active) return;
  const [w, h] = dims(p);
  const ctx = ctxFor(d.bg, d);
  drawPaper(ctx, p.paper, p.color, w, h);
  drawPageBg(ctx, p);
}

function renderInk(p, extra) {
  const d = dom.get(p.id);
  if (!d || !d.active) return;
  const ctx = ctxFor(d.ink, d);
  const cull = p.orient === 'infinite', y0 = d.oy || 0, y1 = y0 + (d.wh || 1e9);
  for (const o of p.objects) {
    if (inkSkip && inkSkip.has(o)) continue;
    if (cull) { const b = bbox(o); if (b.b < y0 || b.t > y1) continue; }
    drawObj(ctx, o);
  }
  if (extra) drawObj(ctx, extra);
}
let inkSkip = null;
// إعادة رسم الصفحة مرة واحدة بس في كل فريم
const inkPending = new Set();
let inkRaf = 0;
function scheduleInk(p) {
  inkPending.add(p);
  if (inkRaf) return;
  inkRaf = requestAnimationFrame(() => { inkRaf = 0; for (const q of inkPending) renderInk(q); inkPending.clear(); });
}

function renderAllInk() { for (const p of S.pages) renderInk(p); }

function clearLive(p) {
  const d = dom.get(p.id);
  if (d && d.active) { ctxFor(d.live, d); d.live.style.opacity = ''; }
}

// لما ترفع القلم: بننقل الخط اللي اترسم فعلاً من طبقة الكتابة للصفحة (نسخ صورة صغيرة بدل حساب الخط كله من الأول)
function commitToInk(p, o) {
  const d = dom.get(p.id);
  if (!d || !d.active) return;
  if (o.type !== 'stroke' || o.tool === 'brush' || !drawnLive) { addToInk(p, o); return; }
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  // قلم الضغط: بنرسم نفس الخطوط البسيطة على الصفحة مباشرةً. ما بننسخش من طبقة الكتابة لأن عليها الجزء المتوقّع،
  // ولأن النسخ منها بياخد آخر فريم اتعرض بس، فآخر الخط ممكن يضيع
  if (o.pr && o.tool === 'pen') {
    const ctx = inkCtx(d), f = o.pts[0];
    ctx.save();
    pressureDot(ctx, o, f);
    pressureSegs(ctx, o, o.pts);
    ctx.restore();
    idle(() => strokeGeom(o));
    return;
  }
  const b = bbox(o), res = d.res, oy = d.oy || 0;
  const x = clamp(Math.floor(b.l * res) - 2, 0, d.live.width), y = clamp(Math.floor((b.t - oy) * res) - 2, 0, d.live.height);
  const x2 = clamp(Math.ceil(b.r * res) + 2, 0, d.live.width), y2 = clamp(Math.ceil((b.b - oy) * res) + 2, 0, d.live.height);
  if (x2 <= x || y2 <= y) return;
  const ctx = d.ink.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (o.tool === 'highlighter') ctx.globalAlpha = 0.35;
  ctx.drawImage(d.live, x, y, x2 - x, y2 - y, x, y, x2 - x, y2 - y);
  ctx.restore();
  // نجهّز شكل الخط النهائي بعدين لما الجهاز يفضى (عشان إعادة الرسم بعد كده)
  idle(() => strokeGeom(o));
}
let drawnLive = false;

// بيضيف عنصر واحد على الصفحة من غير ما يعيد رسم الصفحة كلها
function addToInk(p, o) {
  const d = dom.get(p.id);
  if (!d || !d.active) return;
  drawObj(inkCtx(d), o);
}

function updatePageUI() {
  const p = curPage();
  $('#pageInfo').textContent = `${S.cur + 1} / ${S.pages.length}`;
  if (document.activeElement !== $('#pageName')) $('#pageName').value = p.name;
  $('#prevBtn').disabled = S.cur === 0;
  $('#nextBtn').disabled = S.cur === S.pages.length - 1;
  S.pages.forEach((pg, i) => {
    const d = dom.get(pg.id);
    if (d) d.wrap.classList.toggle('current', i === S.cur && S.pages.length > 1 && S.mode === 'continuous');
  });
  updatePaperButton();
}

function goToPage(i, smooth = true) {
  i = clamp(i, 0, S.pages.length - 1);
  const changed = i !== S.cur;
  if (changed && S.sel) clearSelection();
  if (changed) saveSoon();
  S.cur = i;
  if (S.mode === 'flip') {
    layout(changed);
    host.scrollTop = 0;
  } else {
    const d = dom.get(curPage().id);
    scrollLockUntil = performance.now() + (smooth ? 700 : 100);
    host.scrollTo({ top: d.wrap.offsetTop - 34, behavior: smooth ? 'smooth' : 'auto' });
    updatePageUI();
  }
}

let scrollLockUntil = 0;
function syncCurrentFromScroll() {
  if (S.mode !== 'continuous' || drawing || performance.now() < scrollLockUntil) return;
  const vr = host.getBoundingClientRect();
  const mid = vr.top + vr.height / 2;
  let best = S.cur, bestDist = Infinity;
  S.pages.forEach((p, i) => {
    const r = dom.get(p.id).wrap.getBoundingClientRect();
    const dist = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
    if (dist < bestDist) { bestDist = dist; best = i; }
  });
  if (best !== S.cur) { S.cur = best; updatePageUI(); }
}

let scrollRaf = 0;
host.addEventListener('scroll', () => {
  if (textEdit) commitText();
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    refreshVisibility();
    syncCurrentFromScroll();
  });
});
window.addEventListener('resize', () => refreshVisibility());

/* =========================================================
   التكبير (زووم)
   ========================================================= */

function setZoomLabel() { $('#zoomLabel').textContent = Math.round(S.zoom * 100) + '%'; }

// نقطة على الصفحة تحت مكان معيّن على الشاشة (عشان الزووم يفضل حوالين نفس النقطة)
function anchorAt(cx, cy) {
  let best = null, bestD = Infinity;
  S.pages.forEach((p, i) => {
    if (S.mode === 'flip' && i !== S.cur) return;
    const r = dom.get(p.id).wrap.getBoundingClientRect();
    const d = cy < r.top ? r.top - cy : cy > r.bottom ? cy - r.bottom : 0;
    if (d < bestD) { bestD = d; best = { p, fx: (cx - r.left) / r.width, fy: (cy - r.top) / r.height }; }
  });
  return best;
}

function zoomAt(z, cx, cy, anchor, toX = cx, toY = cy) {
  z = clamp(Math.round(z * 1000) / 1000, 0.2, 5);
  anchor = anchor || anchorAt(cx, cy);
  S.zoom = z;
  layout();
  if (anchor) {
    const r = dom.get(anchor.p.id).wrap.getBoundingClientRect();
    host.scrollLeft += r.left + anchor.fx * r.width - toX;
    host.scrollTop += r.top + anchor.fy * r.height - toY;
  }
  setZoomLabel();
  drawRuler();
  refreshVisibility();
  scheduleRerez();
}

function zoomCenter(factor) {
  const r = host.getBoundingClientRect();
  zoomAt(S.zoom * factor, r.left + r.width / 2, r.top + r.height / 2);
}

function fitZoom() {
  const maxW = Math.max(...S.pages.map((p) => dims(p)[0]));
  let z = (host.clientWidth - 70) / maxW;
  if (S.mode === 'flip' && curPage().orient !== 'infinite') z = Math.min(z, (host.clientHeight - 80) / dims(curPage())[1]);
  S.zoom = clamp(Math.min(z, 2), 0.2, 5);
  layout();
  setZoomLabel();
  drawRuler();
  if (S.mode === 'continuous') goToPage(S.cur, false);
}

let wheelLock = false;
host.addEventListener('wheel', (e) => {
  if (e.ctrlKey) {
    e.preventDefault();
    zoomAt(S.zoom * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
  } else if (S.mode === 'flip' && host.scrollHeight <= host.clientHeight + 2) {
    if (wheelLock) return;
    wheelLock = true;
    setTimeout(() => (wheelLock = false), 350);
    goToPage(S.cur + (e.deltaY > 0 ? 1 : -1));
  }
}, { passive: false });

/* ---------------- اللمس: زووم بالصباعين + تحريك ---------------- */
const touches = new Map();
let gesture = null; // زووم بصباعين
let pan = null;     // تحريك بصباع أو بأداة اليد
let spaceHeld = false;

function touchPair() {
  const [a, b] = [...touches.values()];
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
}

function startGesture() {
  pan = null;
  const t = touchPair();
  const r = pagesEl.getBoundingClientRect();
  gesture = { z0: S.zoom, d0: t.d, m0x: t.mx, m0y: t.my, rx: r.left, ry: r.top, anchor: anchorAt(t.mx, t.my), k: 1, mx: t.mx, my: t.my };
}

function updateGesture() {
  const g = gesture, t = touchPair();
  const z = clamp(g.z0 * t.d / g.d0, 0.2, 5);
  g.k = z / g.z0; g.mx = t.mx; g.my = t.my;
  const cx = g.m0x - g.rx, cy = g.m0y - g.ry;
  const tx = t.mx - g.rx - cx * g.k, ty = t.my - g.ry - cy * g.k;
  pagesEl.style.transform = `translate(${tx}px, ${ty}px) scale(${g.k})`;
}

function endGesture() {
  const g = gesture;
  gesture = null;
  pagesEl.style.transform = '';
  if (Math.abs(g.k - 1) > 0.01) zoomAt(g.z0 * g.k, g.m0x, g.m0y, g.anchor, g.mx, g.my);
  else { host.scrollLeft -= g.mx - g.m0x; host.scrollTop -= g.my - g.m0y; }
}

function startPan(e) {
  pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: host.scrollLeft, st: host.scrollTop };
  try { host.setPointerCapture(e.pointerId); } catch { /* ignore */ }
}

host.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      cancelDrawing();
      startGesture();
      try { host.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.stopPropagation(); e.preventDefault();
      return;
    }
    if (touches.size > 2) { e.stopPropagation(); return; }
    if (S.penOnly || S.tool === 'hand') { startPan(e); e.stopPropagation(); e.preventDefault(); return; }
    return; // صباع واحد = رسم
  }
  if (S.tool === 'hand' || spaceHeld || e.button === 1) {
    startPan(e);
    e.stopPropagation(); e.preventDefault();
  }
}, true);

host.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture) { updateGesture(); e.stopPropagation(); return; }
  }
  if (pan && pan.id === e.pointerId) {
    host.scrollLeft = pan.sl - (e.clientX - pan.x);
    host.scrollTop = pan.st - (e.clientY - pan.y);
    e.stopPropagation();
  }
}, true);

function endTouch(e) {
  if (e.pointerType === 'touch') {
    touches.delete(e.pointerId);
    if (gesture && touches.size < 2) { endGesture(); e.stopPropagation(); }
  }
  if (pan && pan.id === e.pointerId) { pan = null; e.stopPropagation(); }
}
host.addEventListener('pointerup', endTouch, true);
host.addEventListener('pointercancel', endTouch, true);

/* =========================================================
   الرسم بالماوس / القلم / اللمس
   ========================================================= */

let drawing = null; // { p, obj, snap, ... }
let liveRaf = 0;
let penSeen = false;

// مكان الصفحة على الشاشة بيتحفظ طول ما القلم نازل، عشان ما نحسبوش مع كل نقطة
function pageRect(d) { return d._rc || d.live.getBoundingClientRect(); }
function lockRect(p) { const d = dom.get(p.id); if (d) d._rc = d.live.getBoundingClientRect(); }
function unlockRects() { for (const d of dom.values()) d._rc = null; }
host.addEventListener('scroll', unlockRects, { passive: true });

function clientToPage(cx, cy, p) {
  const d = dom.get(p.id);
  const r = pageRect(d);
  const [w, h] = dims(p);
  const wh = d.active ? d.wh : h, oy = d.active ? d.oy : 0;
  return [(cx - r.left) / r.width * w, (cy - r.top) / r.height * wh + oy];
}

function pageScale(p) {
  const d = dom.get(p.id);
  return pageRect(d).width / dims(p)[0];
}

function notePen(e) {
  if (e.pointerType !== 'pen' || penSeen) return;
  penSeen = true;
  const chip = $('#penChip');
  chip.textContent = 'القلم شغال ✓';
  chip.classList.add('on');
  toast('تم اكتشاف القلم — حساسية الضغط شغالة', 2600);
}
window.addEventListener('pointerdown', notePen, true);
window.addEventListener('pointermove', notePen, true);

function cancelDrawing() {
  if (!drawing) return;
  if (drawing.hold) clearTimeout(drawing.hold.t);
  const p = drawing.p;
  if (drawing.objErase && drawing.erased.length) p.objects = drawing.before.slice();
  drawing = null;
  unlockRects();
  renderInk(p);
  clearLive(p);
}

function onDown(e, p) {
  drawnLive = false;
  penAhead.pts = []; penAhead.box = null; penAhead.hist = [];
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (S.penOnly && e.pointerType === 'touch') return;
  if (textEdit) { commitText(); return; }
  e.preventDefault();
  const i = pageIndex(p);
  if (i !== S.cur) { S.cur = i; updatePageUI(); saveSoon(); }

  // زر الممحاة في أقلام التابلت، والزرار الجانبي حسب الإعداد
  let tool = (e.buttons & 32) ? 'eraser' : S.tool;
  if (e.pointerType === 'pen' && (e.buttons & 2) && S.barrel !== 'none') {
    if (S.barrel === 'undo') { undo(); return; }
    if (S.barrel === 'redo') { redo(); return; }
    tool = S.barrel;
  }
  const [x, y] = clientToPage(e.clientX, e.clientY, p);

  if (tool === 'text') { openText(e, p); return; }
  if (tool === 'zoomin' || tool === 'zoomout') {
    const out = tool === 'zoomout' || e.altKey;
    zoomAt(S.zoom * (out ? 1 / 1.5 : 1.5), e.clientX, e.clientY);
    return;
  }

  try { e.target.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  lockRect(p);

  if (tool === 'select') { selectDown(e, p, x, y); return; }
  if (tool === 'laser') { laserDown(p, x, y); return; }
  if (tool === 'compass') { compassDown(e, p, x, y); scheduleLive(); return; }

  if (S.sel) clearSelection();

  if (tool === 'shape') {
    drawing = { p, obj: { type: 'shape', shape: S.shape, color: S.color, size: S.size, fill: S.fill, dash: S.dash, x1: r1(x), y1: r1(y), x2: r1(x), y2: r1(y) } };
  } else if (tool === 'eraser' && S.eraserMode === 'object') {
    drawing = { p, objErase: true, before: p.objects.slice(), erased: [], hover: e };
    eraseAt(p, x, y);
  } else {
    const isPen = e.pointerType === 'pen';
    const pr = S.pressureOn && (isPen || S.sim) && (tool === 'pen' || tool === 'brush');
    const obj = { type: 'stroke', tool, color: S.color, size: S.size, pts: [] };
    if (pr) { obj.pr = true; obj.ps = Math.round(S.sens) / 100; }
    drawing = { p, obj, isPen, snap: rulerSnapStart(e.clientX, e.clientY), lastP: null, lastT: e.timeStamp };
    addPoint(e, p);
    if (tool !== 'eraser') armHold(e);
  }
  scheduleLive();
}

function addPoint(ev, p) {
  const o = drawing.obj;
  let cx = ev.clientX, cy = ev.clientY;
  if (drawing.snap) [cx, cy] = rulerSnap(cx, cy, drawing.snap, strokeWidth(o) / 2 * pageScale(p));
  const [x, y] = clientToPage(cx, cy, p);
  const last = o.pts[o.pts.length - 1];
  if (last && Math.abs(last[0] - x) < 0.5 && Math.abs(last[1] - y) < 0.5) return;
  let pr = 0.5;
  if (o.pr) {
    let raw;
    if (drawing.isPen) {
      raw = ev.pressure > 0 ? ev.pressure : 0.5;
    } else {
      // محاكاة: الحركة السريعة = خط أرفع
      const dt = Math.max(1, ev.timeStamp - drawing.lastT);
      const speed = last ? Math.hypot(x - last[0], y - last[1]) / dt : 0;
      raw = clamp(0.85 - speed * 0.22, 0.18, 0.85);
    }
    const prev = drawing.lastP == null ? raw : drawing.lastP;
    pr = drawing.isPen ? prev * 0.45 + raw * 0.55 : prev * 0.75 + raw * 0.25;
    drawing.lastP = pr;
    drawing.lastT = ev.timeStamp;
  }
  o.pts.push([r1(x), r1(y), Math.round(pr * 100) / 100]);
}

function eraseAt(p, x, y) {
  const tol = strokeWidth({ tool: 'eraser', size: S.size }) / 2;
  let hit = false;
  for (let i = p.objects.length - 1; i >= 0; i--) {
    const o = p.objects[i];
    if (hitObj(o, x, y, tol)) { drawing.erased.push(o); p.objects.splice(i, 1); hit = true; }
  }
  if (hit) scheduleInk(p);
}

function onMove(e, p) {
  if (S.tool === 'laser' || laser.down) { laserMove(e, p); return; }
  if (selDrag) { selectMove(e, p); return; }
  if (!drawing) {
    if (S.tool === 'eraser' || (e.buttons & 32)) showEraserCursor(e, p);
    else { hideEraserCursor();     if (S.tool === 'compass') compassHover(e, p); }
    return;
  }
  if (drawing.p !== p) return;
  drawing.hover = e;
  notePrediction(e);
  if (drawing.objErase) {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of (evs.length ? evs : [e])) { const [x, y] = clientToPage(ev.clientX, ev.clientY, p); eraseAt(p, x, y); }
    showEraserCursor(e, p);
    return;
  }
  if (drawing.compass) { compassMove(e, p); scheduleLive(); return; }
  const o = drawing.obj;
  if (o.type === 'stroke') {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of (evs.length ? evs : [e])) addPoint(ev, p);
    if (drawing.hold && Math.hypot(e.clientX - drawing.hold.x, e.clientY - drawing.hold.y) > 6) armHold(e);
  } else {
    const [x, y] = clientToPage(e.clientX, e.clientY, p);
    constrainShape(o, x, y, e.shiftKey);
  }
  scheduleLive();
}

function constrainShape(o, x, y, shift) {
  let dx = x - o.x1, dy = y - o.y1;
  if (['line', 'arrow', 'darrow'].includes(o.shape)) {
    if (shift) {
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
      const len = Math.hypot(dx, dy);
      dx = len * Math.cos(a); dy = len * Math.sin(a);
    }
  } else if (o.shape !== 'circle' && (shift || o.shape === 'square')) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m;
  }
  o.x2 = r1(o.x1 + dx); o.y2 = r1(o.y1 + dy);
}

function onUp(e, p, cancelled) {
  if (!selDrag) unlockRects();
  if (laser.down) { laser.down = false; return; }
  if (selDrag) { selectUp(e, p); return; }
  if (!drawing || drawing.p !== p) return;
  const dr = drawing;
  drawing = null;
  unlockRects();
  if (dr.hold) clearTimeout(dr.hold.t);
  if (dr.compass) { compassUp(dr, p, cancelled); return; }
  if (dr.objErase) {
    if (dr.erased.length) pushUndo({ t: 'list', pid: p.id, before: dr.before, after: p.objects.slice() });
    showEraserCursor(e, p);
    return;
  }
  // تظبيط الشكل شغال: بنجرّبه كمان لما ترفع القلم (مش بس لما تثبّته)
  if (!cancelled && S.autoShape && dr.obj.type === 'stroke' && dr.obj.tool !== 'eraser' && !dr.snap && recognizeShape(dr.obj.pts, false, true)) {
    drawing = dr; snapHeld(dr); unlockRects();
    return;
  }
  const o = dr.obj;
  let keep = !cancelled;
  if (o.type === 'shape') keep = keep && Math.hypot(o.x2 - o.x1, o.y2 - o.y1) > 2;
  delete o._live;
  if (keep) {
    p.objects.push(o);
    pushUndo({ t: 'add', pid: p.id, obj: o });
    // الممحاة اترسمت على الصفحة أول بأول، والباقي بنضيفه لوحده
    if (!(o.type === 'stroke' && o.tool === 'eraser')) commitToInk(p, o);
    growFor(p, bbox(o).b);
  } else {
    renderInk(p);
  }
  clearLive(p);
  if (S.tool === 'eraser') showEraserCursor(e, p);
}

/* ---------------- تعديل الشكل لوحده: ارسم وثبّت القلم ---------------- */
function armHold(e) {
  if (!drawing || !S.autoShape) return;
  if (drawing.hold) clearTimeout(drawing.hold.t);
  const dr = drawing;
  dr.hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => snapHeld(dr), 650) };
}

function snapHeld(dr) {
  if (drawing !== dr || dr.obj.type !== 'stroke' || dr.obj.tool === 'eraser') return;
  const shape = recognizeShape(dr.obj.pts);
  if (!shape) return;
  const o = dr.obj;
  const obj = shape.type === 'shape'
    ? { type: 'shape', shape: shape.shape, color: o.color, size: o.tool === 'highlighter' ? Math.max(o.size * 0.6, 6) : (o.pr ? o.size * 1.1 : o.size), fill: false, dash: false, ...shape.geo }
    : { type: 'stroke', tool: o.tool === 'brush' ? 'pen' : o.tool, color: o.color, size: o.size, pts: shape.pts };
  if (o.tool === 'highlighter' && obj.type === 'shape') obj.alpha = 0.35;
  drawing = null;
  const p = dr.p;
  p.objects.push(obj);
  pushUndo({ t: 'add', pid: p.id, obj });
  addToInk(p, obj);
  clearLive(p);
  if (navigator.vibrate) navigator.vibrate(15);
}

// بيرجّع شكل مظبوط لو الخط شبه خط مستقيم / دايرة / بيضاوي / مستطيل / مثلث / مضلع
// بيدوّر على أقرب نقطتين بين أول الخط وآخره ويرجّع اللفة اللي بينهم بس
function closeLoop(pts, tol) {
  const n = pts.length, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[n - 1];
  let best = null;
  for (let i = 0; i < n && cum[i] < L * 0.25; i++) {
    for (let j = n - 1; j > i && cum[j] > L * 0.6; j--) {
      if (cum[j] - cum[i] < L * 0.6) break;
      const d = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
      if (d < tol && (!best || d < best.d)) best = { d, i, j };
    }
  }
  if (!best || (best.i === 0 && best.j === n - 1)) return null;
  return pts.slice(best.i, best.j + 1);
}

function recognizeShape(raw, trimmed, onLift) {
  // نشيل آخر النقاط اللي اترسمت والقلم ثابت
  const pts = raw.map((q) => [q[0], q[1]]);
  if (pts.length < 6) return null;
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (L < (onLift ? 90 : 30)) return null;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const [x, y] of pts) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  const w = r - l, h = b - t, diag = Math.hypot(w, h);
  const A = pts[0], Z = pts[pts.length - 1];
  const gap = Math.hypot(Z[0] - A[0], Z[1] - A[1]);
  const R = (v) => Math.round(v * 10) / 10;

  // شكل مقفول بإيد: البداية والنهاية غالباً بيعدّوا بعض أو فيهم ديل صغير، فبنقص الزيادة
  if (!trimmed && gap / L < 0.92 && pts.length > 12) {
    const cut = closeLoop(pts, Math.max(30, 0.25 * diag));
    if (cut) return recognizeShape(cut.map((q) => [q[0], q[1], 0.5]), true, onLift);
  }

  // خط مستقيم
  if (gap / L > 0.92) {
    let [x2, y2] = Z;
    const ang = Math.atan2(y2 - A[1], x2 - A[0]);
    const snapA = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(ang - snapA) < 0.08) { const len = Math.hypot(x2 - A[0], y2 - A[1]); x2 = A[0] + len * Math.cos(snapA); y2 = A[1] + len * Math.sin(snapA); }
    return { type: 'shape', shape: 'line', geo: { x1: R(A[0]), y1: R(A[1]), x2: R(x2), y2: R(y2) } };
  }
  const closed = gap < Math.max(25, 0.22 * diag);
  if (!closed || w < 12 || h < 12) return null;

  // مضلع (زوايا واضحة)
  const loop = pts.slice();
  const simp = rdp(loop, Math.max(6, diag * 0.07));
  let corners = simp.slice(0, -1);
  if (Math.hypot(simp[0][0] - simp[simp.length - 1][0], simp[0][1] - simp[simp.length - 1][1]) > Math.max(25, 0.22 * diag)) corners = simp;
  corners = mergeClose(corners, diag * 0.12);
  // بيضاوي/دايرة: المسافة من المركز ثابتة تقريباً
  const cx = (l + r) / 2, cy = (t + b) / 2, rx = w / 2, ry = h / 2;
  let err = 0;
  for (const [x, y] of pts) err += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1);
  err /= pts.length;
  if (err < 0.12 && (corners.length > 4 || corners.length < 3) || err < 0.07) {
    if (Math.abs(w - h) / Math.max(w, h) < 0.18) {
      const rad = (w + h) / 4;
      return { type: 'shape', shape: 'circle', geo: { x1: R(cx), y1: R(cy), x2: R(cx + rad), y2: R(cy) } };
    }
    return { type: 'shape', shape: 'ellipse', geo: { x1: R(l), y1: R(t), x2: R(r), y2: R(b) } };
  }
  if (corners.length === 4) {
    // مستطيل لو الأضلاع شبه أفقية ورأسية
    const axis = corners.every((c, i) => {
      const n = corners[(i + 1) % 4];
      const a = Math.abs(Math.atan2(n[1] - c[1], n[0] - c[0])) % (Math.PI / 2);
      return a < 0.22 || a > Math.PI / 2 - 0.22;
    });
    if (axis) return { type: 'shape', shape: 'rect', geo: { x1: R(l), y1: R(t), x2: R(r), y2: R(b) } };
  }
  if (corners.length >= 3 && corners.length <= 6) {
    // مضلع بخطوط مستقيمة وزوايا حادة (نكرر النقط عشان الزوايا ما تتدورش)
    const out = [];
    for (const c of [...corners, corners[0]]) { out.push([R(c[0]), R(c[1]), 0.5]); out.push([R(c[0]), R(c[1]), 0.5]); }
    return { type: 'stroke', pts: out };
  }
  return null;
}

function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  let idx = 0, max = 0;
  const [a, z] = [pts[0], pts[pts.length - 1]];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distSeg(pts[i][0], pts[i][1], a[0], a[1], z[0], z[1]);
    if (d > max) { max = d; idx = i; }
  }
  if (Math.hypot(z[0] - a[0], z[1] - a[1]) < eps) {
    // خط مقفول: نقسمه عند أبعد نقطة عن البداية
    let far = 0, fi = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = Math.hypot(pts[i][0] - a[0], pts[i][1] - a[1]); if (d > far) { far = d; fi = i; } }
    if (!fi) return [a, z];
    return [...rdp(pts.slice(0, fi + 1), eps).slice(0, -1), ...rdp(pts.slice(fi), eps)];
  }
  if (max <= eps) return [a, z];
  return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}

function mergeClose(cs, minD) {
  const out = [];
  for (const c of cs) if (!out.length || Math.hypot(c[0] - out[out.length - 1][0], c[1] - out[out.length - 1][1]) > minD) out.push(c);
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < minD) out.pop();
  return out;
}

/* ---------------- الفرجار ---------------- */
// أول سحبة: من المركز لحد نصف القطر. تاني سحبة: لف حوالين المركز عشان ترسم القوس
const compass = { p: null, cx: 0, cy: 0, r: 0, armed: false };

function compassDown(e, p, x, y) {
  if (compass.armed && compass.p === p) {
    const a = Math.atan2(y - compass.cy, x - compass.cx);
    drawing = { p, compass: 'sweep', a0: a, last: a, sweep: 0, obj: { type: 'stroke', tool: 'pen', color: S.color, size: S.size, pts: [] } };
  } else {
    compass.armed = false;
    drawing = { p, compass: 'set', cx: x, cy: y, x, y };
  }
}

function compassMove(e, p) {
  const [x, y] = clientToPage(e.clientX, e.clientY, p);
  const dr = drawing;
  if (dr.compass === 'set') { dr.x = x; dr.y = y; return; }
  const a = Math.atan2(y - compass.cy, x - compass.cx);
  let da = a - dr.last;
  if (da > Math.PI) da -= 2 * Math.PI;
  if (da < -Math.PI) da += 2 * Math.PI;
  dr.sweep = clamp(dr.sweep + da, -2 * Math.PI, 2 * Math.PI);
  dr.last = a;
  const n = Math.max(2, Math.ceil(Math.abs(dr.sweep) / (Math.PI / 90)));
  dr.obj.pts = [];
  for (let i = 0; i <= n; i++) {
    const t = dr.a0 + dr.sweep * i / n;
    dr.obj.pts.push([r1(compass.cx + compass.r * Math.cos(t)), r1(compass.cy + compass.r * Math.sin(t)), 0.5]);
  }
}

function compassUp(dr, p, cancelled) {
  if (dr.compass === 'set') {
    const r = Math.hypot(dr.x - dr.cx, dr.y - dr.cy);
    if (r > 4) Object.assign(compass, { p, cx: dr.cx, cy: dr.cy, r, armed: true });
    clearLive(p);
    drawCompassGuide(ctxFor(dom.get(p.id).live, dom.get(p.id)), null);
    if (r > 4) toast('دلوقتي لف حوالين المركز عشان ترسم الدايرة أو القوس', 2600);
    return;
  }
  if (!cancelled && Math.abs(dr.sweep) > 0.03) {
    p.objects.push(dr.obj);
    pushUndo({ t: 'add', pid: p.id, obj: dr.obj });
  }
  // لو اللفة ما اترسمتش نسيب الفرجار مفتوح، غير كده نبدأ من الأول
  if (Math.abs(dr.sweep) > 0.03) compass.armed = false;
  renderInk(p);
  clearLive(p);
  if (compass.armed) drawCompassGuide(ctxFor(dom.get(p.id).live, dom.get(p.id)), null);
}

function compassHover(e, p) {
  if (!compass.armed || compass.p !== p) return;
  const d = dom.get(p.id);
  if (!d.active) return;
  const ctx = ctxFor(d.live, d);
  const [x, y] = clientToPage(e.clientX, e.clientY, p);
  drawCompassGuide(ctx, null, Math.atan2(y - compass.cy, x - compass.cx));
}

function drawCompassGuide(ctx, dr, ang) {
  let cx, cy, r, a;
  if (dr && dr.compass === 'set') { cx = dr.cx; cy = dr.cy; r = Math.hypot(dr.x - cx, dr.y - cy); a = Math.atan2(dr.y - cy, dr.x - cx); }
  else if (compass.armed) { cx = compass.cx; cy = compass.cy; r = compass.r; a = dr ? dr.a0 + dr.sweep : (ang == null ? 0 : ang); }
  else return;
  const z = 1 / S.zoom;
  ctx.save();
  ctx.strokeStyle = 'rgba(140,122,242,.55)';
  ctx.lineWidth = 1.2 * z;
  ctx.setLineDash([6 * z, 6 * z]);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#8c7af2';
  ctx.lineWidth = 2 * z;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); ctx.stroke();
  ctx.fillStyle = '#8c7af2';
  ctx.beginPath(); ctx.arc(cx, cy, 4 * z, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + r * Math.cos(a), cy + r * Math.sin(a), 4 * z, 0, Math.PI * 2); ctx.fill();
  ctx.font = `${13 * z}px Ubuntu, sans-serif`;
  ctx.fillText(`${(r / UNITS_PER_CM).toFixed(1)} سم`, cx + 8 * z, cy - 8 * z);
  ctx.restore();
}

function scheduleLive() {
  if (liveRaf) return;
  liveRaf = requestAnimationFrame(() => {
    liveRaf = 0;
    if (!drawing || drawing.objErase) return;
    const { p, obj } = drawing;
    const d = dom.get(p.id);
    if (!d.active) return;
    if (drawing.compass) { drawCompassGuide(ctxFor(d.live, d), drawing); if (obj) drawObj(liveCtx(d), obj); return; }
    if (obj.type === 'stroke') {
      drawLiveStroke();
      if (obj.tool === 'eraser' && drawing.hover) showEraserCursor(drawing.hover, p);
    } else {
      drawObj(ctxFor(d.live, d), obj);
    }
  });
}

// بنرسم آخر حتة بس من الخط (مش الخط كله كل مرة)
function drawLiveStroke() {
  if (!drawing || !drawing.obj || drawing.obj.type !== 'stroke') return;
  const { p, obj } = drawing;
  const d = dom.get(p.id);
  if (!d || !d.active || (drawing.drawn && obj.pts.length <= drawing.drawn)) return;
  wipeAhead();
  const from = Math.max(0, (drawing.drawn || 0) - 3);
  const part = { ...obj, pts: obj.pts.slice(from), _live: true };
  if (obj.tool === 'eraser') {
    drawObj(inkCtx(d), part);
  } else if (obj.pr && obj.tool === 'pen') {
    // القلم بالضغط: خطوط بسيطة بسُمك مختلف (أخف على كارت الشاشة من شكل كامل كل فريم)
    if (!drawing.drawn) ctxFor(d.live, d);
    const ctx = liveCtx(d), pts = obj.pts, w = strokeWidth(obj), sens = obj.ps == null ? 0.65 : obj.ps;
    ctx.strokeStyle = ctx.fillStyle = obj.color;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], pressureWidth(w, pts[0][2], sens) / 2, 0, Math.PI * 2); ctx.fill(); }
    for (let i = Math.max(1, drawing.drawn || 0); i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      ctx.lineWidth = pressureWidth(w, (a[2] + b[2]) / 2, sens);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
  } else {
    if (!drawing.drawn) {
      ctxFor(d.live, d);
      d.live.style.opacity = obj.tool === 'highlighter' ? '0.35' : '';
    }
    part._opaque = true;
    drawObj(liveCtx(d), part);
  }
  drawing.drawn = obj.pts.length;
  drawnLive = true;
  drawAhead();
}

/* ---------------- توقّع حركة القلم ----------------
   الشاشة بتتأخر حوالي فريم عن سن القلم، فبنرسم حتة صغيرة متوقّعة قدام آخر نقطة حقيقية.
   الحتة دي مؤقتة: بتتمسح مع كل رسمة جديدة وعمرها ما بتتحفظ في الخط. */
const AHEAD_MS = 16;      // المدة اللي بنتوقّعها قدام
const AHEAD_WIN = 12;     // بنقيس السرعة والتسارع على آخر كام مللي ثانية
const AHEAD_MAX_PX = 60;  // أقصى طول للحتة المتوقّعة على الشاشة
const penAhead = { pts: [], box: null, hist: [] };

// سرعة القلم (بكسل/مللي ثانية) في فترة من آخر الحركة
function penVelocity(h, from, to) {
  let n = 0, mt = 0, mx = 0, my = 0;
  for (const q of h) if (q[0] >= from && q[0] <= to) { n++; mt += q[0]; mx += q[1]; my += q[2]; }
  if (n < 2) return null;
  mt /= n; mx /= n; my /= n;
  let den = 0, vx = 0, vy = 0;
  for (const q of h) if (q[0] >= from && q[0] <= to) { const dt = q[0] - mt; den += dt * dt; vx += dt * (q[1] - mx); vy += dt * (q[2] - my); }
  return den < 2 ? null : [vx / den, vy / den];
}

function notePrediction(e) {
  penAhead.pts = [];
  if (!drawing.isPen || drawing.snap || !drawing.obj || !drawing.obj.pr || drawing.obj.tool !== 'pen') return;
  const h = penAhead.hist, evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const q of (evs.length ? evs : [e])) if (!h.length || q.timeStamp > h[h.length - 1][0]) h.push([q.timeStamp, q.clientX, q.clientY]);
  const now = h[h.length - 1];
  while (h.length && h[0][0] < now[0] - AHEAD_WIN * 2) h.shift();
  const v = penVelocity(h, now[0] - AHEAD_WIN, now[0]);
  if (!v) return;
  const u = penVelocity(h, now[0] - AHEAD_WIN * 2, now[0] - AHEAD_WIN);
  const ax = u ? (v[0] - u[0]) / AHEAD_WIN * 0.5 : 0, ay = u ? (v[1] - u[1]) / AHEAD_WIN * 0.5 : 0;
  const vx = v[0] + ax * AHEAD_WIN / 2, vy = v[1] + ay * AHEAD_WIN / 2;
  const at = (t) => [(vx * t + ax * t * t / 2) * 0.9, (vy * t + ay * t * t / 2) * 0.9];
  const end = at(AHEAD_MS), k = Math.min(1, AHEAD_MAX_PX / (Math.hypot(end[0], end[1]) || 1));
  for (const t of [AHEAD_MS / 3, AHEAD_MS * 2 / 3, AHEAD_MS]) { const q = at(t); penAhead.pts.push([now[1] + q[0] * k, now[2] + q[1] * k]); }
}

function pressureDot(ctx, o, f) {
  ctx.fillStyle = o.color;
  ctx.beginPath(); ctx.arc(f[0], f[1], pressureWidth(strokeWidth(o), f[2], o.ps == null ? 0.65 : o.ps) / 2, 0, Math.PI * 2); ctx.fill();
}

function pressureSegs(ctx, o, pts, box) {
  const w = strokeWidth(o), sens = o.ps == null ? 0.65 : o.ps, m = w * 2;
  ctx.strokeStyle = o.color;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (box && (Math.max(a[0], b[0]) + m < box.l || Math.min(a[0], b[0]) - m > box.r || Math.max(a[1], b[1]) + m < box.t || Math.min(a[1], b[1]) - m > box.b)) continue;
    ctx.lineWidth = pressureWidth(w, (a[2] + b[2]) / 2, sens);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
}

function drawAhead() {
  const { p, obj } = drawing;
  if (!penAhead.pts.length || !obj.pts.length) return;
  const d = dom.get(p.id), last = obj.pts[obj.pts.length - 1];
  const tail = [last, ...penAhead.pts.map(([cx, cy]) => [...clientToPage(cx, cy, p), last[2]])];
  pressureSegs(liveCtx(d), obj, tail);
  // حدود المسح على بكسلات كاملة عشان ما يسيبش أثر
  const m = strokeWidth(obj) * 2 + 2, res = d.res, oy = d.oy || 0;
  const xs = tail.map((q) => q[0]), ys = tail.map((q) => q[1]);
  penAhead.box = {
    l: Math.floor((Math.min(...xs) - m) * res) / res, r: Math.ceil((Math.max(...xs) + m) * res) / res,
    t: Math.floor((Math.min(...ys) - m - oy) * res) / res + oy, b: Math.ceil((Math.max(...ys) + m - oy) * res) / res + oy,
  };
}

function wipeAhead() {
  const b = penAhead.box;
  penAhead.box = null;
  if (!b || !drawing || !drawing.obj) return;
  const d = dom.get(drawing.p.id);
  if (!d || !d.active) return;
  const ctx = liveCtx(d), o = drawing.obj;
  ctx.save();
  ctx.beginPath(); ctx.rect(b.l, b.t, b.r - b.l, b.b - b.t); ctx.clip();
  ctx.clearRect(b.l, b.t, b.r - b.l, b.b - b.t);
  const pts = o.pts.slice(0, drawing.drawn || 0);
  if (pts.length) pressureDot(ctx, o, pts[0]);
  pressureSegs(ctx, o, pts, b);
  ctx.restore();
}

// دايرة الممحاة عنصر فوق الصفحة (أخف من إعادة رسم الكانفاس مع كل حركة)
const eraserRing = document.createElement('div');
eraserRing.id = 'eraserRing';
document.body.appendChild(eraserRing);
function showEraserCursor(e, p) {
  const d = dom.get(p.id);
  if (!d || !d.active) return;
  const rad = strokeWidth({ tool: 'eraser', size: S.size }) / 2 * pageScale(p);
  eraserRing.classList.toggle('obj', S.eraserMode === 'object');
  eraserRing.style.width = eraserRing.style.height = (rad * 2) + 'px';
  eraserRing.style.transform = `translate(${e.clientX - rad}px, ${e.clientY - rad}px)`;
  eraserRing.style.display = 'block';
}
function hideEraserCursor() { eraserRing.style.display = 'none'; }

function drawEraserRing(ctx, e, p) {
  const [x, y] = clientToPage(e.clientX, e.clientY, p);
  const rad = strokeWidth({ tool: 'eraser', size: S.size }) / 2;
  ctx.save();
  ctx.lineWidth = 1.5 / S.zoom;
  ctx.strokeStyle = '#8c7af2';
  ctx.fillStyle = S.eraserMode === 'object' ? 'rgba(255,120,140,0.25)' : 'rgba(255,255,255,0.4)';
  ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

/* ---------------- مؤشر الليزر ---------------- */
const laser = { p: null, pts: [], hover: null, down: false, raf: 0 };

function laserDown(p, x, y) {
  laser.p = p; laser.down = true;
  laser.pts.push({ x, y, t: performance.now(), br: true });
  laserLoop();
}
function laserMove(e, p) {
  const [x, y] = clientToPage(e.clientX, e.clientY, p);
  if (laser.p && laser.p !== p) { clearLive(laser.p); laser.pts = []; }
  laser.p = p;
  laser.hover = [x, y];
  if (laser.down) laser.pts.push({ x, y, t: performance.now() });
  laserLoop();
}
function laserLoop() {
  if (laser.raf) return;
  laser.raf = requestAnimationFrame(() => {
    laser.raf = 0;
    const p = laser.p;
    if (!p) return;
    const d = dom.get(p.id);
    if (!d || !d.active) return;
    const now = performance.now();
    laser.pts = laser.pts.filter((q) => now - q.t < 900);
    const ctx = ctxFor(d.live, d);
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = '#ff2d55'; ctx.shadowBlur = 14;
    for (let i = 1; i < laser.pts.length; i++) {
      const a = laser.pts[i - 1], b = laser.pts[i];
      if (b.br) continue;
      const age = (now - b.t) / 900;
      ctx.strokeStyle = `rgba(255,45,85,${(1 - age).toFixed(3)})`;
      ctx.lineWidth = 6 * (1 - age * 0.6);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    if (S.tool === 'laser' && laser.hover) {
      ctx.fillStyle = '#ff2d55';
      ctx.beginPath(); ctx.arc(laser.hover[0], laser.hover[1], 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(laser.hover[0], laser.hover[1], 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (laser.pts.length) laserLoop();
  });
}

/* =========================================================
   أداة التحديد
   ========================================================= */

let selDrag = null;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const OPP = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' };

function handlePos(b, h) {
  const cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2;
  return { nw: [b.l, b.t], n: [cx, b.t], ne: [b.r, b.t], e: [b.r, cy], se: [b.r, b.b], s: [cx, b.b], sw: [b.l, b.b], w: [b.l, cy] }[h];
}

function selBox() {
  if (!S.sel || !S.sel.objs.length) return null;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const o of S.sel.objs) {
    const bb = bbox(o);
    l = Math.min(l, bb.l); t = Math.min(t, bb.t); r = Math.max(r, bb.r); b = Math.max(b, bb.b);
  }
  return { l: l - 4, t: t - 4, r: r + 4, b: b + 4 };
}

function setSelection(p, objs) {
  if (S.sel && S.sel.pid !== p.id) { const old = findPage(S.sel.pid); if (old) clearLive(old); }
  S.sel = objs.length ? { pid: p.id, objs } : null;
  if (!S.sel) clearLive(p);
  renderSelection();
  updateSelUI();
}

function clearSelection() {
  const p = S.sel && findPage(S.sel.pid);
  S.sel = null;
  if (p) clearLive(p);
  updateSelUI();
}

function updateSelUI() {
  const n = S.sel ? S.sel.objs.length : 0;
  $('#selCount').textContent = n ? `(${n})` : '';
}

function renderSelection(marquee) {
  const p = marquee ? marquee.p : S.sel && findPage(S.sel.pid);
  if (!p) return;
  const d = dom.get(p.id);
  if (!d || !d.active) return;
  const ctx = ctxFor(d.live, d);
  const k = 1 / pageScale(p);
  ctx.save();
  if (marquee) {
    ctx.fillStyle = 'rgba(140,122,242,0.12)';
    ctx.strokeStyle = '#8c7af2';
    ctx.lineWidth = 1.2 * k;
    ctx.setLineDash([6 * k, 4 * k]);
    const { x0, y0, x1, y1 } = marquee;
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  }
  const b = selBox();
  if (b && S.sel.pid === p.id) {
    ctx.setLineDash([6 * k, 4 * k]);
    ctx.strokeStyle = '#8c7af2';
    ctx.lineWidth = 1.5 * k;
    ctx.strokeRect(b.l, b.t, b.r - b.l, b.b - b.t);
    ctx.setLineDash([]);
    const hs = 10 * k;
    for (const h of HANDLES) {
      const [x, y] = handlePos(b, h);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#8c7af2';
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      if (h.length === 2) ctx.rect(x - hs / 2, y - hs / 2, hs, hs);
      else ctx.arc(x, y, hs / 2, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
  }
  ctx.restore();
}

function handleAt(p, x, y) {
  const b = selBox();
  if (!b) return null;
  const tol = 11 / pageScale(p);
  for (const h of HANDLES) {
    const [hx, hy] = handlePos(b, h);
    if (Math.abs(x - hx) <= tol && Math.abs(y - hy) <= tol) return h;
  }
  return null;
}

function topHit(p, x, y) {
  const tol = 6 / pageScale(p);
  for (let i = p.objects.length - 1; i >= 0; i--) if (hitObj(p.objects[i], x, y, tol)) return p.objects[i];
  return null;
}

function selectDown(e, p, x, y) {
  const sameP = S.sel && S.sel.pid === p.id;
  let mode = null, handle = null;
  if (sameP) {
    handle = handleAt(p, x, y);
    if (handle) mode = 'resize';
    else {
      const b = selBox();
      if (x >= b.l && x <= b.r && y >= b.t && y <= b.b) mode = 'move';
    }
  }
  if (!mode) {
    const hit = topHit(p, x, y);
    if (hit) {
      if (e.shiftKey && sameP) setSelection(p, S.sel.objs.includes(hit) ? S.sel.objs.filter((o) => o !== hit) : [...S.sel.objs, hit]);
      else setSelection(p, [hit]);
      mode = S.sel ? 'move' : null;
    }
  }
  if (!mode) {
    const add = e.shiftKey && sameP ? S.sel.objs.slice() : [];
    if (!e.shiftKey) clearSelection();
    selDrag = { mode: 'marquee', p, x0: x, y0: y, x1: x, y1: y, add };
    return;
  }
  selDrag = { mode, p, handle, x0: x, y0: y, orig: S.sel.objs.map(cloneObj), b0: selBox(), moved: false, k: pageScale(p) };
  // العناصر المحددة بتتنقل لطبقة لوحدها وبتتحرك بالـ GPU لحد ما تسيب
  const d = dom.get(p.id);
  if (d && d.active) {
    inkSkip = new Set(S.sel.objs);
    renderInk(p);
    renderSelection();
    const lc = liveCtx(d);
    for (const o of S.sel.objs) drawObj(lc, o);
    renderSelectionOver(p);
    d.live.style.transformOrigin = '0 0';
  }
}

// صندوق التحديد فوق العناصر (من غير ما يمسح الطبقة)
function renderSelectionOver(p) {
  const d = dom.get(p.id);
  const b = selBox();
  if (!b) return;
  const ctx = liveCtx(d), k = 1 / pageScale(p);
  ctx.save();
  ctx.setLineDash([6 * k, 4 * k]); ctx.strokeStyle = '#8c7af2'; ctx.lineWidth = 1.5 * k;
  ctx.strokeRect(b.l, b.t, b.r - b.l, b.b - b.t);
  ctx.restore();
}

function marqueePick(sd) {
  const l = Math.min(sd.x0, sd.x1), r = Math.max(sd.x0, sd.x1), t = Math.min(sd.y0, sd.y1), b = Math.max(sd.y0, sd.y1);
  return sd.p.objects.filter((o) => {
    if (o.type === 'stroke' && o.tool === 'eraser') return false;
    const bb = bbox(o);
    if (!(bb.l < r && bb.r > l && bb.t < b && bb.b > t)) return false;
    if (o.type === 'stroke') return o.pts.some((q) => q[0] >= l && q[0] <= r && q[1] >= t && q[1] <= b);
    return true;
  });
}

function selectMove(e, p) {
  const sd = selDrag;
  if (sd.p !== p) return;
  const [x, y] = clientToPage(e.clientX, e.clientY, p);
  if (sd.mode === 'marquee') {
    sd.x1 = x; sd.y1 = y;
    if (sd.raf) return;
    sd.raf = requestAnimationFrame(() => {
      sd.raf = 0;
      if (selDrag !== sd) return;
      renderSelection({ p, x0: sd.x0, y0: sd.y0, x1: sd.x1, y1: sd.y1 });
      // العناصر اللي هتتحدد بتبان وإنت لسه بتسحب
      const d = dom.get(p.id), ctx = liveCtx(d), k = 1 / pageScale(p);
      ctx.save(); ctx.strokeStyle = '#8c7af2'; ctx.lineWidth = 1.2 * k; ctx.setLineDash([4 * k, 3 * k]);
      for (const o of marqueePick(sd)) { const bb = bbox(o); ctx.strokeRect(bb.l, bb.t, bb.r - bb.l, bb.b - bb.t); }
      ctx.restore();
    });
    return;
  }
  sd.moved = true;
  if (sd.mode === 'move') {
    sd.dx = x - sd.x0; sd.dy = y - sd.y0;
    sd.fx = (px, py) => [px + sd.dx, py + sd.dy];
    sd.s = 1;
    dom.get(p.id).live.style.transform = `translate(${sd.dx * sd.k}px, ${sd.dy * sd.k}px)`;
    return;
  } else {
    const b0 = sd.b0, h = sd.handle;
    const [ax, ay] = handlePos(b0, OPP[h]);
    const [hx, hy] = handlePos(b0, h);
    let sx = /[ew]/.test(h) ? (x - ax) / (hx - ax || 1) : 1;
    let sy = /[ns]/.test(h) ? (y - ay) / (hy - ay || 1) : 1;
    if (h.length === 2 && !e.shiftKey) { const s = (sx + sy) / 2; sx = sy = s; }
    sx = Math.max(0.05, sx); sy = Math.max(0.05, sy);
    sd.fx = (px, py) => [ax + (px - ax) * sx, ay + (py - ay) * sy];
    sd.s = h.length === 2 ? (sx + sy) / 2 : sy;
    dom.get(p.id).live.style.transform = `translate(${ax * (1 - sx) * sd.k}px, ${(ay - (dom.get(p.id).oy || 0)) * (1 - sy) * sd.k}px) scale(${sx}, ${sy})`;
  }
}

function selectUp(e, p) {
  const sd = selDrag;
  selDrag = null;
  unlockRects();
  if (sd.raf) cancelAnimationFrame(sd.raf);
  if (sd.mode === 'marquee') {
    const l = Math.min(sd.x0, sd.x1), r = Math.max(sd.x0, sd.x1), t = Math.min(sd.y0, sd.y1), b = Math.max(sd.y0, sd.y1);
    if (r - l < 3 && b - t < 3) { if (!sd.add.length) clearSelection(); else setSelection(sd.p, sd.add); return; }
    setSelection(sd.p, [...new Set([...sd.add, ...marqueePick(sd)])]);
    return;
  }
  // نطبّق الحركة على العناصر مرة واحدة بس
  const d = dom.get(sd.p.id);
  if (d) d.live.style.transform = '';
  inkSkip = null;
  if (sd.moved && sd.fx) S.sel.objs.forEach((o, i) => applyXform(o, sd.orig[i], sd.fx, sd.s));
  renderInk(sd.p);
  if (sd.moved) {
    pushUndo({ t: 'xform', pid: sd.p.id, items: S.sel.objs.map((o, i) => ({ obj: o, before: sd.orig[i], after: cloneObj(o) })) });
  }
  renderSelection();
}

// يعدّل العناصر المحددة (لون / سُمك) مع إمكانية التراجع
function editSelection(fn) {
  if (!S.sel) return false;
  const p = findPage(S.sel.pid);
  const items = S.sel.objs.map((o) => ({ obj: o, before: cloneObj(o) }));
  S.sel.objs.forEach(fn);
  items.forEach((it) => (it.after = cloneObj(it.obj)));
  pushUndo({ t: 'xform', pid: p.id, items });
  renderInk(p);
  renderSelection();
  return true;
}

function listChange(p, newList) {
  pushUndo({ t: 'list', pid: p.id, before: p.objects.slice(), after: newList.slice() });
  p.objects = newList;
  renderInk(p);
}

const selActions = {
  del() {
    if (!S.sel) return;
    const p = findPage(S.sel.pid);
    const set = new Set(S.sel.objs);
    listChange(p, p.objects.filter((o) => !set.has(o)));
    clearSelection();
  },
  dup(offset = 24) {
    if (!S.sel) return;
    const p = findPage(S.sel.pid);
    const copies = S.sel.objs.map((o) => { const c = cloneObj(o); applyXform(c, o, (x, y) => [x + offset, y + offset]); return c; });
    listChange(p, [...p.objects, ...copies]);
    setSelection(p, copies);
  },
  front() {
    if (!S.sel) return;
    const p = findPage(S.sel.pid);
    const set = new Set(S.sel.objs);
    listChange(p, [...p.objects.filter((o) => !set.has(o)), ...p.objects.filter((o) => set.has(o))]);
  },
  back() {
    if (!S.sel) return;
    const p = findPage(S.sel.pid);
    const set = new Set(S.sel.objs);
    listChange(p, [...p.objects.filter((o) => set.has(o)), ...p.objects.filter((o) => !set.has(o))]);
  },
  nudge(dx, dy) {
    if (!S.sel) return;
    const p = findPage(S.sel.pid);
    const items = S.sel.objs.map((o) => ({ obj: o, before: cloneObj(o) }));
    S.sel.objs.forEach((o, i) => applyXform(o, items[i].before, (x, y) => [x + dx, y + dy]));
    items.forEach((it) => (it.after = cloneObj(it.obj)));
    pushUndo({ t: 'xform', pid: p.id, items });
    renderInk(p);
    renderSelection();
  },
};

let clipboard = null;

/* ---------------- الصور ---------------- */
function readFileAsDataURL(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
}

// نصغّر الصور الكبيرة جداً عشان ملف السبورة ميتقلش
async function prepareImage(file) {
  const url = await readFileAsDataURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  const max = 2200;
  let { naturalWidth: w, naturalHeight: h } = img;
  if (Math.max(w, h) <= max) return { src: url, w, h };
  const k = max / Math.max(w, h);
  w = Math.round(w * k); h = Math.round(h * k);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(img, 0, 0, w, h);
  const png = /png|gif|webp|svg/.test(file.type);
  return { src: cv.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9), w, h };
}

async function insertImages(files, p = curPage(), at = null) {
  const list = [...files].filter((f) => f.type.startsWith('image/'));
  if (!list.length) return;
  const [pw, ph] = dims(p);
  let center = at;
  if (!center) {
    const hr = host.getBoundingClientRect();
    const [cx, cy] = clientToPage(hr.left + hr.width / 2, hr.top + hr.height / 2, p);
    center = [clamp(cx, pw * 0.2, pw * 0.8), clamp(cy, ph * 0.2, ph * 0.8)];
  }
  const added = [];
  for (const [n, f] of list.entries()) {
    try {
      const im = await prepareImage(f);
      const k = Math.min(1, (pw * 0.6) / im.w, (ph * 0.5) / im.h);
      const w = im.w * k, h = im.h * k;
      added.push({ type: 'image', src: im.src, x: r1(center[0] - w / 2 + n * 30), y: r1(center[1] - h / 2 + n * 30), w: r1(w), h: r1(h) });
    } catch { toast('مقدرتش أفتح الصورة دي'); }
  }
  if (!added.length) return;
  added.forEach((o) => getImage(o.src));
  listChange(p, [...p.objects, ...added]);
  setTool('select');
  setSelection(p, added);
  toast('اسحب المربعات اللي على الأطراف لتغيير مقاس الصورة');
}

$('#imageInput').addEventListener('change', (e) => { insertImages(e.target.files); e.target.value = ''; });

// سحب وإفلات
let dragDepth = 0;
document.addEventListener('dragenter', (e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) { dragDepth++; $('#dropHint').classList.remove('hidden'); } });
document.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dropHint').classList.add('hidden'); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#dropHint').classList.add('hidden');
  const files = e.dataTransfer.files;
  if (!files.length) return;
  if (files.length === 1 && /\.(board|json|bambackup)$/i.test(files[0].name)) {
    files[0].text().then((t) => openFileText(t, files[0].name.replace(/\.[^.]+$/, ''))).catch(() => toast('الملف غير صالح'));
    return;
  }
  const pdf = [...files].find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (pdf) {
    pdf.arrayBuffer().then((b) => importPdf(new Uint8Array(b), pdf.name.replace(/\.[^.]+$/, '')));
    return;
  }
  let target = curPage(), at = null;
  for (const p of S.pages) {
    const d = dom.get(p.id);
    const r = d.wrap.getBoundingClientRect();
    if (d.wrap.style.display !== 'none' && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
      target = p; at = clientToPage(e.clientX, e.clientY, p);
    }
  }
  insertImages(files, target, at);
});

// لصق صورة أو عناصر
document.addEventListener('paste', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); insertImages(files); return; }
  if (clipboard && clipboard.length) {
    e.preventDefault();
    const p = curPage();
    const copies = clipboard.map((o) => { const c = cloneObj(o); applyXform(c, o, (x, y) => [x + 24, y + 24]); return c; });
    clipboard = copies.map(cloneObj);
    listChange(p, [...p.objects, ...copies]);
    setTool('select');
    setSelection(p, copies);
  }
});
document.addEventListener('copy', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (S.sel) { clipboard = S.sel.objs.map(cloneObj); e.preventDefault(); toast('تم النسخ — Ctrl+V للصق'); }
});
document.addEventListener('cut', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (S.sel) { clipboard = S.sel.objs.map(cloneObj); e.preventDefault(); selActions.del(); }
});

/* ---------------- النص ---------------- */
let textEdit = null;
const ta = $('#textEditor');
const measureCtx = document.createElement('canvas').getContext('2d');

function openText(e, p) {
  const scale = pageScale(p);
  const fs = 14 + S.size * 3;
  const [x, y] = clientToPage(e.clientX, e.clientY, p);
  textEdit = { p, x: r1(x), y: r1(y), fs, color: S.color, anchorX: e.clientX, fsPx: fs * scale };
  ta.value = '';
  ta.style.fontSize = textEdit.fsPx + 'px';
  ta.style.color = S.color;
  ta.style.top = e.clientY + 'px';
  ta.classList.remove('hidden');
  sizeTextEditor();
  ta.focus();
  setTimeout(() => ta.focus(), 0);
}

function sizeTextEditor() {
  if (!textEdit) return;
  measureCtx.font = `${textEdit.fsPx}px ${FONT}`;
  const lines = ta.value.split('\n');
  const w = Math.max(80, ...lines.map((l) => measureCtx.measureText(l).width)) + textEdit.fsPx * 0.6;
  ta.style.width = w + 'px';
  ta.style.left = (textEdit.anchorX - w) + 'px';
  ta.style.height = lines.length * textEdit.fsPx * 1.25 + 6 + 'px';
}

function commitText() {
  if (!textEdit) return;
  const t = textEdit;
  textEdit = null;
  const text = ta.value.replace(/\s+$/, '');
  ta.classList.add('hidden');
  if (!text) return;
  const o = { type: 'text', x: t.x, y: t.y, text, color: t.color, fs: t.fs };
  t.p.objects.push(o);
  pushUndo({ t: 'add', pid: t.p.id, obj: o });
  renderInk(t.p);
}

ta.addEventListener('input', sizeTextEditor);
ta.addEventListener('blur', commitText);
ta.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); ta.blur(); }
});

/* =========================================================
   التراجع والإعادة + الحفظ التلقائي
   ========================================================= */

function pushUndo(a) {
  S.undo.push(a);
  if (S.undo.length > 400) S.undo.shift();
  S.redo = [];
  changed();
}

function applyAction(a, reverse) {
  const p = findPage(a.pid);
  if (!p) return;
  if (a.t === 'add') {
    if (reverse) { const k = p.objects.lastIndexOf(a.obj); if (k >= 0) p.objects.splice(k, 1); }
    else p.objects.push(a.obj);
  } else if (a.t === 'list') {
    p.objects = (reverse ? a.before : a.after).slice();
  } else if (a.t === 'xform') {
    for (const it of a.items) Object.assign(it.obj, reverse ? it.before : it.after);
  }
  if (S.sel) {
    const alive = new Set(p.objects);
    const keep = S.sel.pid === p.id ? S.sel.objs.filter((o) => alive.has(o)) : [];
    if (keep.length) S.sel.objs = keep; else clearSelection();
  }
  renderInk(p);
  renderSelection();
  const i = pageIndex(p);
  if (i !== S.cur) goToPage(i);
}

function undo() {
  const a = S.undo.pop();
  if (!a) return;
  applyAction(a, true);
  S.redo.push(a);
  changed();
}

function redo() {
  const a = S.redo.pop();
  if (!a) return;
  applyAction(a, false);
  S.undo.push(a);
  changed();
}

/* =========================================================
   مخزن السبورات (حفظ تلقائي لكل سبورة لوحدها)
   ========================================================= */

// في Electron بنحفظ ملفات على الجهاز، وفي المتصفح بنستخدم localStorage
// mtime = وقت آخر تعديل على الجهاز. لو السبورة جاية من المزامنة (_keep) بتحتفظ بوقتها الأصلي
function keepMtime(meta) {
  const m = { ...meta, mtime: meta._keep && meta.mtime ? meta.mtime : Date.now() };
  delete m._keep;
  return m;
}
const localStore = {
  async list() { try { return JSON.parse(localStorage.getItem('bam-index')) || []; } catch { return []; } },
  async load(id) { return localStorage.getItem('bam-board-' + id); },
  async save(meta, text) {
    meta = keepMtime(meta);
    localStorage.setItem('bam-board-' + meta.id, text);
    const idx = (await this.list()).filter((m) => m.id !== meta.id);
    idx.push(meta);
    localStorage.setItem('bam-index', JSON.stringify(idx));
    return true;
  },
  async meta(meta) {
    const idx = await this.list();
    const i = idx.findIndex((m) => m.id === meta.id);
    if (i >= 0) idx[i] = { ...idx[i], ...meta, mtime: Date.now() };
    localStorage.setItem('bam-index', JSON.stringify(idx));
    return true;
  },
  async remove(id) {
    localStorage.removeItem('bam-board-' + id);
    localStorage.setItem('bam-index', JSON.stringify((await this.list()).filter((m) => m.id !== id)));
    return true;
  },
};
const store = (window.native && window.native.store) || localStore;

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtDate = (t, withTime = true) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', withTime
  ? { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }
  : { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(t));
const defaultName = (t) => 'سبورة ' + fmtDate(t);

let saveTimer = 0, dirty = false, saving = null;
function changed(save = true) {
  $('[data-action=undo]').disabled = !S.undo.length;
  $('[data-action=redo]').disabled = !S.redo.length;
  if (!save) return;
  dirty = true;
  setSaveState('pending');
  // الحفظ التلقائي كل 5 دقايق (وكمان لما تقلب صفحة أو تقفل البرنامج)
  if (!saveTimer) saveTimer = setTimeout(idleSave, AUTOSAVE_MS);
}
const AUTOSAVE_MS = 5 * 60 * 1000;
function saveSoon() { if (dirty) { clearTimeout(saveTimer); saveTimer = setTimeout(idleSave, 50); } }
document.addEventListener('visibilitychange', () => { if (document.hidden) saveSoon(); });
// الحفظ بيستنى لحد ما تبطّل كتابة، عشان ما يقطعش الخط
function idleSave() {
  saveTimer = 0;
  if (drawing) { saveTimer = setTimeout(idleSave, 1200); return; }
  if (window.requestIdleCallback) requestIdleCallback(() => saveCurrent(), { timeout: 1500 });
  else saveCurrent();
}

// الضغط على حالة الحفظ بيحفظ فوراً
$('#saveState').addEventListener('click', async () => {
  if (!dirty) { toast('السبورة محفوظة ✓'); return; }
  await saveCurrent(true);
  toast('اتحفظت ✓');
});

function setSaveState(st) {
  const el = $('#saveState');
  if (!el) return;
  el.dataset.state = st;
  el.textContent = st === 'pending' ? 'هيتحفظ تلقائي' : st === 'saving' ? 'بيتحفظ...' : st === 'error' ? 'الحفظ فشل!' : 'اتحفظ ✓';
}

function serialize() {
  return {
    app: 'bam-board', v: 3, id: S.boardId, name: S.name, created: S.created, updated: S.updated, mode: S.mode,
    folder: S.folder || '', pinned: !!S.pinned,
    pages: S.pages.map((p) => ({ name: p.name, paper: p.paper, color: p.color, orient: p.orient, ...(p.orient === 'infinite' ? { h: dims(p)[1] } : {}), objects: p.objects, ...(p.bg ? { bg: p.bg } : {}), ...(p.notes ? { notes: p.notes } : {}) })),
  };
}

function boardThumb() {
  const p = S.pages[0];
  if (!p) return '';
  try { return renderExport(p, 0.24, true, p.orient === 'infinite' ? [0, 1000] : null).toDataURL('image/jpeg', 0.7); } catch { return ''; }
}

// بيحفظ السبورة الحالية فوراً (لو فيها تعديل)
let thumbCache = '', thumbAt = 0, thumbStale = false, thumbFor = '';
async function saveCurrent(full = false) {
  clearTimeout(saveTimer); saveTimer = 0;
  if (dirty) setSaveState('saving');
  if (full && thumbStale) dirty = true;
  if (!dirty) return saving;
  if (saving) { await saving; if (!dirty) return; }
  dirty = false;
  S.updated = Date.now();
  const meta = { id: S.boardId, name: S.name, created: S.created, updated: S.updated, pages: S.pages.length, thumb: (full || !thumbCache || thumbFor !== S.boardId || Date.now() - thumbAt > 20000) ? (thumbStale = false, thumbAt = Date.now(), thumbFor = S.boardId, thumbCache = boardThumb()) : (thumbStale = true, thumbCache), folder: S.folder || '', pinned: !!S.pinned };
  saving = (async () => {
    try {
      await store.save(meta, JSON.stringify(serialize()));
      if (!dirty) setSaveState('saved');
      if (window.cloudAfterSave) window.cloudAfterSave();
    } catch (err) {
      console.error(err);
      dirty = true;
      setSaveState('error');
      toast('الحفظ التلقائي فشل: ' + (err.message || err), 4000);
    } finally { saving = null; }
  })();
  return saving;
}
const flushSave = () => saveCurrent(true);

function saveSettings() {
  const { tool, shape, color, size, eraserMode, pressureOn, sens, sim, penOnly, theme, autoShape, barrel, favs } = S;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ tool, shape, color, size, eraserMode, pressureOn, sens, sim, penOnly, theme, autoShape, barrel, favs })); } catch { /* ignore */ }
}

function normalizePage(p) {
  let paper = p.paper || 'plain', color = p.color || '#ffffff';
  if (paper === 'green') { paper = 'plain'; color = p.color || '#1f4a37'; }
  if (paper === 'black') { paper = 'plain'; color = p.color || '#1c1f24'; }
  if (!TEMPLATES.some((t) => t[0] === paper)) paper = 'plain';
  return {
    id: uid++, name: p.name || '', paper, color,
    orient: PAGE_SIZES[p.orient] ? p.orient : 'portrait',
    h: p.orient === 'infinite' ? Math.max(INF_MIN, +p.h || INF_MIN) : undefined,
    notes: p.notes || '',
    objects: Array.isArray(p.objects) ? p.objects : [],
    bg: p.bg && p.bg.src ? p.bg : null,
  };
}

function loadData(data) {
  if (!data || !Array.isArray(data.pages) || !data.pages.length) throw new Error('bad file');
  for (const [, d] of dom) d.wrap.remove();
  dom.clear();
  S.pages = data.pages.map(normalizePage);
  const now = Date.now();
  S.boardId = data.id || newId();
  S.created = data.created || now;
  S.updated = data.updated || now;
  S.name = data.name || defaultName(S.created);
  S.folder = data.folder || '';
  S.pinned = !!data.pinned;
  S.mode = data.mode === 'flip' ? 'flip' : 'continuous';
  S.cur = 0;
  S.undo = []; S.redo = [];
  S.sel = null;
  $('#docName').value = S.name;
  $$('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === S.mode));
  updateTitle();
  layout();
  fitZoom();
  dirty = false;
  changed(false);
  setSaveState('saved');
}

// بيفتح سبورة جديدة أو ملف (بيحفظ اللي قبلها الأول)
async function openBoardData(data, { fresh = false } = {}) {
  await flushSave();
  if (fresh) { data = { ...data, id: newId(), created: Date.now(), updated: Date.now() }; }
  loadData(data);
  if (fresh) { dirty = true; await saveCurrent(); }
  localStorage.setItem(LAST_KEY, S.boardId);
}

function updateTitle() {
  document.title = `${S.name} — BAM Board`;
  if (window.native) window.native.setTitle(document.title);
}

/* =========================================================
   الحفظ والتصدير
   ========================================================= */

async function saveOne(fileName, filters, bytes, mime) {
  if (window.native) {
    const res = await window.native.saveFile(fileName, filters, bytes);
    return res.ok ? res.path : null;
  }
  downloadBlob(new Blob([bytes], { type: mime }), fileName);
  return fileName;
}

async function saveMany(files, mime) {
  if (window.native) {
    const res = await window.native.saveFiles(files);
    return res.ok ? res.path : null;
  }
  for (const f of files) downloadBlob(new Blob([f.data], { type: mime }), f.name);
  return 'التنزيلات';
}

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// البورد المفتوحة بتتقسم لصفحات عرضية بمقاس A4 وقت التصدير (لحد آخر كتابة)
function infSlices(p) {
  let bottom = 0;
  for (const o of p.objects) bottom = Math.max(bottom, bbox(o).b);
  const out = [];
  for (let y = 0; y < Math.max(bottom, 1); y += 1000) {
    // الأجزاء الفاضية في النص مش بتطلع في الملف
    if (y === 0 || p.objects.some((o) => { const b = bbox(o); return b.b > y && b.t < y + 1000; })) out.push([y, y + 1000]);
  }
  return out;
}

function renderExport(p, scale, withBg, range) {
  const [w, fullH] = dims(p);
  const [y0, y1] = range || [0, fullH];
  const h = y1 - y0;
  const bg = document.createElement('canvas');
  bg.width = Math.round(w * scale); bg.height = Math.round(h * scale);
  const bctx = bg.getContext('2d');
  bctx.setTransform(scale, 0, 0, scale, 0, -y0 * scale);
  drawPaper(bctx, withBg ? p.paper : 'plain', withBg || isDark(p.color) ? p.color : '#ffffff', w, y1);
  drawPageBg(bctx, p);
  const ink = document.createElement('canvas');
  ink.width = bg.width; ink.height = bg.height;
  const ictx = ink.getContext('2d');
  ictx.setTransform(scale, 0, 0, scale, 0, -y0 * scale);
  for (const o of p.objects) { if (range) { const b = bbox(o); if (b.b < y0 || b.t > y1) continue; } drawObj(ictx, o); }
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.drawImage(ink, 0, 0);
  return bg;
}

const canvasBytes = (cv, type, q) => new Promise((res) =>
  cv.toBlob(async (b) => res(new Uint8Array(await b.arrayBuffer())), type, q));

let exportFmt = 'pdf', exportRange = 'all';

function openExport() {
  $('#exportName').value = S.name;
  $('#exportModal').classList.remove('hidden');
  updateExportNote();
  setTimeout(() => { $('#exportName').focus(); $('#exportName').select(); }, 30);
}

function parseRange(str) {
  const out = new Set();
  for (const part of str.split(/[,،]/)) {
    const m = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++)
      if (i >= 1 && i <= S.pages.length) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

function exportIndices() {
  if (exportRange === 'current') return [S.cur];
  if (exportRange === 'custom') return parseRange($('#customRange').value);
  return S.pages.map((_, i) => i);
}

function updateExportNote() {
  const n = exportIndices().length;
  $('#customRange').classList.toggle('hidden', exportRange !== 'custom');
  let t;
  if (!n) t = 'اكتب أرقام الصفحات، مثال: 1-3, 5';
  else if (exportFmt === 'pdf') t = `هيتحفظ ملف PDF واحد فيه ${n === 1 ? 'صفحة واحدة' : n + ' صفحات'}.`;
  else if (n === 1) t = 'هتتحفظ صورة واحدة بالاسم اللي كتبته.';
  else t = `هيتحفظ ${n} صور في فولدر تختاره، كل صورة باسم الملف + اسم أو رقم الصفحة.`;
  $('#exportNote').textContent = t;
}

async function doExport() {
  const idx = exportIndices();
  if (!idx.length) { toast('اختار صفحة واحدة على الأقل'); return; }
  const name = sanitize($('#exportName').value) || 'سبورة';
  const withBg = $('#exportBg').checked;
  $('#exportModal').classList.add('hidden');
  toast('جاري التجهيز...', 10000);
  await new Promise((r) => setTimeout(r, 30));
  try {
    await imagesReady();
    await document.fonts.ready;
    let saved;
    if (exportFmt === 'pdf') {
      const { jsPDF } = window.jspdf;
      let doc = null;
      for (const i of idx) {
        const p = S.pages[i];
        for (const range of (p.orient === 'infinite' ? infSlices(p) : [null])) {
          const cv = renderExport(p, p.orient === 'board' ? 1.2 : 2, withBg, range);
          const fmt = p.orient === 'board' ? [1190, 744] : 'a4';
          const ori = p.orient === 'board' || p.orient === 'infinite' ? 'landscape' : p.orient;
          if (!doc) doc = new jsPDF({ orientation: ori, unit: 'pt', format: fmt, compress: true });
          else doc.addPage(fmt, ori);
          const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
          doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, ph, undefined, 'FAST');
        }
      }
      doc.setProperties({ title: name });
      const bytes = new Uint8Array(doc.output('arraybuffer'));
      saved = await saveOne(name + '.pdf', [{ name: 'PDF', extensions: ['pdf'] }], bytes, 'application/pdf');
    } else {
      const ext = exportFmt === 'png' ? 'png' : 'jpg';
      const mime = exportFmt === 'png' ? 'image/png' : 'image/jpeg';
      const files = [];
      const used = new Set();
      for (const i of idx) {
        const p = S.pages[i];
        const ranges = p.orient === 'infinite' ? infSlices(p) : [null];
        for (let k = 0; k < ranges.length; k++) {
          const cv = renderExport(p, p.orient === 'board' ? 1.2 : 2, withBg, ranges[k]);
          let fname = idx.length === 1 && ranges.length === 1 ? name : `${name} - ${sanitize(p.name) || 'صفحة ' + (i + 1)}${ranges.length > 1 ? ' - ' + (k + 1) : ''}`;
          while (used.has(fname)) fname += ` (${i + 1})`;
          used.add(fname);
          files.push({ name: `${fname}.${ext}`, data: await canvasBytes(cv, mime, 0.93) });
        }
      }
      const filters = [{ name: ext.toUpperCase(), extensions: [ext] }];
      saved = files.length === 1
        ? await saveOne(files[0].name, filters, files[0].data, mime)
        : await saveMany(files, mime);
    }
    toast(saved ? 'تم الحفظ ✓' : 'تم الإلغاء');
  } catch (err) {
    console.error(err);
    toast('حصلت مشكلة في الحفظ: ' + err.message, 5000);
  }
}

async function saveProject() {
  const bytes = new TextEncoder().encode(JSON.stringify(serialize()));
  const name = sanitize(S.name) || 'سبورة';
  const saved = await saveOne(name + '.board', [{ name: 'ملف سبورة', extensions: ['board'] }], bytes, 'application/json');
  if (saved) toast('تم حفظ نسخة من السبورة في ملف ✓');
}

// بيقرا ملف من الجهاز (Electron أو المتصفح)
async function pickFile(accept, filters, title) {
  if (window.native) {
    const res = await window.native.openFile({ title, filters });
    return res.ok ? res : null;
  }
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) { resolve(null); return; }
      const name = f.name.replace(/\.[^.]+$/, '');
      if (/\.pdf$/i.test(f.name)) resolve({ pdf: new Uint8Array(await f.arrayBuffer()), name });
      else resolve({ text: await f.text(), name });
    };
    inp.click();
  });
}

async function openFileText(text, name) {
  const data = JSON.parse(text);
  if (data.app === 'bam-board-backup') return restoreBackupData(data);
  if (!data.name) data.name = name;
  // لو السبورة دي موجودة عندنا بنفتحها هي، غير كده بتتضاف كسبورة جديدة
  const idx = data.id ? await store.list() : [];
  const exists = data.id && idx.some((m) => m.id === data.id);
  if (exists && data.id !== S.boardId) {
    await flushSave();
    const mine = idx.find((m) => m.id === data.id);
    if ((data.updated || 0) > (mine.updated || 0)) { await openBoardData(data); dirty = true; await saveCurrent(); }
    else await openBoard(data.id);
  } else await openBoardData(data, { fresh: !exists });
  toast('تم فتح السبورة');
}

async function openProject() {
  try {
    const f = await pickFile('.board,.json,.bambackup,.pdf', [{ name: 'سبورة أو PDF', extensions: ['board', 'json', 'pdf'] }, { name: 'باك أب BAM Board', extensions: ['bambackup'] }], 'فتح سبورة أو PDF');
    if (f && f.pdf) await importPdf(f.pdf, f.name);
    else if (f) await openFileText(f.text, f.name);
  } catch (err) {
    console.error(err);
    toast('الملف غير صالح');
  }
}

async function newBoard() {
  await flushSave();
  const hadContent = S.pages.some((p) => p.objects.length);
  const ref = curPage();
  const now = Date.now();
  loadData({ id: newId(), created: now, updated: now, name: defaultName(now), mode: S.mode, folder: histFolder && histFolder !== '*pin' ? histFolder : '', pages: [{ paper: ref ? ref.paper : 'plain', color: ref ? ref.color : '#ffffff', orient: 'infinite', objects: [] }] });
  localStorage.setItem(LAST_KEY, S.boardId);
  $('#historyModal').classList.add('hidden');
  if (hadContent) toast('السبورة اللي فاتت اتحفظت في الهيستوري ✓', 2600);
}

async function openBoard(id) {
  if (id === S.boardId) { $('#historyModal').classList.add('hidden'); return; }
  await flushSave();
  const text = await store.load(id);
  if (!text) { toast('السبورة دي مش موجودة'); renderHistory(); return; }
  try {
    loadData(JSON.parse(text));
    localStorage.setItem(LAST_KEY, S.boardId);
    $('#historyModal').classList.add('hidden');
  } catch { toast('ملف السبورة بايظ'); }
}

/* =========================================================
   الهيستوري
   ========================================================= */

let histList = [];
let histFolder = ''; // '' = الكل، '*pin' = المثبتة، غير كده اسم الفولدر
const FOLDERS_KEY = 'bam-folders';
const savedFolders = () => { try { return JSON.parse(localStorage.getItem(FOLDERS_KEY)) || []; } catch { return []; } };

async function openHistory() {
  await flushSave();
  $('#histSearch').value = '';
  $('#historyModal').classList.remove('hidden');
  await renderHistory();
}

function allFolders() {
  const set = new Set(savedFolders());
  for (const m of histList) if (m.folder) set.add(m.folder);
  return [...set].sort((a, b) => a.localeCompare(b, 'ar'));
}

function renderFolders() {
  const box = $('#histFolders');
  box.innerHTML = '';
  const chip = (label, val, count) => {
    const b = document.createElement('button');
    b.className = 'fchip' + (histFolder === val ? ' active' : '');
    b.innerHTML = `<span></span><small>${count}</small>`;
    b.firstChild.textContent = label;
    b.onclick = () => { histFolder = val; renderHistory(); };
    box.appendChild(b);
    return b;
  };
  chip('الكل', '', histList.length);
  const pins = histList.filter((m) => m.pinned).length;
  if (pins) chip('📌 المثبتة', '*pin', pins);
  for (const f of allFolders()) {
    const b = chip('📁 ' + f, f, histList.filter((m) => m.folder === f).length);
    b.title = 'كليك يمين عشان تحذف الفولدر (السبورات اللي جواه مش هتتمسح)';
    b.oncontextmenu = async (e) => {
      e.preventDefault();
      if (!(await confirmDialog(`تشيل الفولدر "${f}"؟ السبورات اللي جواه هترجع لـ "الكل" ومش هتتمسح.`, 'شيل الفولدر'))) return;
      localStorage.setItem(FOLDERS_KEY, JSON.stringify(savedFolders().filter((x) => x !== f)));
      for (const m of histList.filter((x) => x.folder === f)) await setBoardMeta(m, { folder: '' });
      if (histFolder === f) histFolder = '';
      renderHistory();
    };
  }
  const add = document.createElement('button');
  add.className = 'fchip add';
  add.textContent = '+ فولدر جديد';
  add.onclick = () => {
    const inp = document.createElement('input');
    inp.className = 'fchip-input';
    inp.placeholder = 'اسم الفولدر';
    add.replaceWith(inp);
    inp.focus();
    const done = (ok) => {
      const v = inp.value.trim();
      if (ok && v) {
        localStorage.setItem(FOLDERS_KEY, JSON.stringify([...new Set([...savedFolders(), v])]));
        histFolder = v;
      }
      renderHistory();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  };
  box.appendChild(add);
}

// بيغيّر فولدر أو تثبيت سبورة (من غير ما يغيّر "آخر تعديل")
async function setBoardMeta(m, patch) {
  Object.assign(m, patch);
  if (m.id === S.boardId) {
    if ('folder' in patch) S.folder = patch.folder;
    if ('pinned' in patch) S.pinned = patch.pinned;
  }
  const text = m.id === S.boardId ? JSON.stringify(serialize()) : await store.load(m.id);
  if (!text) { await store.meta({ id: m.id, ...patch }); return; }
  const d = JSON.parse(text);
  Object.assign(d, patch);
  await store.save({ ...m, ...patch }, JSON.stringify(d));
}

async function renderHistory() {
  histList = await store.list();
  if (histFolder && histFolder !== '*pin' && !allFolders().includes(histFolder)) histFolder = '';
  renderFolders();
  const q = $('#histSearch').value.trim().toLowerCase();
  let list = histList;
  if (histFolder === '*pin') list = list.filter((m) => m.pinned);
  else if (histFolder) list = list.filter((m) => m.folder === histFolder);
  if (q) list = list.filter((m) => (m.name || '').toLowerCase().includes(q));
  list = list.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updated || 0) - (a.updated || 0));
  $('#histCount').textContent = histList.length ? `(${histList.length})` : '';
  const grid = $('#histGrid');
  grid.innerHTML = '';
  if (!list.length) {
    grid.innerHTML = `<div class="hist-empty">${q ? 'مفيش سبورة بالاسم ده' : histFolder ? 'الفولدر ده فاضي. افتح أي سبورة واختار الفولدر من زرار 📁 اللي تحتها.' : 'لسه مفيش سبورات محفوظة'}</div>`;
    return;
  }
  const folders = allFolders();
  for (const m of list) {
    const card = document.createElement('div');
    card.className = 'hcard' + (m.id === S.boardId ? ' current' : '') + (m.pinned ? ' pinned' : '');
    card.dataset.id = m.id;
    card.innerHTML = `
      <div class="hthumb" title="افتح">${m.thumb ? `<img alt="">` : ''}${m.id === S.boardId ? '<span class="badge">مفتوحة دلوقتي</span>' : ''}${m.pinned ? '<span class="pin-badge">📌</span>' : ''}</div>
      <input class="hname" spellcheck="false" title="اضغط عشان تغيّر الاسم">
      <div class="hmeta"></div>
      <div class="hbtns">
        <button class="btn icon ghost" data-h="pin" title="${m.pinned ? 'إلغاء التثبيت' : 'تثبيت فوق'}"><svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7"/></svg></button>
        <select class="hfolder" title="الفولدر"><option value="">📁 بدون فولدر</option></select>
        <button class="btn icon ghost" data-h="rename" title="تغيير الاسم"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button>
        <button class="btn icon ghost" data-h="del" title="حذف"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button>
      </div>`;
    if (m.thumb) card.querySelector('img').src = m.thumb;
    if (m.pinned) card.querySelector('[data-h=pin]').classList.add('on');
    const sel = card.querySelector('.hfolder');
    for (const f of folders) { const o = document.createElement('option'); o.value = f; o.textContent = '📁 ' + f; sel.appendChild(o); }
    sel.value = m.folder || '';
    sel.onchange = async () => { await setBoardMeta(m, { folder: sel.value }); toast(sel.value ? `اتنقلت لفولدر "${sel.value}"` : 'اتشالت من الفولدر'); renderHistory(); };
    const inp = card.querySelector('.hname');
    inp.value = m.name || defaultName(m.created || Date.now());
    card.querySelector('.hmeta').textContent =
      `اتعملت ${fmtDate(m.created || m.updated || Date.now())}` +
      (m.updated && m.updated - (m.created || 0) > 60000 ? ` · آخر تعديل ${fmtDate(m.updated)}` : '') +
      ` · ${m.pages || 1} ${(m.pages || 1) > 2 && (m.pages || 1) < 11 ? 'صفحات' : 'صفحة'}`;
    card.querySelector('.hthumb').onclick = () => openBoard(m.id);
    const commit = () => renameBoard(m, inp.value.trim());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') inp.blur();
      if (e.key === 'Escape') { inp.value = m.name; inp.blur(); }
    });
    inp.addEventListener('blur', commit);
    card.querySelector('[data-h=pin]').onclick = async () => { await setBoardMeta(m, { pinned: !m.pinned }); renderHistory(); };
    card.querySelector('[data-h=rename]').onclick = () => { inp.focus(); inp.select(); };
    card.querySelector('[data-h=del]').onclick = () => deleteBoard(m);
    grid.appendChild(card);
  }
}

async function renameBoard(m, name) {
  if (!name || name === m.name) return;
  m.name = name;
  if (m.id === S.boardId) {
    S.name = name;
    $('#docName').value = name;
    updateTitle();
    dirty = true;
    await saveCurrent();
  } else {
    const text = await store.load(m.id);
    if (text) {
      const d = JSON.parse(text);
      d.name = name;
      await store.save({ ...m, name }, JSON.stringify(d));
    } else await store.meta({ id: m.id, name });
  }
  toast('تم تغيير الاسم ✓');
}

async function deleteBoard(m) {
  if (!(await confirmDialog(`تحذف "${m.name}" نهائياً؟ مش هتقدر ترجّعها (إلا لو عندك باك أب).`, 'حذف'))) return;
  await store.remove(m.id);
  if (window.cloudOnDelete) window.cloudOnDelete(m.id);
  if (m.id === S.boardId) {
    const rest = (await store.list()).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    dirty = false;
    if (rest.length) { S.boardId = null; await openBoard(rest[0].id); $('#historyModal').classList.remove('hidden'); }
    else { S.boardId = null; S.pages = []; await newBoard(); $('#historyModal').classList.remove('hidden'); }
  }
  toast('اتحذفت');
  renderHistory();
}

/* =========================================================
   الباك أب
   ========================================================= */

async function openBackup() {
  await flushSave();
  const idx = await store.list();
  $('#backupInfo').textContent = `${idx.length} سبورة في ملف واحد`;
  $('#backupModal').classList.remove('hidden');
}

async function doBackup() {
  await flushSave();
  const idx = await store.list();
  if (!idx.length) { toast('مفيش سبورات لسه'); return; }
  const boards = [];
  for (const m of idx) {
    const text = await store.load(m.id);
    if (!text) continue;
    try { boards.push(JSON.parse(text)); } catch { /* ignore */ }
  }
  const backup = { app: 'bam-board-backup', v: 1, created: Date.now(), boards };
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const bytes = new TextEncoder().encode(JSON.stringify(backup));
  const saved = await saveOne(`BAM Board backup ${stamp}.bambackup`, [{ name: 'باك أب BAM Board', extensions: ['bambackup'] }], bytes, 'application/json');
  if (saved) { $('#backupModal').classList.add('hidden'); toast(`تم الباك أب: ${boards.length} سبورة ✓`, 3000); }
}

async function doRestore() {
  try {
    const f = await pickFile('.bambackup,.json', [{ name: 'باك أب BAM Board', extensions: ['bambackup', 'json'] }], 'اختار ملف الباك أب');
    if (!f) return;
    const data = JSON.parse(f.text);
    if (data.app !== 'bam-board-backup') {
      if (Array.isArray(data.pages)) { await openFileText(f.text, f.name); $('#backupModal').classList.add('hidden'); return; }
      throw new Error('bad');
    }
    await restoreBackupData(data);
  } catch (err) {
    console.error(err);
    toast('ملف الباك أب غير صالح');
  }
}

async function restoreBackupData(data) {
  if (!Array.isArray(data.boards)) throw new Error('bad backup');
  await flushSave();
  const idx = await store.list();
  let added = 0, updated = 0, same = 0;
  for (const b of data.boards) {
    if (!b || !Array.isArray(b.pages)) continue;
    const id = b.id || newId();
    const mine = idx.find((m) => m.id === id);
    if (mine && (mine.updated || 0) >= (b.updated || 0)) { same++; continue; }
    const created = b.created || b.updated || Date.now();
    const board = { ...b, id, created, updated: b.updated || created, name: b.name || defaultName(created) };
    let thumb = '';
    try {
      const pg = normalizePage(board.pages[0] || {});
      thumb = renderExport(pg, 0.24, true, pg.orient === 'infinite' ? [0, 1000] : null).toDataURL('image/jpeg', 0.7);
    } catch { /* ignore */ }
    await store.save({ id, name: board.name, created, updated: board.updated, pages: board.pages.length, thumb, folder: board.folder || '', pinned: !!board.pinned }, JSON.stringify(board));
    if (mine) updated++; else added++;
    // لو السبورة المفتوحة اتحدّثت من الباك أب نعيد فتحها
    if (id === S.boardId) { loadData(board); }
  }
  $('#backupModal').classList.add('hidden');
  const parts = [];
  if (added) parts.push(`${added} سبورة جديدة`);
  if (updated) parts.push(`${updated} اتحدّثت`);
  if (same) parts.push(`${same} موجودة أصلاً`);
  toast('تم الاسترجاع: ' + (parts.join('، ') || 'مفيش حاجة'), 4000);
  await openHistory();
}

/* =========================================================
   القوالب ولون الصفحة
   ========================================================= */

let applyAll = true;
const tplName = (k) => (TEMPLATES.find((t) => t[0] === k) || TEMPLATES[0])[1];

function thumb(pattern, color, w = 132) {
  const cv = document.createElement('canvas');
  const h = Math.round(w * 1.414);
  cv.width = w * 2; cv.height = h * 2;
  const ctx = cv.getContext('2d');
  const k = (w * 2) / 1000;
  ctx.scale(k, k);
  drawPaper(ctx, pattern, color, 1000, 1414);
  return cv;
}

function buildTemplates() {
  const p = curPage();
  const grid = $('#templateGrid');
  grid.innerHTML = '';
  for (const [key, label] of TEMPLATES) {
    const b = document.createElement('button');
    b.className = 'tpl' + (p.paper === key ? ' active' : '');
    b.append(thumb(key, p.color));
    const s = document.createElement('span'); s.textContent = label; b.append(s);
    b.onclick = () => { applyPaper({ paper: key }); buildTemplates(); };
    grid.append(b);
  }
  const pc = $('#pageColors');
  pc.innerHTML = '';
  for (const [c, label] of PAGE_COLORS) {
    const b = document.createElement('button');
    b.className = 'pcolor' + (p.color.toLowerCase() === c ? ' active' : '');
    b.style.background = c;
    b.title = label;
    b.onclick = () => { applyPaper({ color: c }); buildTemplates(); };
    pc.append(b);
  }
  const lab = document.createElement('label');
  lab.className = 'pcolor-custom';
  const inp = document.createElement('input');
  inp.type = 'color';
  inp.value = p.color;
  inp.oninput = () => applyPaper({ color: inp.value });
  inp.onchange = () => buildTemplates();
  const sp = document.createElement('span'); sp.textContent = 'لون تاني';
  lab.append(inp, sp);
  pc.append(lab);
  $$('#orientSeg button').forEach((b) => b.classList.toggle('active', b.dataset.orient === p.orient));
  $$('#applySeg button').forEach((b) => b.classList.toggle('active', (b.dataset.apply === 'all') === applyAll));
}

function applyPaper(ch) {
  const targets = applyAll ? S.pages : [curPage()];
  const wasDark = isDark(curPage().color);
  for (const p of targets) {
    if (ch.paper) p.paper = ch.paper;
    if (ch.color) p.color = ch.color;
    if (ch.orient) p.orient = ch.orient;
  }
  if (ch.orient) { layout(); fitZoom(); }
  else for (const p of targets) renderBg(p);
  // على السبورة الغامقة نختار الطباشير الأبيض تلقائياً والعكس
  const dark = isDark(curPage().color);
  if (dark && !wasDark && S.color === '#1a1a1a') setColor('#ffffff');
  if (!dark && wasDark && S.color === '#ffffff') setColor('#1a1a1a');
  updatePaperButton();
  changed();
}

function updatePaperButton() {
  const p = curPage();
  if (!p) return;
  $('#paperLabel').textContent = tplName(p.paper);
  const key = p.paper + p.color;
  if (updatePaperButton.key !== key) {
    updatePaperButton.key = key;
    $('#paperSwatch').style.backgroundImage = `url(${thumb(p.paper, p.color, 22).toDataURL()})`;
  }
}

/* =========================================================
   أدوات القياس: المسطرة والمنقلة
   ========================================================= */

const RULER_L = 760, RULER_H = 84;
const PROT_R = 170;
const PROT_W = PROT_R * 2 + 24, PROT_H = PROT_R + 34;

function makeInstrument(el, st, pivot, onAngle) {
  const toVp = (lx, ly) => {
    const a = st.a * Math.PI / 180;
    return [st.x + lx * Math.cos(a) - ly * Math.sin(a), st.y + lx * Math.sin(a) + ly * Math.cos(a)];
  };
  const toLocal = (vx, vy) => {
    const a = st.a * Math.PI / 180, dx = vx - st.x, dy = vy - st.y;
    return [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)];
  };
  const apply = () => {
    el.style.transform = `translate(${st.x}px, ${st.y}px) rotate(${st.a}deg)`;
    if (onAngle) onAngle(st.a);
  };
  const rotateTo = (a) => {
    const [px, py] = toVp(...pivot);
    st.a = a;
    const [nx, ny] = toVp(...pivot);
    st.x += px - nx; st.y += py - ny;
    apply();
  };
  const vpXY = (e) => {
    const r = viewport.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ruler-close')) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const [sx, sy] = vpXY(e);
    if (e.target.closest('.ruler-rotate')) {
      const [cx, cy] = toVp(...pivot);
      const start = Math.atan2(sy - cy, sx - cx), a0 = st.a;
      el._drag = (ev) => {
        const [x, y] = vpXY(ev);
        let a = a0 + (Math.atan2(y - cy, x - cx) - start) * 180 / Math.PI;
        a = Math.round(a);
        const m = Math.round(a / 15) * 15;
        if (Math.abs(a - m) <= 2) a = m;
        rotateTo(a);
      };
    } else {
      const x0 = st.x, y0 = st.y;
      el._drag = (ev) => {
        const [x, y] = vpXY(ev);
        st.x = x0 + x - sx; st.y = y0 + y - sy;
        apply();
      };
    }
  });
  el.addEventListener('pointermove', (e) => el._drag && el._drag(e));
  const end = () => (el._drag = null);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const step = e.shiftKey ? 15 : 1;
    rotateTo(Math.round(st.a / step) * step + (e.deltaY > 0 ? step : -step));
  }, { passive: false });

  return { st, apply, toVp, toLocal, rotateTo };
}

const rulerSt = { x: 0, y: 0, a: 0, on: false };
const protSt = { x: 0, y: 0, a: 0, on: false };
const ruler = makeInstrument($('#ruler'), rulerSt, [RULER_L / 2, RULER_H / 2], (a) => {
  const n = ((a % 180) + 180) % 180;
  $('#rulerAngle').textContent = `${n}°`;
});
const prot = makeInstrument($('#protractor'), protSt, [PROT_R + 12, PROT_R + 14]);

function drawRuler() {
  const cv = $('#rulerCanvas');
  const dpr = window.devicePixelRatio || 1;
  cv.width = RULER_L * dpr; cv.height = RULER_H * dpr;
  cv.style.width = RULER_L + 'px'; cv.style.height = RULER_H + 'px';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const g = ctx.createLinearGradient(0, 0, 0, RULER_H);
  g.addColorStop(0, 'rgba(250,248,255,0.92)');
  g.addColorStop(1, 'rgba(236,230,255,0.88)');
  ctx.fillStyle = g;
  ctx.strokeStyle = '#a99bf0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, RULER_L - 1, RULER_H - 1, 8);
  ctx.fill(); ctx.stroke();
  const mm = UNITS_PER_CM * S.zoom / 10;
  const start = 14;
  ctx.strokeStyle = '#3a2c78';
  ctx.fillStyle = '#3a2c78';
  ctx.font = '11px Ubuntu, Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; start + i * mm <= RULER_L - 6; i++) {
    if (mm < 3 && i % 5 && i % 10) continue;
    const x = Math.round(start + i * mm) + 0.5;
    const len = i % 10 === 0 ? 16 : i % 5 === 0 ? 11 : 6;
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x, len);
    ctx.moveTo(x, RULER_H); ctx.lineTo(x, RULER_H - len);
    ctx.stroke();
    if (i % 10 === 0) ctx.fillText(String(i / 10), x, 18);
  }
  ctx.fillStyle = '#8c7af2';
  ctx.font = '10px Ubuntu, Arial';
  ctx.fillText('cm', RULER_L - 18, RULER_H - 30);
}

function drawProtractor() {
  const cv = $('#protractorCanvas');
  const dpr = window.devicePixelRatio || 1;
  cv.width = PROT_W * dpr; cv.height = PROT_H * dpr;
  cv.style.width = PROT_W + 'px'; cv.style.height = PROT_H + 'px';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const cx = PROT_R + 12, cy = PROT_R + 14, R = PROT_R;
  ctx.fillStyle = 'rgba(246,243,255,0.88)';
  ctx.strokeStyle = '#a99bf0';
  ctx.beginPath();
  ctx.moveTo(cx - R, cy + 18);
  ctx.lineTo(cx - R, cy);
  ctx.arc(cx, cy, R, Math.PI, 0);
  ctx.lineTo(cx + R, cy + 18);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#3a2c78';
  ctx.fillStyle = '#3a2c78';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let d = 0; d <= 180; d++) {
    const t = d * Math.PI / 180;
    const len = d % 10 === 0 ? 14 : d % 5 === 0 ? 9 : 5;
    const c = Math.cos(t), s = Math.sin(t);
    ctx.lineWidth = d % 10 === 0 ? 1.2 : 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + R * c, cy - R * s);
    ctx.lineTo(cx + (R - len) * c, cy - (R - len) * s);
    ctx.stroke();
    if (d % 10 === 0) {
      ctx.font = '10px Ubuntu, Arial';
      ctx.fillText(String(d), cx + (R - 24) * c, cy - (R - 24) * s);
      ctx.font = '9px Ubuntu, Arial';
      ctx.fillStyle = '#7a6fb0';
      ctx.fillText(String(180 - d), cx + (R - 40) * c, cy - (R - 40) * s);
      ctx.fillStyle = '#3a2c78';
    }
  }
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, R - 52, Math.PI, 0); ctx.strokeStyle = '#cfc6f5'; ctx.stroke();
  ctx.strokeStyle = '#dc2626';
  ctx.beginPath(); ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 8, cy); ctx.moveTo(cx, cy - 8); ctx.lineTo(cx, cy + 8); ctx.stroke();
}

function toggleRuler(on = !rulerSt.on) {
  rulerSt.on = on;
  $('#ruler').classList.toggle('hidden', !on);
  $('#rulerBtn').classList.toggle('active', on);
  if (on && !rulerSt.placed) {
    rulerSt.placed = true;
    rulerSt.x = viewport.clientWidth / 2 - RULER_L / 2;
    rulerSt.y = viewport.clientHeight / 2 - RULER_H / 2;
  }
  ruler.apply();
}

function toggleProtractor(on = !protSt.on) {
  protSt.on = on;
  $('#protractor').classList.toggle('hidden', !on);
  $('#protractorBtn').classList.toggle('active', on);
  if (on && !protSt.placed) {
    protSt.placed = true;
    protSt.x = viewport.clientWidth / 2 - PROT_W / 2;
    protSt.y = viewport.clientHeight / 3 - PROT_H / 2;
  }
  prot.apply();
}

// لو بدأ الرسم جنب حافة المسطرة، الخط بيلزق في الحافة ويطلع مستقيم
function rulerSnapStart(cx, cy) {
  const sq = window.setSquareSnapStart ? setSquareSnapStart(cx, cy) : null;
  if (sq) return sq;
  if (!rulerSt.on) return null;
  const r = viewport.getBoundingClientRect();
  const [lx, ly] = ruler.toLocal(cx - r.left, cy - r.top);
  if (lx < -30 || lx > RULER_L + 30) return null;
  if (ly >= -40 && ly <= 4) return { edge: 0 };
  if (ly >= RULER_H - 4 && ly <= RULER_H + 40) return { edge: RULER_H };
  return null;
}

function rulerSnap(cx, cy, snap, off) {
  if (snap.sq) return setSquareSnap(cx, cy, snap, off);
  const r = viewport.getBoundingClientRect();
  const [lx] = ruler.toLocal(cx - r.left, cy - r.top);
  const ly = snap.edge === 0 ? -off : RULER_H + off;
  const [vx, vy] = ruler.toVp(lx, ly);
  return [vx + r.left, vy + r.top];
}

/* =========================================================
   ربط الواجهة
   ========================================================= */

function setTool(t) {
  if (textEdit) commitText();
  if (t !== 'select' && S.sel) clearSelection();
  if (S.tool === 'laser' && t !== 'laser') { laser.pts = []; laser.hover = null; }
  if (t !== 'compass') compass.armed = false;
  S.tool = t;
  $$('.tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $$('.sec[data-for]').forEach((s) => s.classList.toggle('hidden', !s.dataset.for.split(' ').includes(t)));
  $('#sizeTitle').textContent = t === 'eraser' ? 'حجم الممحاة' : t === 'text' ? 'حجم الخط' : 'السُّمك';
  S.pages.forEach(clearLive);
  renderSelection();
  updateCursor();
  saveSettings();
}

function updateCursor() {
  const cur = {
    select: 'default', hand: 'grab', text: 'text', eraser: 'none', laser: 'none',
    zoomin: 'zoom-in', zoomout: 'zoom-out',
  }[S.tool] || 'crosshair';
  for (const [, d] of dom) d.live.style.cursor = spaceHeld ? 'grab' : cur;
}

function setColor(c, fromUser) {
  S.color = c;
  $$('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.color === c));
  $('#customColor').value = c;
  updateSizePreview();
  if (fromUser && S.tool === 'select' && S.sel) editSelection((o) => { if (o.type !== 'image') o.color = c; });
  saveSettings();
}

function setSize(v, fromUser) {
  S.size = clamp(+v, 1, 60);
  $('#sizeRange').value = S.size;
  $('#sizeVal').textContent = S.size;
  updateSizePreview();
  if (fromUser && S.tool === 'select' && S.sel) editSelection((o) => { if (o.type === 'stroke' || o.type === 'shape') o.size = S.size; });
  saveSettings();
}

function updateSizePreview() {
  const dot = $('#sizeDot');
  const px = Math.min(36, Math.max(2, S.size));
  dot.style.width = dot.style.height = px + 'px';
  dot.style.background = S.color;
  dot.style.boxShadow = S.color.toLowerCase() === '#ffffff' ? '0 0 0 1px #cbd5e1' : '';
}

function setTheme(t) {
  S.theme = t;
  document.documentElement.dataset.theme = t;
  saveSettings();
}

// إخفاء الأدوات والشريط اللي تحت عشان مساحة الكتابة تكبر (Tab)
function toggleTools() {
  const b = document.body;
  if (b.classList.contains('present')) b.classList.toggle('show-tools');
  else b.classList.toggle('focus');
  setTimeout(() => { refreshVisibility(); scheduleRerez(); drawRuler(); }, 50);
}

function togglePresent() {
  const on = !document.body.classList.contains('present');
  document.body.classList.toggle('present', on);
  document.body.classList.remove('show-tools');
  rebuildPages(!on);
  if (on) { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); }
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  setTimeout(fitZoom, 250);
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && document.body.classList.contains('present')) {
    document.body.classList.remove('present', 'show-tools');
    rebuildPages(true);
    setTimeout(fitZoom, 200);
  }
});

// الألوان
const colorsEl = $('#colors');
for (const c of COLORS) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.dataset.color = c;
  b.style.background = c;
  b.title = c;
  b.onclick = () => setColor(c, true);
  colorsEl.appendChild(b);
}
$('#customColor').addEventListener('change', (e) => setColor(e.target.value, true));
$('#customColor').addEventListener('input', (e) => { S.color = e.target.value; updateSizePreview(); });

$$('.tool[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$$('.shape').forEach((b) => (b.onclick = () => {
  S.shape = b.dataset.shape;
  $$('.shape').forEach((x) => x.classList.toggle('active', x === b));
  saveSettings();
}));
$('#fillChk').onchange = (e) => (S.fill = e.target.checked);
$('#dashChk').onchange = (e) => (S.dash = e.target.checked);
$('#sizeRange').oninput = (e) => setSize(e.target.value);
$('#sizeRange').onchange = (e) => setSize(e.target.value, true);
$$('.quick-sizes button').forEach((b) => (b.onclick = () => setSize(b.dataset.size, true)));
$('#rulerBtn').onclick = () => toggleRuler();
$('#protractorBtn').onclick = () => toggleProtractor();
$$('.ruler-close').forEach((b) => (b.onclick = () =>
  b.dataset.close === 'ruler' ? toggleRuler(false) : toggleProtractor(false)));
$$('#eraserSeg button').forEach((b) => (b.onclick = () => {
  S.eraserMode = b.dataset.emode;
  $$('#eraserSeg button').forEach((x) => x.classList.toggle('active', x === b));
  saveSettings();
}));
$('#pressureChk').onchange = (e) => { S.pressureOn = e.target.checked; saveSettings(); };
$('#pressureRange').oninput = (e) => { S.sens = +e.target.value; saveSettings(); };
$('#simChk').onchange = (e) => { S.sim = e.target.checked; saveSettings(); };
$('#penOnlyChk').onchange = (e) => { S.penOnly = e.target.checked; saveSettings(); };

$('#pageName').addEventListener('input', (e) => {
  curPage().name = e.target.value;
  dom.get(curPage().id).label.textContent = labelFor(curPage(), S.cur);
  changed();
});
$('#docName').addEventListener('input', (e) => {
  S.name = e.target.value.trim() || 'سبورة';
  updateTitle();
  changed();
});

$$('#modeSeg button').forEach((b) => (b.onclick = () => {
  S.mode = b.dataset.mode;
  $$('#modeSeg button').forEach((x) => x.classList.toggle('active', x === b));
  layout();
  if (S.mode === 'flip') fitZoom();
  else goToPage(S.cur, false);
  changed();
}));

$$('#orientSeg button').forEach((b) => (b.onclick = () => { applyPaper({ orient: b.dataset.orient }); buildTemplates(); }));
$$('#applySeg button').forEach((b) => (b.onclick = () => { applyAll = b.dataset.apply === 'all'; buildTemplates(); }));

$$('#formatSeg button').forEach((b) => (b.onclick = () => {
  exportFmt = b.dataset.fmt;
  $$('#formatSeg button').forEach((x) => x.classList.toggle('active', x === b));
  updateExportNote();
}));
$$('#rangeSeg button').forEach((b) => (b.onclick = () => {
  exportRange = b.dataset.range;
  $$('#rangeSeg button').forEach((x) => x.classList.toggle('active', x === b));
  updateExportNote();
  if (exportRange === 'custom') $('#customRange').focus();
}));
$('#customRange').addEventListener('input', updateExportNote);
$('#exportName').addEventListener('keydown', (e) => { if (e.key === 'Enter') doExport(); });

function addPageAfter(p) {
  S.pages.splice(S.cur + 1, 0, p);
  layout();
  goToPage(S.cur + 1);
  changed();
}

function movePage(dir) {
  const j = S.cur + dir;
  if (j < 0 || j >= S.pages.length) return;
  const [p] = S.pages.splice(S.cur, 1);
  S.pages.splice(j, 0, p);
  S.cur = j;
  layout();
  goToPage(j);
  changed();
}

const actions = {
  'new': newBoard,
  'open': openProject,
  'history': openHistory,
  'close-history': () => $('#historyModal').classList.add('hidden'),
  'backup': openBackup,
  'close-backup': () => $('#backupModal').classList.add('hidden'),
  'do-backup': doBackup,
  'do-restore': doRestore,
  'save-project': saveProject,
  'export': openExport,
  'close-export': () => $('#exportModal').classList.add('hidden'),
  'do-export': doExport,
  'templates': () => { buildTemplates(); $('#templatesModal').classList.remove('hidden'); },
  'close-templates': () => $('#templatesModal').classList.add('hidden'),
  'undo': undo,
  'redo': redo,
  'zoom-in': () => zoomCenter(1.2),
  'zoom-out': () => zoomCenter(1 / 1.2),
  'zoom-fit': fitZoom,
  'theme': () => setTheme(S.theme === 'dark' ? 'light' : 'dark'),
  'present': togglePresent,
  'toggle-tools': toggleTools,
  'insert-image': () => $('#imageInput').click(),
  'sel-del': () => selActions.del(),
  'sel-dup': () => selActions.dup(),
  'sel-front': () => selActions.front(),
  'sel-back': () => selActions.back(),
  'next-page': () => goToPage(S.cur + 1),
  'prev-page': () => goToPage(S.cur - 1),
  'add-page': () => addPageAfter(newPage()),
  'dup-page': () => {
    const src = curPage();
    addPageAfter(newPage({ name: src.name ? src.name + ' (نسخة)' : '', paper: src.paper, color: src.color, orient: src.orient, bg: src.bg, objects: src.objects.map(cloneObj) }));
    toast('تم تكرار الصفحة');
  },
  'move-up': () => movePage(-1),
  'move-down': () => movePage(1),
  'clear-page': async () => {
    const p = curPage();
    if (!p.objects.length) return;
    if (!(await confirmDialog('تمسح كل اللي مكتوب في الصفحة دي؟', 'امسح'))) return;
    if (S.sel) clearSelection();
    listChange(p, []);
    toast('تم مسح الصفحة — تقدر ترجعها بـ Ctrl+Z', 2500);
  },
  'del-page': async () => {
    if (S.pages.length === 1) { actions['clear-page'](); return; }
    const p = curPage();
    if (p.objects.length && !(await confirmDialog(`تحذف الصفحة ${S.cur + 1} نهائياً؟`, 'حذف'))) return;
    if (S.sel) clearSelection();
    S.pages.splice(S.cur, 1);
    S.undo = S.undo.filter((a) => a.pid !== p.id);
    S.redo = S.redo.filter((a) => a.pid !== p.id);
    S.cur = Math.min(S.cur, S.pages.length - 1);
    layout(true);
    changed();
  },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b && actions[b.dataset.action]) actions[b.dataset.action]();
});
for (const id of ['#exportModal', '#templatesModal', '#historyModal', '#backupModal']) {
  $(id).addEventListener('pointerdown', (e) => { if (e.target === $(id)) $(id).classList.add('hidden'); });
}

// اختصارات لوحة المفاتيح (بتشتغل حتى لو الكيبورد عربي)
document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  const code = e.code;
  if (e.ctrlKey || e.metaKey) {
    const map = {
      KeyZ: e.shiftKey ? redo : undo, KeyY: redo, KeyS: saveProject, KeyO: openProject, KeyE: openExport, KeyN: newBoard, KeyH: openHistory,
      KeyD: () => selActions.dup(),
      KeyA: () => { if (S.tool !== 'select') setTool('select'); setSelection(curPage(), curPage().objects.filter((o) => !(o.type === 'stroke' && o.tool === 'eraser'))); },
    };
    if (typing && ['KeyZ', 'KeyY', 'KeyA'].includes(code)) return;
    if (map[code]) { e.preventDefault(); map[code](); }
    else if (code === 'Equal' || code === 'NumpadAdd') { e.preventDefault(); zoomCenter(1.2); }
    else if (code === 'Minus' || code === 'NumpadSubtract') { e.preventDefault(); zoomCenter(1 / 1.2); }
    else if (code === 'Digit0' || code === 'Numpad0') { e.preventDefault(); fitZoom(); }
    return;
  }
  if (e.key === 'Escape' && typing && document.activeElement.id === 'histSearch') { $('#historyModal').classList.add('hidden'); return; }
  if (code === 'F11') { e.preventDefault(); togglePresent(); return; }
  if (typing) return;
  if (!$('#confirmModal').classList.contains('hidden')) return;
  for (const m of ['#historyModal', '#backupModal', '#exportModal', '#templatesModal']) {
    if (!$(m).classList.contains('hidden')) { if (e.key === 'Escape') $(m).classList.add('hidden'); return; }
  }
  if (/^Digit[1-4]$/.test(code) && !e.altKey && window.applyFav) { applyFav(+code.slice(5) - 1); return; }
  if (e.key === 'Escape') {
    if (compass.armed) { compass.armed = false; S.pages.forEach(clearLive); return; }
    if (window.closePresentTools && closePresentTools()) return;
    if (document.body.classList.contains('present')) togglePresent();
    else if (S.sel) clearSelection();
    return;
  }
  if (code === 'Tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); toggleTools(); return; }
  if (code === 'Space') { e.preventDefault(); if (!spaceHeld) { spaceHeld = true; updateCursor(); } return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { selActions.del(); return; }
  if (S.sel && e.key.startsWith('Arrow')) {
    e.preventDefault();
    const st = e.shiftKey ? 10 : 1;
    selActions.nudge({ ArrowLeft: -st, ArrowRight: st }[e.key] || 0, { ArrowUp: -st, ArrowDown: st }[e.key] || 0);
    return;
  }
  const tools = { KeyV: 'select', KeyP: 'pen', KeyB: 'brush', KeyH: 'highlighter', KeyE: 'eraser', KeyS: 'shape', KeyT: 'text', KeyL: 'laser', KeyZ: 'zoomin', KeyX: 'zoomout', KeyC: 'compass' };
  if (tools[code]) { setTool(tools[code]); return; }
  if (code === 'KeyI') { actions['insert-image'](); return; }
  if (code === 'KeyR') { toggleRuler(); return; }
  if (e.key === 'PageDown' || (S.mode === 'flip' && e.key === 'ArrowLeft')) { e.preventDefault(); goToPage(S.cur + 1); }
  if (e.key === 'PageUp' || (S.mode === 'flip' && e.key === 'ArrowRight')) { e.preventDefault(); goToPage(S.cur - 1); }
});
document.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceHeld = false; updateCursor(); } });
window.addEventListener('blur', () => { spaceHeld = false; });

/* =========================================================
   البداية
   ========================================================= */

function loadSettings() {
  let st = {};
  try { st = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { st = {}; }
  if (st.theme) setTheme(st.theme);
  if (st.shape) { S.shape = st.shape; $$('.shape').forEach((x) => x.classList.toggle('active', x.dataset.shape === st.shape)); }
  if (st.eraserMode) { S.eraserMode = st.eraserMode; $$('#eraserSeg button').forEach((x) => x.classList.toggle('active', x.dataset.emode === st.eraserMode)); }
  if (typeof st.pressureOn === 'boolean') S.pressureOn = st.pressureOn;
  if (typeof st.sens === 'number') S.sens = st.sens;
  if (typeof st.sim === 'boolean') S.sim = st.sim;
  if (typeof st.penOnly === 'boolean') S.penOnly = st.penOnly;
  $('#pressureChk').checked = S.pressureOn;
  $('#pressureRange').value = S.sens;
  $('#simChk').checked = S.sim;
  $('#penOnlyChk').checked = S.penOnly;
  if (typeof st.autoShape === 'boolean') S.autoShape = st.autoShape;
  if (st.barrel) S.barrel = st.barrel;
  if (Array.isArray(st.favs) && st.favs.length === 4) S.favs = st.favs;
  $('#autoShapeChk').checked = S.autoShape;
  $('#barrelSel').value = S.barrel;
  return st;
}

async function init() {
  const st = loadSettings();
  drawRuler();
  drawProtractor();
  setColor(st.color || S.color);
  setSize(st.size || S.size);
  const now = Date.now();
  const blank = () => ({ id: newId(), created: now, updated: now, name: defaultName(now), pages: [{ paper: 'plain', color: '#ffffff', orient: 'infinite', objects: [] }] });

  // نقل الحفظ التلقائي القديم (نسخة 1.1) للهيستوري
  try {
    const old = JSON.parse(localStorage.getItem(AUTOSAVE_KEY));
    if (old && Array.isArray(old.pages) && old.pages.some((p) => p.objects && p.objects.length)) {
      loadData({ ...old, id: newId(), created: now, updated: now, name: old.name && old.name !== 'سبورة جديدة' ? old.name : defaultName(now) });
      dirty = true;
      await saveCurrent();
      localStorage.setItem(LAST_KEY, S.boardId);
    }
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch { /* ignore */ }

  let data = null;
  try {
    const last = localStorage.getItem(LAST_KEY);
    const idx = await store.list();
    const pick = idx.find((m) => m.id === last) || idx.sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
    if (pick) data = JSON.parse(await store.load(pick.id));
  } catch { data = null; }
  try { loadData(data && data.pages && data.pages.length ? data : blank()); } catch { loadData(blank()); }
  localStorage.setItem(LAST_KEY, S.boardId);
  setTool(['pen', 'brush', 'highlighter', 'select', 'shape', 'text'].includes(st.tool) ? st.tool : 'pen');
  document.fonts.ready.then(() => renderAllInk());

  $('#histSearch').addEventListener('input', renderHistory);

  if (window.native) {
    // ملف اتفتح بدبل كليك
    const openExternal = async (f) => {
      if (!f) return;
      try { if (f.pdf) await importPdf(f.pdf, f.name); else await openFileText(f.text, f.name); } catch { toast('الملف غير صالح'); }
    };
    openExternal(await window.native.pendingOpen());
    window.native.onOpenRequest(async () => openExternal(await window.native.pendingOpen()));
    window.native.onFlushClose(async () => {
      try { await Promise.race([flushSave(), new Promise((r) => setTimeout(r, 3000))]); } finally { window.native.closeNow(); }
    });
  } else {
    window.addEventListener('beforeunload', () => { if (dirty) saveCurrent(); });
  }
  window.addEventListener('pagehide', () => { if (dirty) saveCurrent(); });
}

window.addEventListener('load', init);
// للاختبار
window.__wb = { S, loadData, renderExport, serialize, insertImages, setSelection, zoomAt, store, flushSave, openBoard, newBoard, restoreBackupData, renameBoard };
