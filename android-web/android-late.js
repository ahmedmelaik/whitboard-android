// BAM Board — تظبيطات الأندرويد اللي محتاجة app.js و features.js يكونوا اتحمّلوا
// (بيتحمّل بعد features2.js، فكل الدوال والمتغيرات بتاعتهم موجودة هنا)
(function () {
  'use strict';
  if (!window.native || window.native.platform !== 'android') return;
  const call = (m, o) => window.Capacitor.nativePromise('BamNative', m, o || {});
  const LL_KEY = 'bam-android-lowlatency';

  /* ---------- الكانفاس السريع (desynchronized) ----------
     ده اللي بيقلل تأخير القلم. على بعض الأجهزة ممكن يعمل شاشة سودا أو رعشة (زي مشكلة 1.7.4 في الويندوز)،
     فبنسيبه شغال افتراضي ونخلّي فيه اختيار في الإعدادات يقفله. */
  let fastAllowed = localStorage.getItem(LL_KEY) !== '0';
  if (!fastAllowed) lowLatency = false; // متغير let في app.js
  const _rebuild = window.rebuildPages;
  window.rebuildPages = function (fast) { return _rebuild.call(this, !!fast && fastAllowed); };

  const block = document.createElement('div');
  block.className = 'set-block android-only';
  block.innerHTML = '<label class="check big"><input type="checkbox" id="lowLatChk"> <span><b>كتابة سريعة (أقل تأخير للقلم)</b>'
    + '<small>لو الشاشة بتسودّ أو بترعش وانت بتكتب، اقفلها.</small></span></label>';
  const about = document.getElementById('aboutLine');
  if (about) about.parentNode.insertBefore(block, about);
  const chk = document.getElementById('lowLatChk');
  if (chk) {
    chk.checked = fastAllowed;
    chk.addEventListener('change', () => {
      fastAllowed = chk.checked;
      localStorage.setItem(LL_KEY, fastAllowed ? '1' : '0');
      _rebuild(fastAllowed && !document.body.classList.contains('present'));
    });
  }

  // اسم النسخة في الإعدادات: نسخة الأندرويد + نسخة الواجهة
  const _openSettings = window.openSettings;
  if (_openSettings) {
    window.openSettings = function () {
      _openSettings.apply(this, arguments);
      window.native.version().then((v) => { if (about) about.textContent = `BAM Board ${v} (أندرويد)`; });
    };
    actions.settings = window.openSettings; // actions كان ماسك الدالة القديمة
  }

  /* ---------- المزامنة: نص مناسب للتابلت ---------- */
  const _refreshSync = window.refreshSyncUI;
  if (_refreshSync) {
    window.refreshSyncUI = async function () {
      await _refreshSync.apply(this, arguments);
      const note = document.getElementById('syncNote');
      if (!note) return;
      note.textContent = sync.dir
        ? `السبورات بتتحفظ كمان في: ${sync.dir}` + (sync.last ? ` · آخر مزامنة ${fmtDate(sync.last)}` : '')
        : 'اختار فولدر على التابلت (أو فولدر بيتزامن مع Google Drive / OneDrive)، وBAM Board هيحط فيه السبورات بنفس شكل برنامج الويندوز عشان الاتنين يتزامنوا.';
    };
  }

  /* ---------- دورة حياة الأندرويد ----------
     الأندرويد ممكن يقفل البرنامج وهو في الخلفية من غير ما يقول، فبنحفظ أول ما يستخبى. */
  document.addEventListener('bam-pause', () => {
    try { if (window.__wb && window.__wb.flushSave) window.__wb.flushSave(); } catch (e) { console.error(e); }
  });
  document.addEventListener('bam-resume', () => {
    try { if (typeof runSync === 'function') runSync(false); } catch (e) { console.error(e); }
    // حساب BAM Board (cloud.js): زامن أول ما البرنامج يرجع للشاشة
    try { if (typeof scheduleCloudSync === 'function') scheduleCloudSync(800); } catch (e) { console.error(e); }
  });

  /* ---------- زرار الرجوع ----------
     لو فيه نافذة مفتوحة يقفلها (زي Esc)، لو في وضع العرض يخرج منه، غير كده يرجع للشاشة الرئيسية. */
  document.addEventListener('bam-back', () => {
    const openModal = [...document.querySelectorAll('.modal')].some((m) => !m.classList.contains('hidden'));
    const presenting = document.body.classList.contains('present');
    if (openModal || presenting || (typeof replay !== 'undefined' && replay.p)) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      if (presenting && document.body.classList.contains('present') && !openModal) togglePresent();
      return;
    }
    if (window.__wb && window.__wb.flushSave) window.__wb.flushSave().finally(() => call('exit'));
    else call('exit');
  });
})();

/* ---------- سكرين شوت ----------
   زرار في "إضافات للشرح" بياخد صورة للي ظاهر في السبورة (نفس رسم التسجيل: الصفحات والمسطرة والستارة...)
   ويحفظها في الجاليري: Pictures/BAM Board. */
(function () {
  'use strict';
  if (!window.native || window.native.platform !== 'android') return;
  const call = (m, o) => window.Capacitor.nativePromise('BamNative', m, o || {});
  const grid = document.querySelector('#toolbar .tools.extra');
  if (!grid) return;
  // من نسخة الويندوز 1.7.6 الزرار موجود في index.html؛ بنعمله بس لو مش موجود، وبنستخدم طريقة الأندرويد في الحالتين
  if (!grid.querySelector('[data-action="screenshot"]')) {
    const btn = document.createElement('button');
    btn.className = 'tool';
    btn.dataset.action = 'screenshot';
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/></svg><span>سكرين شوت</span>';
    grid.insertBefore(btn, grid.firstChild);
  }
  const btn = grid.querySelector('[data-action="screenshot"]');
  btn.title = 'صورة للسبورة اللي ظاهرة، بتتحفظ في الجاليري';

  function flash() {
    const f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:.55;z-index:9999;pointer-events:none;transition:opacity .35s';
    document.body.appendChild(f);
    requestAnimationFrame(() => requestAnimationFrame(() => { f.style.opacity = '0'; }));
    setTimeout(() => f.remove(), 450);
  }

  async function screenshot() {
    const vr = viewport.getBoundingClientRect();
    const k = Math.min(window.devicePixelRatio || 1, 2);
    const cv = document.createElement('canvas');
    cv.width = Math.round(vr.width * k);
    cv.height = Math.round(vr.height * k);
    drawRecFrame(cv);
    flash();
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const name = `BAM Board ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}.png`;
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    try {
      const r = await call('saveImage', { name, data: btoa(s) });
      if (r && r.ok) { toast('اتحفظت في الجاليري ✓ (Pictures/BAM Board)', 2600); return; }
      // أندرويد 9 وأقدم: نسأل فين تتحفظ
      const r2 = await window.native.saveFile(name, [], bytes);
      if (r2 && r2.ok) toast('اتحفظت ✓', 2000);
    } catch (e) { console.error(e); toast('مقدرتش أحفظ الصورة'); }
  }
  actions.screenshot = screenshot;
  // Ctrl+Shift+S من كيبورد خارجي بينادي takeScreenshot بتاعة الويندوز → نوجّهها لنفس طريقة الأندرويد
  // على window (capture) عشان يسبق مستمع الويندوز اللي على document
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyS') { e.preventDefault(); e.stopImmediatePropagation(); screenshot(); }
  }, true);
})();
