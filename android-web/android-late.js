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
