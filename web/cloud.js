/* =========================================================
   حساب BAM Board: دخول بالإيميل ومزامنة السبورات بين كل الأجهزة
   (ويندوز وأندرويد وأي جهاز تاني بنفس الحساب)

   الخدمة: Supabase (Auth + جدول boards + Storage bucket اسمه boards).
   كل الكود هنا fetch عادي، فبيشتغل في Electron وفي WebView الأندرويد من غير مكتبات.
   الجدول فيه سطر لكل سبورة (id, rev, deleted, meta) والملف نفسه في Storage: <user_id>/<id>.board
   rev = آخر وقت اتعدّلت فيه السبورة (mtime || updated). الأحدث يكسب.
   ========================================================= */

const cloud = {
  cfg: window.BAM_CLOUD || {},
  busy: false,
  timer: 0,
  KEY: 'bam-cloud',
};

cloud.configured = () => !!(cloud.cfg.url && cloud.cfg.key);
cloud.state = () => { try { return JSON.parse(localStorage.getItem(cloud.KEY)) || {}; } catch { return {}; } };
cloud.setState = (patch) => {
  const st = { ...cloud.state(), ...patch };
  localStorage.setItem(cloud.KEY, JSON.stringify(st));
  return st;
};
cloud.user = () => (cloud.state().session || {}).user || null;
const cloudRev = (m) => (m && (m.mtime || m.updated)) || 0;
const cloudBase = () => cloud.cfg.url.replace(/\/+$/, '');

// رسايل الأخطاء بالمصري
function cloudErr(body, status) {
  const raw = String((body && (body.msg || body.error_description || body.message || body.error)) || status || '');
  const map = [
    [/invalid login credentials/i, 'الإيميل أو الباسورد غلط'],
    [/email not confirmed/i, 'لازم تأكد الإيميل الأول: افتح الرسالة اللي جاتلك ودوس على الرابط'],
    [/already registered|already exists/i, 'الإيميل ده عليه حساب بالفعل، ادخل بيه'],
    [/password should be at least|weak password/i, 'الباسورد ضعيف، خليه 6 حروف أو أكتر'],
    [/invalid.*email|unable to validate email/i, 'الإيميل مش مظبوط'],
    [/rate limit|too many/i, 'محاولات كتير، استنى شوية وجرّب تاني'],
    [/failed to fetch|network/i, 'مفيش نت أو السيرفر مش بيرد'],
  ];
  for (const [re, ar] of map) if (re.test(raw)) return ar;
  return raw || 'حصلت مشكلة';
}

async function cloudFetch(path, { method = 'GET', body, headers = {}, auth = true, raw = false } = {}) {
  const h = { apikey: cloud.cfg.key, ...headers };
  if (auth) {
    const tok = await cloudToken();
    if (!tok) throw new Error('signed-out');
    h.Authorization = 'Bearer ' + tok;
  } else if (/^eyJ/.test(cloud.cfg.key)) h.Authorization = 'Bearer ' + cloud.cfg.key; // المفتاح القديم (anon JWT) بس؛ sb_publishable_ بيتبعت في apikey لوحده
  if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(cloudBase() + path, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  } catch (err) { throw new Error(cloudErr({ message: 'failed to fetch' })); }
  if (raw) return res;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const e = new Error(cloudErr(data, res.status));
    e.status = res.status;
    throw e;
  }
  return data;
}

function cloudKeepSession(data) {
  if (!data || !data.access_token) return null;
  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at ? data.expires_at * 1000 : Date.now() + (data.expires_in || 3600) * 1000,
    user: { id: data.user.id, email: data.user.email },
  };
  cloud.setState({ session });
  return session;
}

// بيجيب توكن صالح، ولو قرب يخلص بيجدده
let cloudRefreshing = null;
async function cloudToken() {
  const s = cloud.state().session;
  if (!s) return null;
  if (s.expires_at - Date.now() > 90 * 1000) return s.access_token;
  if (!cloudRefreshing) {
    cloudRefreshing = (async () => {
      try {
        const data = await cloudFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: s.refresh_token } });
        return cloudKeepSession(data);
      } catch (err) {
        // التوكن اتلغى (مثلاً الباسورد اتغيّر): نطلع من الحساب. لو مفيش نت بس، نسيبه
        if (err.status === 400 || err.status === 401 || err.status === 403) { cloud.setState({ session: null }); refreshCloudUI(); }
        return null;
      } finally { cloudRefreshing = null; }
    })();
  }
  const ns = await cloudRefreshing;
  return ns ? ns.access_token : null;
}

