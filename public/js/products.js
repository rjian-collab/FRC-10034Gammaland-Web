/* products.js：產品頁（products.html）
   - 產品切換列、開場文字、規格表（毛玻璃面板）、CAD／程式碼連結。不依賴 site.js，元素 id 一律 pd- 開頭。
   - 資料來源：content.js 合併後的資料（後台的規格表與連結）；API 失敗時退回 data.js 的 robotSpecs。 */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement;
  function $(s, c) { return (c || doc).querySelector(s); }
  function el(tag, cls, txt) { var n = doc.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function loadData() {
    var data = window.GammalandDefaultData || {};
    try { if (window.GLContent && window.GLContent.data && window.GLContent.data.robotSpecs) data = window.GLContent.data; } catch (e) {}
    try { if (window.GammalandData && window.GammalandData.robotSpecs) data = window.GammalandData; } catch (e) {}
    return data.robotSpecs || {};
  }

  /* 產品清單：main 產品用 robotSpecs 本身的欄位，其他產品用自己的欄位 */
  function buildProducts(robot) {
    return (robot.products && robot.products.length ? robot.products : [{ id: 'main', main: true }]).map(function (p) {
      if (!p.main) return p;
      var m = {}; for (var k in p) m[k] = p[k];
      m.name = p.name || robot.name; m.year = p.year || robot.year;
      m.description = robot.description; m.details = robot.details; m.notes = robot.notes;
      m.cadLink = robot.cadLink; m.codeLink = robot.codeLink; return m;
    });
  }
  var products = buildProducts(loadData());
  var current = 0;

  function isHttp(u) { return /^https?:\/\//i.test(u || ''); }
  /* 「傳動系統 (Drivetrain)」→ 主標「傳動系統」＋小字「Drivetrain」 */
  function splitLabel(s) {
    s = String(s || '');
    var m = s.match(/^(.*?)\s*[（(]([^)）]*)[)）]\s*$/);
    return m && m[1] ? { main: m[1], sub: m[2] } : { main: s, sub: '' };
  }

  function renderSwitch() {
    var box = $('#pd-switch');
    if (!box) return;
    if (products.length < 2) { box.hidden = true; return; }
    box.hidden = false; box.textContent = '';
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

  /* 規格表：每列「項目（小字英文）｜內容」；完全沒有資料就整個深色區塊隱藏 */
  function renderSpecs(p) {
    var tb = $('#pd-table-body'), notes = $('#pd-notes'), sec = $('#pd-specs');
    tb.textContent = ''; notes.textContent = '';
    var rows = p.details || [];
    if (sec) sec.hidden = !rows.length;
    if (!rows.length) return;
    rows.forEach(function (r) {
      var sp = splitLabel(r.label), tr = el('tr'), th = el('th'), td = el('td', null, r.value);
      th.scope = 'row'; th.appendChild(doc.createTextNode(sp.main));
      if (sp.sub) th.appendChild(el('small', null, sp.sub));
      tr.appendChild(th); tr.appendChild(td); tb.appendChild(tr);
    });
    var list = (p.notes || []).filter(function (x) { return typeof x === 'string' && x.trim(); });
    list.forEach(function (t) { notes.appendChild(el('li', null, t)); });
    notes.hidden = !list.length;
  }

  function setLink(id, url) { var a = $(id); if (!a) return; if (isHttp(url)) { a.href = url; a.hidden = false; } else { a.hidden = true; } }

  function select(i) {
    current = i; var p = products[i];
    renderSwitch();
    $('#pd-title').textContent = p.name || '產品';
    $('#pd-eyebrow').textContent = (p.year ? p.year + ' 賽季產品' : '產品');
    var tg = $('#pd-tagline'); tg.textContent = p.tagline || ''; tg.hidden = !p.tagline;
    var d = $('#pd-desc'); d.textContent = p.description || ''; if (!p.description) { d.textContent = ''; d.appendChild(el('span', 'todo', '【待隊伍提供】產品簡介')); }
    var end = $('#pd-end-title'); if (end) end.textContent = '一起支持 ' + (p.name ? p.name.replace(/[（(].*$/, '').trim() : '我們的機器人');
    document.title = (p.name ? p.name + '｜' : '') + '產品｜FRC 10034 Gammaland';
    renderSpecs(p);
    setLink('#pd-cad', p.cadLink); setLink('#pd-code', p.codeLink);
  }

  /* 開場視差（滑鼠；減少動態與低階裝置不啟用） */
  var stage = $('.pd-stage');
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
  doc.addEventListener('gl:content', function () { products = buildProducts(loadData()); select(current < products.length ? current : 0); });
  if (window.GLContent && window.GLContent.ready) window.GLContent.ready.then(function () { products = buildProducts(loadData()); select(current < products.length ? current : 0); });
})();
