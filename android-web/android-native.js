// BAM Board — طبقة الأندرويد
// بتعمل window.native بنفس شكل preload.js بتاع الويندوز، فـ app.js و features.js يشتغلوا من غير تعديل.
// كل الشغل الحقيقي في BamNativePlugin.java (تخزين، حفظ وفتح ملفات، مزامنة).
(function () {
  'use strict';
  const C = window.Capacitor;
  if (!C || typeof C.nativePromise !== 'function' || !window.androidBridge) return;

  const call = (method, opts) => C.nativePromise('BamNative', method, opts || {});
  document.documentElement.classList.add('android');

  // ---- تحويل البايتات لـ base64 والعكس (الجسر بين JS و Java بيقبل نص بس) ----
  function toB64(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(b64) {
    const s = atob(b64);
    const u8 = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    return u8;
  }

  const MIME = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    board: 'application/octet-stream', bambackup: 'application/octet-stream', json: 'application/json',
    mp4: 'video/mp4', webm: 'video/webm',
  };
  const ext = (name) => (String(name).match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  const mimeOf = (name) => MIME[ext(name)] || 'application/octet-stream';
  // فلاتر الويندوز (extensions) → أنواع أندرويد. ملفات .board مالهاش نوع معروف، فبنسمح بأي ملف ونتأكد بعدين
  function mimesFor(filters) {
    const exts = (filters || []).flatMap((f) => f.extensions || []);
    if (exts.length && exts.every((e) => e === 'pdf')) return ['application/pdf'];
    return ['*/*'];
  }

  // ---- أول تشغيل على التابلت: الرسم بالقلم بس (الإيد للتحريك والزووم) ----
  try {
    if (!localStorage.getItem('wb-settings-v1')) localStorage.setItem('wb-settings-v1', JSON.stringify({ penOnly: true }));
  } catch { /* ignore */ }

  // ملف اتفتح من برا والبرنامج شغال (من الملفات أو واتساب أو درايف)
  const openListeners = [];
  document.addEventListener('bam-open', () => openListeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }));

  function fileResult(r) {
    if (!r || !r.ok || (r.pdf == null && typeof r.text !== 'string')) return null;
    if (r.pdf) return { pdf: fromB64(r.pdf), name: r.name };
    return { text: r.text, name: r.name, backup: /\.bambackup$/i.test(r.fileName || '') };
  }

  window.native = {
    platform: 'android',
    saveFile: (defaultName, _filters, data) =>
      call('saveFile', { name: defaultName, mime: mimeOf(defaultName), data: toB64(data) }),
    saveFiles: (files) =>
      call('saveFiles', { files: files.map((f) => ({ name: f.name, mime: mimeOf(f.name), data: toB64(f.data) })) }),
    openFile: async (opts = {}) => {
      const r = fileResult(await call('openFile', { mimes: opts.binary ? ['application/pdf'] : mimesFor(opts.filters) }));
      return r ? { ok: true, ...r } : { ok: false };
    },
    setTitle: () => {},
    pendingOpen: async () => fileResult(await call('pendingOpen')),
    onOpenRequest: (fn) => openListeners.push(fn),
    // الأندرويد مالوش "قفل النافذة"؛ الحفظ بيحصل في bam-pause (شوف android-late.js)
    onFlushClose: () => {},
    closeNow: () => call('exit'),
    displays: async () => 1,
    openUrl: (url) => { if (/^https?:\/\//i.test(url)) call('openUrl', { url }); },
    version: async () => (await call('version')).version,
    // الدخول بجوجل: Custom Tab + رابط رجوع للبرنامج (cloud.js بيستخدمهم). لازم الرابط ده يكون في Supabase ← Redirect URLs
    oauth: (url) => call('oauth', { url }),
    oauthRedirect: 'com.ahmedmelaik.bamboard://auth-callback',
    sync: {
      get: () => call('syncGet'),
      set: (dir) => call('syncSet', { dir: dir == null ? null : String(dir) }),
      now: () => call('syncNow'),
    },
    store: {
      list: async () => (await call('storeList')).list || [],
      load: async (id) => {
        const r = await call('storeLoad', { id });
        return r && typeof r.text === 'string' ? r.text : null;
      },
      save: async (meta, text) => { await call('storeSave', { meta, text }); return true; },
      meta: async (meta) => { await call('storeMeta', { meta }); return true; },
      remove: async (id) => { await call('storeRemove', { id }); return true; },
    },
  };
})();