/* ---------- الدخول والخروج ---------- */

async function cloudSignIn(email, password) {
  const data = await cloudFetch('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password } });
  cloudKeepSession(data);
  // حساب جديد على الجهاز: نبدأ من غير معلومات قديمة عن الحذف
  cloud.setState({ dels: [], last: null });
}

async function cloudSignUp(email, password) {
  const data = await cloudFetch('/auth/v1/signup', { method: 'POST', auth: false, body: { email, password } });
  if (data && data.access_token) { cloudKeepSession(data); cloud.setState({ dels: [], last: null }); return 'in'; }
  // Supabase بيرجّع user من غير identities لو الإيميل متسجّل قبل كده
  const u = (data && (data.user || data)) || {};
  if (Array.isArray(u.identities) && !u.identities.length) throw new Error('الإيميل ده عليه حساب بالفعل، ادخل بيه');
  return 'confirm';
}

async function cloudSignOut() {
  try { await cloudFetch('/auth/v1/logout', { method: 'POST' }); } catch { /* حتى لو مفيش نت */ }
  cloud.setState({ session: null, dels: [], last: null });
}

async function cloudReset(email) {
  await cloudFetch('/auth/v1/recover', { method: 'POST', auth: false, body: { email } });
}

// حذف الحساب نهائياً (مطلوب لجوجل بلاي): الملفات من Storage، وبعدين الحساب نفسه والجدول (cascade)
async function cloudDeleteAccount() {
  const uid = cloud.user().id;
  for (let round = 0; round < 50; round++) {
    const files = await cloudFetch('/storage/v1/object/list/boards', { method: 'POST', body: { prefix: uid, limit: 1000, offset: 0 } });
    if (!files || !files.length) break;
    await cloudFetch('/storage/v1/object/boards', { method: 'DELETE', body: { prefixes: files.map((f) => uid + '/' + f.name) } });
    if (files.length < 1000) break;
  }
  await cloudFetch('/rest/v1/rpc/delete_my_account', { method: 'POST', body: {} });
  cloud.setState({ session: null, dels: [], last: null });
}

/* ---------- المزامنة ---------- */

const cloudPath = (id) => `${cloud.user().id}/${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}.board`;

async function cloudPush(m, text) {
  const uid = cloud.user().id;
  await cloudFetch('/storage/v1/object/boards/' + cloudPath(m.id), { method: 'POST', body: text, headers: { 'x-upsert': 'true', 'Content-Type': 'application/json' } });
  const meta = { ...m };
  delete meta._keep;
  await cloudFetch('/rest/v1/boards?on_conflict=user_id,id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: [{ user_id: uid, id: m.id, rev: cloudRev(m), deleted: false, meta }],
  });
}

async function cloudPushDelete(id, at) {
  const uid = cloud.user().id;
  await cloudFetch('/rest/v1/boards?on_conflict=user_id,id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: [{ user_id: uid, id, rev: at, deleted: true, meta: null }],
  });
  try { await cloudFetch('/storage/v1/object/boards/' + cloudPath(id), { method: 'DELETE' }); } catch { /* الملف مش موجود */ }
}

async function cloudSyncNow() {
  const res = { ok: true, pulled: [], pushed: 0, deleted: [], at: Date.now() };
  // 1) الحذف اللي اتعمل على الجهاز ده
  const dels = cloud.state().dels || [];
  for (const d of dels.slice()) {
    await cloudPushDelete(d.id, d.at);
    cloud.setState({ dels: (cloud.state().dels || []).filter((x) => x.id !== d.id) });
  }
  // 2) نقارن اللي هنا باللي على الحساب
  const rows = await cloudFetch('/rest/v1/boards?select=id,rev,deleted,meta');
  const remote = new Map(rows.map((r) => [r.id, r]));
  let idx = await store.list();
  const local = new Map(idx.map((m) => [m.id, m]));
  for (const r of rows) {
    const mine = local.get(r.id);
    if (r.deleted) {
      // اتحذفت من جهاز تاني (إلا لو اتعدّلت هنا بعد الحذف)
      if (mine && cloudRev(mine) <= r.rev) {
        await store.remove(r.id);
        local.delete(r.id);
        res.deleted.push(r.id);
      }
      continue;
    }
    if (mine && cloudRev(mine) >= r.rev) continue;
    const resp = await cloudFetch('/storage/v1/object/authenticated/boards/' + cloudPath(r.id), { raw: true });
    if (!resp.ok) continue;
    const text = await resp.text();
    try { JSON.parse(text); } catch { continue; } // ملف ناقص
    const meta = { ...(r.meta || {}), id: r.id, mtime: r.rev, _keep: true };
    await store.save(meta, text);
    local.set(r.id, meta);
    res.pulled.push(r.id);
  }
  // 3) نرفع اللي هنا أحدث
  for (const m of local.values()) {
    const r = remote.get(m.id);
    if (r && r.rev >= cloudRev(m)) continue;
    if (res.pulled.includes(m.id)) continue;
    const text = await store.load(m.id);
    if (!text) continue;
    await cloudPush(m, text);
    res.pushed++;
  }
  cloud.setState({ last: res.at });
  return res;
}

