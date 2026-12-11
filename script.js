/* =====================================================================
   বিদায়ী ব্যাচ কার্ড জেনারেটর
   ---------------------------------------------------------------------
   - মূল কার্ড (assets/card-template.png) অপরিবর্তিত ব্যাকগ্রাউন্ড হিসেবে আঁকা হয়।
   - শুধু ৫টি জিনিস উপরে বসে: নাম, ঠিকানা, অধ্যয়নকাল, মোবাইল, ছবি।
   - Preview, বড় Preview, ছবি-এডিটর ও 3000×3000 ডাউনলোড — সবই একই
     render() / drawPhoto() ফাংশন ও একই ছবি-ট্রান্সফর্ম ব্যবহার করে।
   ===================================================================== */
(function () {
  'use strict';

  /* ---------- ধ্রুবক ---------- */
  var LOGICAL = 1088;                 // আঁকার বর্গাকার কাল্পনিক মাপ (1:1)
  var SRC_W = 1072, SRC_H = 1088;     // মূল কার্ড ছবির আসল মাপ
  var SX = LOGICAL / SRC_W;           // মূল ছবির প্রস্থ বর্গে আনার অনুপাত (≈1.015)
  var EXPORT_SIZE = 3000;             // ডাউনলোডের মাপ: 3000 × 3000
  var TEMPLATE_URL = 'assets/card-template.png';

  var FONT_STACK = '"CardBn","Hind Siliguri","CardBnBackup","Noto Sans Bengali",sans-serif';
  var TEMPLATE_URLS = ['assets/card-template.png?v=2', 'card-template.png?v=2'];

  /* ছবির ফ্রেম (মূল ছবির পিক্সেল-স্থানাঙ্কে): ডান-উপর ও বাম-নিচ কোণ গোল */
  var FRAME = { x0: 18.5, x1: 523, y0: 302.5, y1: 806.5, r: 195 };
  var FX = FRAME.x0 * SX, FY = FRAME.y0;
  var FW = (FRAME.x1 - FRAME.x0) * SX, FH = FRAME.y1 - FRAME.y0;
  var FCX = FX + FW / 2, FCY = FY + FH / 2;

  /* লেখার অবস্থান (মূল ছবির পিক্সেল)। target = নমুনা কার্ডের লেখার উচ্চতা, তা থেকে ফন্টের মাপ নেওয়া হয় */
  var TXT = {
    name:   { x: 547, base: 528.5, right: 1068, weight: 600, color: '#034d5f', calib: 'ক', target: 39, sample: 'মোঃ আব্দুল আহাদ' },
    addr:   { x: 687, base: [583.5, 631.5], right: 1068, weight: 600, color: '#0b596f', calib: 'ক', target: 23 },
    period: { cx: 907.5, base: 689.5, maxW: 208, weight: 600, color: '#0b596f', sample: '২০২৫ - ২০২৬', target: 25 },
    mobile: { x: 670, base: 763.5, right: 1062, weight: 600, color: '#0b596f', sample: '০১৭৬২-০৬২৩১০', target: 26.5 }
  };

  /* ---------- অবস্থা (state) ---------- */
  var tpl = null;
  var tplReady = false;
  var tplFailed = false;
  var photo = null;                     // HTMLImageElement
  var photoUrl = null;
  var zoom = 1, offX = 0, offY = 0;     // ছবির জুম ও সরানো (কাল্পনিক পিক্সেলে)
  var fontsReady = false;
  var generatedBlobUrl = null;
  var generatedStale = false;
  var rafPending = false;

  /* ---------- DOM ---------- */
  function $(id) { return document.getElementById(id); }
  var inName = $('inName'), inAddress = $('inAddress'), inPeriod = $('inPeriod'), inMobile = $('inMobile');
  var inPhoto = $('inPhoto'), btnPick = $('btnPick'), photoName = $('photoName');
  var editor = $('editor'), preview = $('preview'), previewBig = $('previewBig');
  var zoomSlider = $('zoomSlider'), zoomBar = $('zoomBar');
  var btnZoomIn = $('btnZoomIn'), btnZoomOut = $('btnZoomOut'), btnReset = $('btnReset');
  var btnPreview = $('btnPreview'), btnGenerate = $('btnGenerate'), btnGenerate2 = $('btnGenerate2');
  var btnDownload = $('btnDownload'), btnDownload2 = $('btnDownload2'), btnEdit = $('btnEdit');
  var msg = $('msg'), modal = $('modal');
  var resultSection = $('resultSection'), resultImg = $('resultImg'), resultInfo = $('resultInfo');
  var addrCount = $('addrCount');

  /* ---------- ছোট সহায়ক ফাংশন ---------- */
  var BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  /* ইংরেজি সংখ্যা → বাংলা সংখ্যা (2025-2026 → ২০২৫-২০২৬) */
  function toBn(s) { return String(s).replace(/[0-9]/g, function (d) { return BN_DIGITS[+d]; }); }
  function clean(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function setMsg(text, kind) {
    msg.textContent = text || '';
    msg.className = 'msg' + (kind ? ' ' + kind : '');
  }

  /* ---------- টেমপ্লেট লোড ---------- */
  /* একটির পর একটি পথ চেষ্টা করে: ছবির ফাইল → (ব্যর্থ হলে) template-data.js-এর ভেতরের কপি */
  function loadTemplate() {
    var sources = TEMPLATE_URLS.slice();
    if (window.__TEMPLATE_DATA) sources.push(window.__TEMPLATE_DATA);
    var i = 0;
    function tryNext() {
      if (i >= sources.length) {
        tplFailed = true;
        updateReady();
        schedule();
        return;
      }
      var img = new Image();
      img.onload = function () {
        if (img.naturalWidth < 500) { tryNext(); return; }
        tpl = img; tplReady = true; updateReady(); schedule();
      };
      img.onerror = function () { tryNext(); };
      img.src = sources[i++];
    }
    tryNext();
  }

  /* ---------- প্রস্তুত অবস্থা: টেমপ্লেট + ফন্ট দুটোই লোড না হওয়া পর্যন্ত কার্ড আঁকা/তৈরি হবে না ---------- */
  var statusEl = document.getElementById('status');
  var fontWarn = false;
  function isReady() { return tplReady && fontsReady; }
  function updateReady() {
    var ok = isReady();
    btnPreview.disabled = !ok;
    btnGenerate.disabled = !ok;
    btnGenerate2.disabled = !ok;
    var t = '';
    if (tplFailed) {
      t = '<span class="bad">❌ কার্ডের টেমপ্লেট ছবি লোড হয়নি। GitHub-এ assets/card-template.png ফাইলটি আছে কি না দেখুন (ফাইলের নাম ঠিক এভাবেই হতে হবে)।</span>';
    } else if (!tplReady) {
      t = 'কার্ডের টেমপ্লেট লোড হচ্ছে…';
    } else if (!fontsReady) {
      t = 'বাংলা ফন্ট লোড হচ্ছে…';
    } else {
      t = '✅ টেমপ্লেট লোড হয়েছে' + (fontWarn ? ' · <span class="bad">⚠ মূল ফন্ট লোড হয়নি, ব্যাকআপ ফন্ট ব্যবহার হচ্ছে</span>' : ' · ✅ ফন্ট প্রস্তুত');
    }
    statusEl.innerHTML = t;
  }

  /* ---------- ফন্ট লোড ---------- */
  function hasFace(family) {
    var found = false;
    try {
      document.fonts.forEach(function (f) {
        if (f.family.replace(/["']/g, '') === family && f.status === 'loaded') found = true;
      });
    } catch (e) {}
    return found;
  }
  function loadFonts() {
    var sampleBn = 'অআকখগ০১২৩৪৫৬৭৮৯মোঃ';
    var jobs = [];
    if (document.fonts && document.fonts.load) {
      ['500', '600', '700'].forEach(function (w) {
        jobs.push(document.fonts.load(w + ' 40px "Hind Siliguri"', sampleBn).catch(function () {}));
        jobs.push(document.fonts.load(w + ' 40px "CardBn"', sampleBn).catch(function () {}));
      });
    }
    var timeout = new Promise(function (res) { setTimeout(res, 5000); });
    jobs.push(document.fonts.load('600 40px "CardBnBackup"', sampleBn).catch(function () {}));
    return Promise.race([Promise.all(jobs), timeout]).then(function () {
      var mainOk = false;
      try {
        mainOk = document.fonts.check('600 40px "CardBn"', 'অআক') && hasFace('CardBn') ||
                 document.fonts.check('600 40px "Hind Siliguri"', 'অআক') && hasFace('Hind Siliguri');
      } catch (e) {}
      fontWarn = !mainOk;
      fontsReady = true; calibCache = {}; updateReady(); schedule();
    });
  }

  /* =====================================================================
     আঁকার মূল অংশ
     ===================================================================== */

  /* ছবির ফ্রেমের আকার (path বানায়; inset = ভেতরের দিকে কত পিক্সেল ছোট) */
  function framePath(ctx, inset) {
    var x0 = FRAME.x0 + inset, x1 = FRAME.x1 - inset, y0 = FRAME.y0 + inset, y1 = FRAME.y1 - inset;
    var r = FRAME.r - inset;
    ctx.save();
    ctx.scale(SX, 1);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 - r, y0);
    ctx.arc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);   // ডান-উপরের গোল কোণ
    ctx.lineTo(x1, y1);
    ctx.lineTo(x0 + r, y1);
    ctx.arc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false); // বাম-নিচের গোল কোণ
    ctx.lineTo(x0, y0);
    ctx.closePath();
    ctx.restore();
  }

  /* ছবি "cover" করার মূল স্কেল */
  function coverScale() {
    return photo ? Math.max(FW / photo.naturalWidth, FH / photo.naturalHeight) : 1;
  }

  /* জুম/সরানো যেন ছবির ধার ফ্রেমের ভেতরে না আসে */
  function clampOffsets() {
    if (!photo) { offX = 0; offY = 0; return; }
    var s = coverScale() * zoom;
    var maxX = Math.max(0, (photo.naturalWidth * s - FW) / 2);
    var maxY = Math.max(0, (photo.naturalHeight * s - FH) / 2);
    offX = clamp(offX, -maxX, maxX);
    offY = clamp(offY, -maxY, maxY);
  }

  /* ফ্রেমের ভেতরে ছবি আঁকা — Preview, Editor ও Export সবখানে এটাই চলে */
  function drawPhoto(ctx, opts) {
    opts = opts || {};
    ctx.save();
    framePath(ctx, 0.8);
    ctx.clip();
    if (photo) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(FX - 2, FY - 2, FW + 4, FH + 4);
      var s = coverScale() * zoom;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(FCX + offX, FCY + offY);
      ctx.scale(s, s);
      ctx.drawImage(photo, -photo.naturalWidth / 2, -photo.naturalHeight / 2);
    } else if (opts.placeholder) {
      ctx.fillStyle = '#f3f9fd';
      ctx.fillRect(FX - 2, FY - 2, FW + 4, FH + 4);
      ctx.fillStyle = '#8db6c9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '500 34px ' + FONT_STACK;
      ctx.fillText('এখানে আপনার ছবি বসবে', FCX, FCY);
    }
    ctx.restore();
  }

  /* ফন্টের মাপ: নমুনা কার্ডের লেখার উচ্চতার সমান হবে */
  var calibCache = {};
  function calibSize(ctx, key, cfg) {
    var ck = key + '|' + fontsReady;
    if (calibCache[ck]) return calibCache[ck];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = cfg.weight + ' 200px ' + FONT_STACK;
    var text = cfg.calib || cfg.sample;
    var m = ctx.measureText(text);
    var asc = m.actualBoundingBoxAscent || 120;
    ctx.restore();
    var size = cfg.target * 200 / asc;
    size = clamp(size, 18, 90);
    calibCache[ck] = size;
    return size;
  }

  function setFont(ctx, cfg, size) { ctx.font = cfg.weight + ' ' + size + 'px ' + FONT_STACK; }

  /* এক লাইনের লেখা: জায়গায় না ধরলে ছোট করে */
  function fitOneLine(ctx, text, cfg, baseSize, maxW) {
    var size = baseSize;
    setFont(ctx, cfg, size);
    while (size > baseSize * 0.45 && ctx.measureText(text).width > maxW) {
      size -= 0.5;
      setFont(ctx, cfg, size);
    }
    return size;
  }

  /* ঠিকানা: সর্বোচ্চ ২ লাইনে ভাঙে */
  function wrapAddress(ctx, text, cfg, baseSize, w1, w2) {
    var words = text.split(' ');
    var size = baseSize;
    var minSize = baseSize * 0.5;
    while (size >= minSize) {
      setFont(ctx, cfg, size);
      var lines = [];
      var cur = '';
      var ok = true;
      for (var i = 0; i < words.length; i++) {
        var test = cur ? cur + ' ' + words[i] : words[i];
        var limit = lines.length === 0 ? w1 : w2;
        if (ctx.measureText(test).width <= limit) {
          cur = test;
        } else if (cur) {
          lines.push(cur);
          cur = words[i];
          if (lines.length >= 2) { ok = false; break; }
          if (ctx.measureText(cur).width > w2) { ok = false; break; }
        } else {
          ok = false; break;      // একটি শব্দই লাইনে ধরছে না
        }
      }
      if (ok) {
        lines.push(cur);
        if (lines.length <= 2) return { lines: lines, size: size };
      }
      size -= 0.5;
    }
    /* শেষ উপায়: ছোট মাপে কেটে "…" দেওয়া */
    setFont(ctx, cfg, minSize);
    var all = text, l1 = '', l2 = '';
    var parts = all.split(' ');
    var idx = 0;
    while (idx < parts.length && ctx.measureText((l1 ? l1 + ' ' : '') + parts[idx]).width <= w1) {
      l1 += (l1 ? ' ' : '') + parts[idx]; idx++;
    }
    l2 = parts.slice(idx).join(' ');
    while (l2.length > 1 && ctx.measureText(l2 + '…').width > w2) l2 = l2.slice(0, -1);
    if (idx < parts.length) l2 = l2 + (l2 === parts.slice(idx).join(' ') ? '' : '…');
    return { lines: l2 ? [l1, l2] : [l1], size: minSize };
  }

  /* পাঁচ তথ্যের লেখা আঁকা */
  function drawTexts(ctx, data) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.direction = 'ltr';

    /* নাম */
    if (data.name) {
      var c = TXT.name;
      var base = calibSize(ctx, 'name', c);
      var maxW = (c.right - c.x) * SX;
      var s = fitOneLine(ctx, data.name, c, base, maxW);
      ctx.fillStyle = c.color;
      ctx.fillText(data.name, c.x * SX, c.base);
    }

    /* ঠিকানা */
    if (data.address) {
      var a = TXT.addr;
      var baseA = calibSize(ctx, 'addr', a);
      var w = (a.right - a.x) * SX;
      var res = wrapAddress(ctx, data.address, a, baseA, w, w);
      setFont(ctx, a, res.size);
      ctx.fillStyle = a.color;
      for (var i = 0; i < res.lines.length; i++) {
        ctx.fillText(res.lines[i], a.x * SX, a.base[i]);
      }
    }

    /* অধ্যয়নকাল (বক্সের ডান ঘরে মাঝ বরাবর) */
    if (data.period) {
      var p = TXT.period;
      var baseP = calibSize(ctx, 'period', p);
      fitOneLine(ctx, data.period, p, baseP, p.maxW * SX);
      ctx.textAlign = 'center';
      ctx.fillStyle = p.color;
      ctx.fillText(data.period, p.cx * SX, p.base);
      ctx.textAlign = 'left';
    }

    /* মোবাইল */
    if (data.mobile) {
      var m = TXT.mobile;
      var baseM = calibSize(ctx, 'mobile', m);
      fitOneLine(ctx, data.mobile, m, baseM, (m.right - m.x) * SX);
      ctx.fillStyle = m.color;
      ctx.fillText(data.mobile, m.x * SX, m.base);
    }
    ctx.restore();
  }

  function getData() {
    return {
      name: clean(inName.value),
      address: clean(inAddress.value),
      period: toBn(clean(inPeriod.value)),
      mobile: toBn(clean(inMobile.value))
    };
  }

  /* সম্পূর্ণ কার্ড: Preview ও Export দুটোর জন্য একই ফাংশন */
  function render(canvas, size, opts) {
    opts = opts || {};
    if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
    var ctx = canvas.getContext('2d');
    var k = size / LOGICAL;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (!tplReady || !fontsReady) {
      /* টেমপ্লেট বা ফন্ট প্রস্তুত না থাকলে কার্ড আঁকা হয় না — নকল নীল ব্যাকগ্রাউন্ডও দেখানো হয় না */
      ctx.fillStyle = '#f2f6f9';
      ctx.fillRect(0, 0, LOGICAL, LOGICAL);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 38px ' + FONT_STACK;
      if (tplFailed) {
        ctx.fillStyle = '#b3261e';
        ctx.fillText('কার্ডের টেমপ্লেট ছবি লোড হয়নি', LOGICAL / 2, LOGICAL / 2 - 24);
        ctx.font = '500 28px ' + FONT_STACK;
        ctx.fillText('assets/card-template.png ফাইলটি দেখুন', LOGICAL / 2, LOGICAL / 2 + 28);
      } else {
        ctx.fillStyle = '#5a7681';
        ctx.fillText('কার্ড লোড হচ্ছে…', LOGICAL / 2, LOGICAL / 2);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    ctx.drawImage(tpl, 0, 0, LOGICAL, LOGICAL);   // মূল ডিজাইন — অপরিবর্তিত
    drawPhoto(ctx, { placeholder: !opts.exporting });
    drawTexts(ctx, getData());
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /* ---------- ছবি এডিটর ক্যানভাস ---------- */
  var PAD = 10;
  var EX = FX - PAD, EY = FY - PAD, EW = FW + PAD * 2, EH = FH + PAD * 2;
  var EDITOR_W = 720;
  var editorK = EDITOR_W / EW;
  editor.width = EDITOR_W;
  editor.height = Math.round(EH * editorK);

  function renderEditor() {
    var ctx = editor.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, editor.width, editor.height);
    ctx.fillStyle = '#e9f4fb';
    ctx.fillRect(0, 0, editor.width, editor.height);
    ctx.setTransform(editorK, 0, 0, editorK, -EX * editorK, -EY * editorK);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawPhoto(ctx, { placeholder: false });
    if (!photo) {
      framePath(ctx, 0.8);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#7fa9bd';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '500 30px ' + FONT_STACK;
      ctx.fillText('প্রথমে ছবি আপলোড করুন', FCX, FCY);
    }
    /* ফ্রেমের বর্ডার দেখানো */
    framePath(ctx, 0);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#2aa6b8';
    ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /* ---------- সব নতুন করে আঁকা (এক ফ্রেমে একবার) ---------- */
  function schedule() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      render(preview, 1000);
      if (!modal.hidden) render(previewBig, 1200);
      renderEditor();
    });
  }

  function markStale() {
    if (generatedBlobUrl && !generatedStale) {
      generatedStale = true;
      btnDownload.disabled = true;
      btnDownload2.disabled = true;
      setMsg('তথ্য বা ছবি বদলেছে — নতুন কার্ডের জন্য আবার “কার্ড তৈরি করুন” চাপুন।', 'info');
    }
  }

  /* =====================================================================
     ফর্ম ও ছবি আপলোড
     ===================================================================== */
  [inName, inAddress, inPeriod, inMobile].forEach(function (el) {
    el.addEventListener('input', function () {
      addrCount.textContent = inAddress.value.length;
      if (!msg.classList.contains('info')) setMsg('');
      markStale();
      schedule();
    });
  });

  btnPick.addEventListener('click', function () { inPhoto.click(); });

  inPhoto.addEventListener('change', function () {
    var f = inPhoto.files && inPhoto.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name)) {
      setMsg('দয়া করে একটি ছবির ফাইল (JPG/PNG) বাছাই করুন।');
      return;
    }
    var url = URL.createObjectURL(f);
    var img = new Image();
    img.onload = function () {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      photoUrl = url;
      photo = img;
      zoom = 1; offX = 0; offY = 0;
      zoomSlider.value = 1;
      zoomBar.classList.remove('off');
      photoName.textContent = f.name;
      setMsg('');
      markStale();
      schedule();
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      setMsg('এই ছবিটি খোলা যায়নি। JPG বা PNG ছবি ব্যবহার করুন।');
    };
    img.src = url;
    inPhoto.value = '';   // একই ছবি আবার বাছাই করা যাবে
  });

  /* ---------- জুম কন্ট্রোল ---------- */
  var ZMIN = 1, ZMAX = 5;
  function setZoom(z, ax, ay) {
    if (!photo) return;
    z = clamp(z, ZMIN, ZMAX);
    ax = (ax === undefined) ? FCX : ax;
    ay = (ay === undefined) ? FCY : ay;
    var ratio = z / zoom;
    /* যে বিন্দুর উপর জুম, সেটি স্থির থাকবে */
    offX = (ax - FCX) - ((ax - FCX) - offX) * ratio;
    offY = (ay - FCY) - ((ay - FCY) - offY) * ratio;
    zoom = z;
    zoomSlider.value = zoom;
    clampOffsets();
    markStale();
    schedule();
  }

  btnZoomIn.addEventListener('click', function () { setZoom(zoom + 0.15); });
  btnZoomOut.addEventListener('click', function () { setZoom(zoom - 0.15); });
  zoomSlider.addEventListener('input', function () { setZoom(parseFloat(zoomSlider.value)); });
  btnReset.addEventListener('click', function () {
    zoom = 1; offX = 0; offY = 0;
    zoomSlider.value = 1;
    markStale();
    schedule();
  });
  zoomBar.classList.add('off');

  /* ---------- টেনে সরানো ও চিমটি-জুম (মাউস + টাচ) ---------- */
  var pointers = {};
  var pinchStart = null;

  function clientToLogical(ev) {
    var r = editor.getBoundingClientRect();
    return {
      x: EX + (ev.clientX - r.left) * (EW / r.width),
      y: EY + (ev.clientY - r.top) * (EH / r.height)
    };
  }
  function pointerCount() { return Object.keys(pointers).length; }

  editor.addEventListener('pointerdown', function (ev) {
    if (!photo) { inPhoto.click(); return; }
    editor.setPointerCapture(ev.pointerId);
    pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    editor.classList.add('dragging');
    if (pointerCount() === 2) {
      var ids = Object.keys(pointers);
      var a = pointers[ids[0]], b = pointers[ids[1]];
      pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom };
    }
    ev.preventDefault();
  });

  editor.addEventListener('pointermove', function (ev) {
    if (!pointers[ev.pointerId] || !photo) return;
    var prev = pointers[ev.pointerId];
    var dx = ev.clientX - prev.x, dy = ev.clientY - prev.y;
    pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    var rect = editor.getBoundingClientRect();
    var f = EW / rect.width;

    if (pointerCount() >= 2 && pinchStart) {
      var ids = Object.keys(pointers);
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStart.d > 0) {
        var mid = clientToLogical({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        setZoom(pinchStart.z * d / pinchStart.d, mid.x, mid.y);
      }
    } else {
      offX += dx * f;
      offY += dy * f;
      clampOffsets();
      markStale();
      schedule();
    }
    ev.preventDefault();
  });

  function endPointer(ev) {
    delete pointers[ev.pointerId];
    if (pointerCount() < 2) pinchStart = null;
    if (pointerCount() === 0) editor.classList.remove('dragging');
  }
  editor.addEventListener('pointerup', endPointer);
  editor.addEventListener('pointercancel', endPointer);
  editor.addEventListener('lostpointercapture', endPointer);

  editor.addEventListener('wheel', function (ev) {
    if (!photo) return;
    ev.preventDefault();
    var p = clientToLogical(ev);
    setZoom(zoom * (ev.deltaY < 0 ? 1.08 : 1 / 1.08), p.x, p.y);
  }, { passive: false });

  /* কীবোর্ড: এডিটরে ফোকাস থাকলে তীর-চিহ্ন দিয়েও সরানো যায় */
  editor.tabIndex = 0;
  editor.addEventListener('keydown', function (ev) {
    if (!photo) return;
    var step = 12, used = true;
    if (ev.key === 'ArrowLeft') offX -= step;
    else if (ev.key === 'ArrowRight') offX += step;
    else if (ev.key === 'ArrowUp') offY -= step;
    else if (ev.key === 'ArrowDown') offY += step;
    else if (ev.key === '+' || ev.key === '=') { setZoom(zoom + 0.1); return; }
    else if (ev.key === '-') { setZoom(zoom - 0.1); return; }
    else used = false;
    if (used) { ev.preventDefault(); clampOffsets(); markStale(); schedule(); }
  });

  /* =====================================================================
     Preview / Generate / Download
     ===================================================================== */
  function validate() {
    if (!isReady()) return { ok: false, text: tplFailed ? 'কার্ডের টেমপ্লেট লোড হয়নি, তাই কার্ড তৈরি করা যাবে না।' : 'কার্ড এখনও লোড হচ্ছে, একটু অপেক্ষা করুন।', el: btnPick };
    var d = getData();
    if (!d.name) return { ok: false, text: 'শিক্ষার্থীর নাম লিখুন।', el: inName };
    if (!d.address) return { ok: false, text: 'ঠিকানা লিখুন।', el: inAddress };
    if (!d.period) return { ok: false, text: 'অধ্যয়নকাল লিখুন।', el: inPeriod };
    if (!d.mobile) return { ok: false, text: 'মোবাইল নম্বর লিখুন।', el: inMobile };
    if (!photo) return { ok: false, text: 'আপনার ছবি আপলোড করুন।', el: btnPick };
    return { ok: true };
  }

  function showModal() {
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    render(previewBig, 1200);
  }
  function hideModal() {
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  btnPreview.addEventListener('click', function () {
    var v = validate();
    if (!v.ok) { setMsg(v.text); v.el.focus(); return; }
    setMsg('');
    showModal();
  });
  btnEdit.addEventListener('click', hideModal);
  modal.addEventListener('click', function (e) { if (e.target === modal) hideModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) hideModal(); });

  function revokeGenerated() {
    if (generatedBlobUrl) { URL.revokeObjectURL(generatedBlobUrl); generatedBlobUrl = null; }
  }

  function generate() {
    var v = validate();
    if (!v.ok) { hideModal(); setMsg(v.text); v.el.focus(); return; }
    hideModal();
    setMsg('কার্ড তৈরি হচ্ছে… একটু অপেক্ষা করুন।', 'info');
    btnGenerate.disabled = true; btnGenerate2.disabled = true;

    /* UI আপডেট দেখানোর জন্য একটু পরে ভারী কাজ শুরু */
    setTimeout(function () {
      var big = document.createElement('canvas');
      var size = EXPORT_SIZE;
      try {
        big.width = size; big.height = size;
        render(big, size, { exporting: true });
        big.toBlob(function (blob) {
          updateReady();
          if (!blob) {
            setMsg('কার্ড তৈরি করা যায়নি। ফোনের মেমোরি কম থাকতে পারে — অন্য ট্যাব বন্ধ করে আবার চেষ্টা করুন।');
            return;
          }
          revokeGenerated();
          generatedBlobUrl = URL.createObjectURL(blob);
          generatedStale = false;
          resultImg.src = generatedBlobUrl;
          resultInfo.textContent = 'মাপ: ' + big.width + ' × ' + big.height + ' পিক্সেল · PNG · ' +
                                   (blob.size / (1024 * 1024)).toFixed(1) + ' MB';
          resultSection.hidden = false;
          btnDownload.disabled = false;
          btnDownload2.disabled = false;
          setMsg('✅ কার্ড তৈরি হয়েছে! এখন “PNG ডাউনলোড করুন” চাপুন।', 'ok');
          setTimeout(function () { resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
        }, 'image/png');
      } catch (err) {
        updateReady();
        if (err && err.name === 'SecurityError') {
          setMsg('ফাইলটি কম্পিউটার থেকে সরাসরি (file://) খোলা হয়েছে। GitHub Pages-এর লিংক দিয়ে খুলুন, তাহলে ডাউনলোড কাজ করবে।');
        } else {
          setMsg('কার্ড তৈরিতে সমস্যা হয়েছে। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।');
        }
      }
    }, 60);
  }

  btnGenerate.addEventListener('click', generate);
  btnGenerate2.addEventListener('click', generate);

  function download() {
    if (!generatedBlobUrl || generatedStale) return;
    var a = document.createElement('a');
    a.href = generatedBlobUrl;
    a.download = 'farewell-card-3000x3000.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
  btnDownload.addEventListener('click', download);
  btnDownload2.addEventListener('click', download);

  /* ---------- শুরু ---------- */
  addrCount.textContent = '0';
  updateReady();
  render(preview, 1000);
  renderEditor();
  loadTemplate();
  loadFonts();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { fontsReady = true; calibCache = {}; schedule(); });
  }
  window.addEventListener('resize', schedule);

  /* পরীক্ষার জন্য (Developer Tools) */
  window.__card = { render: render, getData: getData, SIZE: EXPORT_SIZE };
})();
