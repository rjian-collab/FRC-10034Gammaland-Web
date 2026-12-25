/* products.js：產品展示頁（products.html）
   - 產品切換列、規格章節、3D 模型掛勾。不依賴 site.js，元素 id 一律 pd- 開頭。
   - 資料來源：data.js 的 window.GammalandDefaultData.robotSpecs（admin 後台若有覆蓋資料則優先用它）。 */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement;
  function $(s, c) { return (c || doc).querySelector(s); }
  function el(tag, cls, txt) { var n = doc.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 資料來源：content.js 合併後的資料（後台的規格表與 CAD／程式碼連結；API 失敗時退回 data.js） */
  function loadData() {
    var data = window.GammalandDefaultData || {};
    try { if (window.GLContent && window.GLContent.data && window.GLContent.data.robotSpecs) data = window.GLContent.data; } catch (e) {}
    try { if (window.GammalandData && window.GammalandData.robotSpecs) data = window.GammalandData; } catch (e) {}
    return data.robotSpecs || {};
  }

  /* ---- 產品清單：main 產品用 robotSpecs 本身的欄位，其他產品用自己的欄位 ---- */
  function buildProducts(robot) {
    return (robot.products && robot.products.length ? robot.products : [{ id: 'main', main: true }]).map(function (p) {
      if (!p.main) return p;
      var m = {}; for (var k in p) m[k] = p[k];
      m.name = p.name || robot.name; m.year = p.year || robot.year;
      m.description = robot.description; m.details = robot.details; m.model = robot.model;
      m.cadLink = robot.cadLink; m.codeLink = robot.codeLink; return m;
    });
  }
  var products = buildProducts(loadData());
  var current = 0, io = null, viewer = null;

  /* ---- 工具：把「Kraken X60 (傳動) + Falcon 500」拆成大字＋小字 ---- */
  function splitValue(v) {
    v = String(v || '');
    var m = v.match(/^([^（(]+?)\s*[（(]/);
    if (m) return { big: m[1].trim(), sub: v.slice(m[1].length).replace(/\s*[（(]([^)）]*)[)）]/g, ' $1').replace(/\s+/g, ' ').trim() };
    var p = v.split(/\s\+\s/);
    return { big: p[0], sub: p.slice(1).join(' + ') };
  }
  function isHttp(u) { return /^https?:\/\//i.test(u || ''); }

  /* ---- 切換列 ---- */
  function renderSwitch() {
    var box = $('#pd-switch');
    if (!box) return;
    if (products.length < 2) { box.hidden = true; return; }
    box.textContent = '';
    products.forEach(function (p, i) {
      var b = el('button', 'chip', (p.year ? p.year + '　' : '') + (p.name || '產品'));
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', i === current ? 'true' : 'false');
      b.setAttribute('aria-pressed', i === current ? 'true' : 'false');
      b.tabIndex = i === current ? 0 : -1;
      b.addEventListener('click', function () { select(i); });
      b.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
        e.preventDefault(); select((i + d + products.length) % products.length);
        var t = box.children[current]; if (t) t.focus();
      });
      box.appendChild(b);
    });
  }

  /* ---- 3D 模型掛勾：只有 model 有值才載入 <model-viewer> ---- */
  function clearViewer() { if (viewer && viewer.parentNode) viewer.parentNode.removeChild(viewer); viewer = null; $('#pd-ph').hidden = false; $('#pd-stage').classList.remove('pd-model-on'); }
  function mountModel(p) {
    clearViewer();
    var note = $('#pd-model-note'); if (note) note.textContent = '【待提供】3D 模型';
    if (!p.model || typeof p.model !== 'string' || !/^[\w./-]+\.(glb|gltf)$/i.test(p.model)) return;
    var token = ++mountModel.t;
    var fail = function () { if (token === mountModel.t) clearViewer(); };
    import('https://cdn.jsdelivr.net/npm/@google/model-viewer/dist/model-viewer.min.js').then(function () {
      if (token !== mountModel.t) return;
      var mv = doc.createElement('model-viewer');
      mv.setAttribute('src', p.model);
      mv.setAttribute('alt', (p.name || '產品') + ' 3D 模型，可拖曳旋轉');
      mv.setAttribute('camera-controls', ''); mv.setAttribute('touch-action', 'pan-y');
      if (!reduce) mv.setAttribute('auto-rotate', '');
      mv.setAttribute('shadow-intensity', '1'); mv.setAttribute('interaction-prompt', 'none');
      mv.setAttribute('loading', 'eager'); // AR 不啟用：不加 ar 屬性
      mv.addEventListener('error', fail);
      mv.addEventListener('load', function () { if (token !== mountModel.t) return; $('#pd-ph').hidden = true; $('#pd-stage').classList.add('pd-model-on'); });
      $('#pd-stage').insertBefore(mv, $('#pd-ph').nextSibling); viewer = mv;
    }).catch(fail);
  }
  mountModel.t = 0;

  /* ---- 規格章節 ---- */
  function renderSpecs(p) {
    var list = $('#pd-list'), dots = $('#pd-dots'), tb = $('#pd-table-body');
    list.textContent = ''; dots.textContent = ''; tb.textContent = '';
    if (io) { io.disconnect(); io = null; }
    var rows = p.details || [];
    var sec = $('#pd-specs'); if (sec) sec.hidden = !rows.length; // 沒有規格資料就整個區塊隱藏，不顯示空表
    if (!rows.length) return;
    var items = [];
    rows.forEach(function (r, i) {
      var sp = splitValue(r.value);
      var li = el('li', 'pd-ch'), card = el('div', 'glass card');
      card.appendChild(el('p', 'k', r.label));
      card.appendChild(el('p', 'v' + (sp.big.length > 16 ? ' long' : ''), sp.big));
      if (sp.sub) card.appendChild(el('p', 'n', sp.sub));
      li.appendChild(card); list.appendChild(li);
      dots.appendChild(el('i'));
      var tr = el('tr'), th = el('th', null, r.label); th.scope = 'row'; tr.appendChild(th); tr.appendChild(el('td', null, r.value)); tb.appendChild(tr);
      items.push({ li: li, sp: sp, label: r.label });
    });
    var idx = -1;
    function activate(i) {
      if (i === idx) return; var first = idx < 0; idx = i;
      items.forEach(function (it, k) { it.li.classList.toggle('on', k === i); });
      Array.prototype.forEach.call(dots.children, function (d, k) { d.classList.toggle('on', k === i); });
      var box = $('.pd-sticky-in'), big = $('#pd-big'), sub = $('#pd-sub');
      function fill() {
        $('#pd-idx').textContent = ('0' + (i + 1)).slice(-2) + ' / ' + ('0' + items.length).slice(-2);
        big.textContent = items[i].sp.big; big.className = 'pd-big' + (items[i].sp.big.length > 16 ? ' long' : '');
        sub.textContent = items[i].sp.sub || items[i].label;
      }
      if (reduce || root.classList.contains('lite') || first) { fill(); return; }
      box.classList.add('swap'); setTimeout(function () { fill(); box.classList.remove('swap'); }, 160);
    }
    activate(0);
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) activate(items.map(function (x) { return x.li; }).indexOf(e.target)); });
      }, { rootMargin: '-45% 0px -45% 0px', threshold: 0 });
      items.forEach(function (it) { io.observe(it.li); });
    }
  }

  function setLink(id, url) { var a = $(id); if (!a) return; if (isHttp(url)) { a.href = url; a.hidden = false; } else { a.hidden = true; } }
  function showLinks(p) { var c = $('#pd-links-card'); if (c) c.hidden = !(isHttp(p.cadLink) || isHttp(p.codeLink)); }

  function select(i) {
    current = i; var p = products[i];
    renderSwitch();
    $('#pd-title').textContent = p.name || '產品';
    $('#pd-eyebrow').textContent = (p.year ? p.year + ' 賽季產品' : '產品');
    var tg = $('#pd-tagline'); tg.textContent = p.tagline || ''; tg.hidden = !p.tagline;
    var d = $('#pd-desc'); d.textContent = p.description || ''; if (!p.description) { d.textContent = ''; d.appendChild(el('span', 'todo', '【待隊伍提供】產品簡介')); }
    document.title = (p.name ? p.name + '｜' : '') + '產品｜FRC 10034 Gammaland';
    renderSpecs(p); mountModel(p);
    setLink('#pd-cad', p.cadLink); setLink('#pd-code', p.codeLink); showLinks(p);
  }

  /* ---- 舞台視差（滑鼠；減少動態與低階裝置不啟用） ---- */
  var stage = $('#pd-stage');
  if (stage && !reduce && window.matchMedia && matchMedia('(hover: hover)').matches) {
    stage.addEventListener('pointermove', function (e) {
      if (root.classList.contains('lite')) return;
      var r = stage.getBoundingClientRect();
      stage.style.setProperty('--tx', ((e.clientX - r.left) / r.width - .5).toFixed(3));
      stage.style.setProperty('--ty', ((e.clientY - r.top) / r.height - .5).toFixed(3));
    });
    stage.addEventListener('pointerleave', function () { stage.style.setProperty('--tx', 0); stage.style.setProperty('--ty', 0); });
  }

  select(0);
  // 後台內容更新（或剛抓到 API）時重畫
  doc.addEventListener('gl:content', function () {
    products = buildProducts(loadData());
    select(current < products.length ? current : 0);
  });
  if (window.GLContent && window.GLContent.ready) window.GLContent.ready.then(function () {
    products = buildProducts(loadData()); select(current < products.length ? current : 0);
  });
})();