async function runCloudSync(manual) {
  if (!cloud.configured() || !cloud.user()) return;
  if (cloud.busy) return;
  // ما نقطعش الكتابة بالقلم
  if (typeof drawing !== 'undefined' && drawing && !manual) { scheduleCloudSync(3000); return; }
  cloud.busy = true;
  setCloudChip('busy');
  try {
    await flushSave();
    const r = await cloudSyncNow();
    await afterCloudSync(r, manual);
  } catch (err) {
    console.error('cloud sync', err);
    if (manual) toast('المزامنة فشلت: ' + err.message, 3500);
    cloud.lastError = err.message;
  } finally {
    cloud.busy = false;
    refreshCloudUI();
  }
}

function scheduleCloudSync(ms = 4000) {
  if (!cloud.configured() || !cloud.user()) return;
  clearTimeout(cloud.timer);
  cloud.timer = setTimeout(() => runCloudSync(false), ms);
}

async function afterCloudSync(r, manual) {
  cloud.lastError = null;
  if (r.pulled.includes(S.boardId) && !dirty) {
    const text = await store.load(S.boardId);
    if (text) {
      const cur = S.cur;
      loadData(JSON.parse(text));
      if (cur < S.pages.length) goToPage(cur, false);
      toast('السبورة اتحدّثت من جهاز تاني', 2200);
    }
  }
  if (r.deleted.includes(S.boardId)) {
    const rest = (await store.list()).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    dirty = false;
    S.boardId = null;
    if (rest.length) await openBoard(rest[0].id); else { S.pages = []; await newBoard(); }
    toast('السبورة دي اتحذفت من جهاز تاني', 2600);
  }
  if ((r.pulled.length || r.deleted.length) && !$('#historyModal').classList.contains('hidden')) renderHistory();
  if (manual) toast(`اتزامنت ✓ (${r.pulled.length} جت، ${r.pushed} اترفعت)`, 2600);
}

// بتتنادى من app.js
window.cloudAfterSave = () => scheduleCloudSync(4000);
window.cloudOnDelete = (id) => {
  if (!cloud.configured() || !cloud.user()) return;
  const dels = (cloud.state().dels || []).filter((d) => d.id !== id);
  dels.push({ id, at: Date.now() });
  cloud.setState({ dels });
  scheduleCloudSync(500);
};

/* ---------- الواجهة ---------- */

function setCloudChip(st) {
  const btn = $('#accountBtn');
  if (btn) { btn.classList.toggle('on', !!cloud.user()); btn.classList.toggle('busy', st === 'busy'); }
}

function refreshCloudUI() {
  setCloudChip();
  const box = $('#accountModal');
  if (!box) return;
  const u = cloud.user();
  const configured = cloud.configured();
  $('#acctOff').classList.toggle('hidden', configured);
  $('#acctOut').classList.toggle('hidden', !configured || !!u);
  $('#acctIn').classList.toggle('hidden', !configured || !u);
  if (u) {
    $('#acctEmail').textContent = u.email;
    const st = cloud.state();
    $('#acctNote').textContent = cloud.busy ? 'بيزامن دلوقتي...'
      : cloud.lastError ? 'آخر مزامنة فشلت: ' + cloud.lastError
      : st.last ? 'آخر مزامنة ' + fmtDate(st.last) : 'لسه ما اتزامنتش';
  }
}

function openAccount() {
  refreshCloudUI();
  $('#acctMsg').textContent = '';
  $('#accountModal').classList.remove('hidden');
  if (cloud.configured() && !cloud.user()) setTimeout(() => $('#acctEmailIn').focus(), 50);
}

function acctInputs() {
  const email = $('#acctEmailIn').value.trim();
  const pass = $('#acctPassIn').value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { acctMsg('اكتب الإيميل صح'); return null; }
  return { email, pass };
}
function acctMsg(t, ok) { const el = $('#acctMsg'); el.textContent = t; el.classList.toggle('ok', !!ok); }

async function acctDo(fn) {
  const btns = $$('#acctOut .btn');
  btns.forEach((b) => (b.disabled = true));
  try { await fn(); } catch (err) { acctMsg(err.message || String(err)); } finally { btns.forEach((b) => (b.disabled = false)); }
}

Object.assign(actions, {
  'account': openAccount,
  'close-account': () => $('#accountModal').classList.add('hidden'),
  'acct-signin': () => acctDo(async () => {
    const v = acctInputs(); if (!v) return;
    if (!v.pass) { acctMsg('اكتب الباسورد'); return; }
    acctMsg('بيدخل...', true);
    await cloudSignIn(v.email, v.pass);
    $('#acctPassIn').value = '';
    acctMsg('');
    refreshCloudUI();
    toast('دخلت ✓ بيزامن السبورات...', 2400);
    runCloudSync(true);
  }),
  'acct-signup': () => acctDo(async () => {
    const v = acctInputs(); if (!v) return;
    if (v.pass.length < 6) { acctMsg('الباسورد لازم يكون 6 حروف أو أكتر'); return; }
    acctMsg('بيعمل الحساب...', true);
    const r = await cloudSignUp(v.email, v.pass);
    if (r === 'in') {
      $('#acctPassIn').value = '';
      acctMsg('');
      refreshCloudUI();
      toast('الحساب اتعمل ✓', 2400);
      runCloudSync(true);
    } else acctMsg('بعتنالك رسالة على الإيميل. دوس على الرابط اللي فيها، وبعدين ارجع هنا ودوس "دخول".', true);
  }),
  'acct-reset': () => acctDo(async () => {
    const email = $('#acctEmailIn').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { acctMsg('اكتب الإيميل الأول، وبعدين دوس "نسيت الباسورد"'); return; }
    await cloudReset(email);
    acctMsg('لو الإيميل ده عليه حساب، هتجيلك رسالة فيها رابط لتغيير الباسورد.', true);
  }),
  'acct-sync': () => runCloudSync(true),
  'acct-delete': async () => {
    if (!(await confirmDialog('تحذف الحساب نهائياً؟ كل السبورات اللي على الحساب هتتمسح من السيرفر ومش هتقدر ترجّعها. السبورات اللي على الجهاز ده هتفضل موجودة عليه.', 'حذف الحساب'))) return;
    try {
      await flushSave();
      await cloudDeleteAccount();
      refreshCloudUI();
      toast('الحساب اتحذف نهائياً', 3000);
    } catch (err) { toast('حذف الحساب فشل: ' + err.message, 4000); }
  },
  'acct-signout': async () => {
    if (!(await confirmDialog('تخرج من الحساب؟ السبورات هتفضل على الجهاز ده، بس مش هتتزامن لحد ما تدخل تاني.', 'خروج'))) return;
    await cloudSignOut();
    refreshCloudUI();
    toast('خرجت من الحساب');
  },
});

$('#accountModal').addEventListener('pointerdown', (e) => { if (e.target === $('#accountModal')) $('#accountModal').classList.add('hidden'); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#accountModal').classList.contains('hidden')) { $('#accountModal').classList.add('hidden'); e.stopImmediatePropagation(); }
}, true);
$('#acctPassIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') actions['acct-signin'](); });

window.addEventListener('load', () => {
  refreshCloudUI();
  if (cloud.configured() && cloud.user()) setTimeout(() => runCloudSync(false), 1500);
  setInterval(() => runCloudSync(false), 60 * 1000);
  window.addEventListener('focus', () => scheduleCloudSync(800));
  window.addEventListener('online', () => scheduleCloudSync(800));
});

window.__wb && Object.assign(window.__wb, { cloud, cloudSyncNow, runCloudSync, cloudDeleteAccount });
