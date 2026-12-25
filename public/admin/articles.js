// 文章管理：所有後端資料一律用 textContent／DOM API 顯示，不用 innerHTML（防 XSS）。
// 預覽使用 /js/markdown.js（同一個安全渲染器，和前台一樣）。
(function () {
  'use strict';
  var S = window.AdminShell, MD = window.GLMarkdown;
  if (!S || !MD) return;
  var el = S.el;
  var MAX_MB = 5, MAX_BYTES = MAX_MB * 1024 * 1024;
  var OK_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  var OK_EXT = /\.(png|jpe?g|webp|gif)$/i;
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
  var BODY_MAX = 40000;

  var isAdmin = false;
  var view = document.getElementById('view');
  var dlg = document.getElementById('dlg');
  var dirty = false;

  // ---------- 小工具 ----------
  function btn(text, cls, onClick) {
    var b = el('button', text, cls || ''); b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function toast(text, kind) {
    var t = el('div', text, 'toast ' + (kind || 'ok'));
    document.getElementById('toasts').appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, kind === 'err' ? 7000 : 3500);
  }
  function errText(d) {
    var s = d && d.httpStatus;
    if (s === 413) return '圖片太大（上限 ' + MAX_MB + ' MB）';
    if (s === 401) return '登入已過期，請重新整理頁面再登入';
    if (s === 403) return '你沒有權限做這個操作';
    if (s === 404) return '找不到這篇文章，可能已被刪除，請重新整理';
    if (d && d.error) return d.error;
    return '操作失敗，請稍後再試';
  }
  function call(path, method, body) {
    var o = { method: method || 'GET' };
    if (body instanceof FormData) o.body = body;
    else if (body !== undefined) { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(body); }
    return S.api(path, o).catch(function () { return { ok: false, httpStatus: 0, error: '網路連線失敗，請檢查網路後再試' }; });
  }
  function field(label, input, hint) {
    var l = el('label'); l.appendChild(el('span', label)); l.appendChild(input);
    if (hint) l.appendChild(el('span', hint, 'hint'));
    var er = el('p', '', 'err'); er.hidden = true; l.appendChild(er); l.errEl = er;
    return l;
  }
  function setErr(l, msg) { l.errEl.textContent = msg || ''; l.errEl.hidden = !msg; }
  function checkImage(file) {
    var okType = OK_TYPES.indexOf(file.type) >= 0 || (!file.type && OK_EXT.test(file.name));
    if (!okType || !OK_EXT.test(file.name)) return '「' + file.name + '」不是支援的圖片格式（只能用 PNG、JPG、WebP、GIF）';
    if (file.size > MAX_BYTES) return '「' + file.name + '」圖片太大（上限 ' + MAX_MB + ' MB）';
    if (file.size === 0) return '「' + file.name + '」是空檔案';
    return '';
  }
  function uploadImage(file) {
    var fd = new FormData(); fd.append('file', file, file.name);
    return call('upload', 'POST', fd);
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 10);
    var tw = new Date(d.getTime() + 8 * 3600 * 1000);
    return tw.toISOString().slice(0, 10);
  }
  // 由標題建議網址代稱：英數字取出來、空白變連字號；中文標題就用 post-日期-隨機字
  function suggestSlug(title) {
    var s = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
    if (s.length >= 3) return s;
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    var r = Math.random().toString(36).slice(2, 5);
    return 'post-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + r;
  }

  // ---------- 對話框（刪除確認） ----------
  function confirmBox(title, msg, okText) {
    return new Promise(function (resolve) {
      var box = el('div'); box.appendChild(el('p', msg));
      var acts = el('div', null, 'form-acts');
      var fin = false;
      function done(v) { if (fin) return; fin = true; dlg.removeEventListener('close', onClose); if (dlg.open) dlg.close(); dlg.textContent = ''; resolve(v); }
      function onClose() { done(false); }
      var no = btn('取消', '', function () { done(false); });
      acts.appendChild(no); acts.appendChild(btn(okText || '確定', 'primary danger', function () { done(true); }));
      box.appendChild(acts);
      dlg.textContent = '';
      var h = el('h2', title); h.id = 'dlgTitle'; dlg.appendChild(h); dlg.appendChild(box);
      dlg.addEventListener('close', onClose);
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      no.focus();
    });
  }

  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- 列表 ----------
  function showList() {
    dirty = false;
    view.textContent = '';
    var top = el('div', null, 'art-top');
    top.appendChild(el('p', '寫長文章（技術分享、比賽心得、活動紀錄）用的。草稿只有後台看得到，發佈後才會出現在前台「文章」頁。', 'hint grow'));
    if (isAdmin) top.appendChild(btn('＋ 新增文章', 'primary', function () { showEditor(null); }));
    view.appendChild(top);
    var box = el('div'); view.appendChild(box);
    box.appendChild(el('p', '載入中…', 'hint'));
    call('articles').then(function (d) {
      box.textContent = '';
      if (!d.ok) { box.appendChild(el('p', errText(d), 'msgline err')); return; }
      if (!d.items.length) { box.appendChild(el('p', isAdmin ? '還沒有文章。按右上角「新增文章」開始寫第一篇。' : '還沒有文章。', 'empty')); return; }
      var ul = el('ul', null, 'items');
      d.items.forEach(function (a) { ul.appendChild(listRow(a)); });
      box.appendChild(ul);
    });
  }
  function listRow(a) {
    var li = el('li', null, 'item');
    if (a.cover) { var im = el('img', null, 'thumb'); im.src = a.cover; im.alt = ''; im.loading = 'lazy'; li.appendChild(im); }
    else li.appendChild(el('span', '無封面', 'thumb ph'));
    var main = el('div', null, 'main');
    var t = el('div', null, 't');
    t.appendChild(el('span', a.status === 'published' ? '已發佈' : '草稿', 'tag ' + (a.status === 'published' ? 'pub' : 'draft')));
    t.appendChild(document.createTextNode(a.title));
    main.appendChild(t);
    main.appendChild(el('div', (a.status === 'published' ? fmtDate(a.published_at) + '　' : '') + '/' + a.slug, 'meta'));
    li.appendChild(main);
    var acts = el('div', null, 'acts');
    if (a.status === 'published') {
      var v = el('a', '查看', 'btn sm'); v.href = '/article.html?s=' + encodeURIComponent(a.slug); v.target = '_blank'; v.rel = 'noopener noreferrer';
      acts.appendChild(v);
    }
    acts.appendChild(btn(isAdmin ? '編輯' : '檢視', 'sm', function () { showEditor(a.id); }));
    if (isAdmin) acts.appendChild(btn('刪除', 'sm danger', function () {
      confirmBox('刪除文章', '確定要刪除「' + a.title + '」嗎？刪除後無法復原（封面圖也會一併刪除）。', '刪除').then(function (ok) {
        if (!ok) return;
        call('articles/' + a.id, 'DELETE').then(function (d) {
          if (d.ok) { toast('已刪除'); showList(); } else toast(errText(d), 'err');
        });
      });
    }));
    li.appendChild(acts);
    return li;
  }

  // ---------- 編輯 ----------
  function showEditor(id) {
    view.textContent = '';
    if (id === null) { buildEditor({ id: null, title: '', slug: '', summary: '', body: '', cover_key: null, cover: null, status: 'draft', published_at: null }); return; }
    view.appendChild(el('p', '載入中…', 'hint'));
    call('articles/' + id).then(function (d) {
      view.textContent = '';
      if (!d.ok) { view.appendChild(el('p', errText(d), 'msgline err')); view.appendChild(btn('回列表', '', showList)); return; }
      buildEditor(d.item);
    });
  }

  function buildEditor(a) {
    var st = { id: a.id, slugTouched: !!a.id, cover_key: a.cover_key || null, cover: a.cover || null };
    var ro = !isAdmin;
    var root = el('div', null, 'ed form');
    view.textContent = '';
    view.appendChild(root);

    var bar = el('div', null, 'ed-bar');
    bar.appendChild(btn('← 回列表', '', function () {
      if (dirty && !window.confirm('還沒儲存的修改會消失，確定要離開嗎？')) return;
      showList();
    }));
    bar.appendChild(el('span', st.id ? '編輯文章' : '新增文章', 'grow'));
    var viewLink = el('a', '查看前台頁面', 'btn'); viewLink.target = '_blank'; viewLink.rel = 'noopener noreferrer';
    viewLink.hidden = !(st.id && a.status === 'published');
    if (!viewLink.hidden) viewLink.href = '/article.html?s=' + encodeURIComponent(a.slug);
    bar.appendChild(viewLink);
    var saveTop = ro ? null : btn('儲存', 'primary', function () { save(saveTop); });
    if (saveTop) bar.appendChild(saveTop);
    root.appendChild(bar);

    var title = el('input'); title.type = 'text'; title.maxLength = 120; title.value = a.title; title.disabled = ro;
    var fTitle = field('標題（最多 120 字）', title);
    var slug = el('input'); slug.type = 'text'; slug.maxLength = 60; slug.value = a.slug; slug.disabled = ro;
    slug.setAttribute('autocapitalize', 'off'); slug.setAttribute('spellcheck', 'false');
    var fSlug = field('網址代稱', slug, '小寫英文、數字與連字號，3–60 字。網址會是 article.html?s=這個代稱。已發佈的文章改了代稱，舊連結就會失效。');
    var summary = el('textarea'); summary.rows = 3; summary.maxLength = 200; summary.value = a.summary || ''; summary.disabled = ro;
    var fSum = field('摘要（最多 200 字）', summary, '會顯示在文章列表，也是搜尋引擎看到的說明，建議寫 1–2 句話。');
    var status = el('select'); status.disabled = ro;
    [['draft', '草稿（只有後台看得到）'], ['published', '發佈（前台公開）']].forEach(function (o) {
      var x = el('option', o[1]); x.value = o[0]; if (o[0] === a.status) x.selected = true; status.appendChild(x);
    });
    var fStatus = field('狀態', status);
    var pdate = el('input'); pdate.type = 'date'; pdate.value = a.published_at ? fmtDate(a.published_at) : ''; pdate.disabled = ro;
    var fDate = field('發佈日期', pdate, '留空＝第一次發佈的當天。');
    var r2 = el('div', null, 'row2'); r2.appendChild(fStatus); r2.appendChild(fDate);

    // 封面
    var coverBox = el('div', null, 'cover-box');
    var prev = el('img', null, 'preview'); prev.alt = '封面預覽'; prev.hidden = true;
    var coverFile = el('input'); coverFile.type = 'file'; coverFile.accept = 'image/png,image/jpeg,image/webp,image/gif'; coverFile.disabled = ro;
    coverFile.id = 'coverFile';
    var pick = el('label', '選擇封面圖', 'btn'); pick.setAttribute('for', 'coverFile'); pick.hidden = ro;
    var rm = btn('移除封面', 'sm', function () { st.cover_key = null; st.cover = null; syncCover(); mark(); });
    var coverMsg = el('span', '', 'hint');
    function syncCover() {
      if (st.cover) { prev.src = st.cover; prev.hidden = false; } else { prev.removeAttribute('src'); prev.hidden = true; }
      rm.hidden = ro || !st.cover;
    }
    coverFile.addEventListener('change', function () {
      var f = coverFile.files && coverFile.files[0]; coverFile.value = '';
      if (!f) return;
      var bad = checkImage(f); if (bad) { toast(bad, 'err'); return; }
      coverMsg.textContent = '上傳中…';
      uploadImage(f).then(function (d) {
        coverMsg.textContent = '';
        if (d.ok) { st.cover_key = d.key; st.cover = d.url; syncCover(); mark(); } else toast(errText(d), 'err');
      });
    });
    coverBox.appendChild(prev); coverBox.appendChild(coverFile); coverBox.appendChild(pick); coverBox.appendChild(rm); coverBox.appendChild(coverMsg);
    var coverField = el('div', null, 'lbl'); coverField.appendChild(el('span', '封面圖（選填，列表與分享時顯示）')); coverField.appendChild(coverBox);
    syncCover();

    // 內文：編輯＋預覽
    var body = el('textarea'); body.value = a.body || ''; body.disabled = ro; body.spellcheck = false;
    body.setAttribute('aria-label', 'Markdown 內文');
    var pv = el('div', null, 'pv md'); pv.setAttribute('aria-label', '預覽'); pv.setAttribute('aria-live', 'off');
    var split = el('div', null, 'split'); split.setAttribute('data-show', 'edit');
    split.appendChild(body); split.appendChild(pv);
    var count = el('span', '', 'count');
    var tabs = el('div', null, 'ed-tabs'); tabs.setAttribute('role', 'tablist');
    var tEdit = btn('編輯', '', function () { show('edit'); }), tPrev = btn('預覽', '', function () { show('preview'); });
    [tEdit, tPrev].forEach(function (b) { b.setAttribute('role', 'tab'); tabs.appendChild(b); });
    function show(w) {
      split.setAttribute('data-show', w);
      tEdit.setAttribute('aria-selected', w === 'edit'); tPrev.setAttribute('aria-selected', w === 'preview');
      if (w === 'preview') renderPv();
    }
    var timer = null;
    function renderPv() { MD.render(body.value, pv); }
    function updCount() {
      var n = body.value.length;
      count.textContent = n + ' / ' + BODY_MAX + ' 字'; count.className = 'count' + (n > BODY_MAX ? ' over' : '');
    }
    body.addEventListener('input', function () {
      mark(); updCount(); clearTimeout(timer); timer = setTimeout(renderPv, 150);
    });

    var insFile = el('input'); insFile.type = 'file'; insFile.accept = 'image/png,image/jpeg,image/webp,image/gif'; insFile.className = 'hidden-file';
    insFile.setAttribute('aria-hidden', 'true'); insFile.tabIndex = -1;
    var insBtn = btn('插入圖片', '', function () { insFile.click(); }); insBtn.hidden = ro;
    insFile.addEventListener('change', function () {
      var f = insFile.files && insFile.files[0]; insFile.value = '';
      if (!f) return;
      var bad = checkImage(f); if (bad) { toast(bad, 'err'); return; }
      insBtn.disabled = true; insBtn.textContent = '上傳中…';
      uploadImage(f).then(function (d) {
        insBtn.disabled = false; insBtn.textContent = '插入圖片';
        if (!d.ok) { toast(errText(d), 'err'); return; }
        var alt = f.name.replace(/\.[^.]+$/, '').replace(/[\[\]()\n]/g, ' ').trim() || '圖片';
        var md = '![' + alt + '](' + d.url + ')';
        var s = body.selectionStart == null ? body.value.length : body.selectionStart, e = body.selectionEnd == null ? s : body.selectionEnd;
        var before = body.value.slice(0, s), after = body.value.slice(e);
        var pre = before && !/\n$/.test(before) ? '\n\n' : '', post = after && !/^\n/.test(after) ? '\n\n' : '';
        body.value = before + pre + md + post + after;
        var pos = (before + pre + md).length; body.focus(); body.setSelectionRange(pos, pos);
        mark(); updCount(); renderPv(); toast('已插入圖片');
      });
    });
    var bodyBar = el('div', null, 'ed-bar');
    bodyBar.appendChild(el('span', '內文（Markdown）', 'grow'));
    bodyBar.appendChild(count); bodyBar.appendChild(insBtn); bodyBar.appendChild(insFile);
    var help = el('details', null, 'help');
    help.appendChild(el('summary', 'Markdown 寫法速查'));
    help.appendChild(el('pre', '# 大標題　## 中標題　### 小標題\n**粗體**　*斜體*　`程式碼`\n- 項目（無序清單）　1. 項目（有序清單）\n> 引用的話\n[連結文字](https://example.com)\n![圖片說明](/media/…)　← 用「插入圖片」按鈕就好\n---（分隔線）\n```\n程式碼區塊\n```\n文章裡不能放 HTML，打進去會直接顯示成文字。'));

    var saveBot = ro ? null : btn('儲存', 'primary', function () { save(saveBot); });
    var del = ro || !st.id ? null : btn('刪除這篇文章', 'danger', function () {
      confirmBox('刪除文章', '確定要刪除「' + a.title + '」嗎？刪除後無法復原。', '刪除').then(function (ok) {
        if (!ok) return;
        call('articles/' + st.id, 'DELETE').then(function (d) { if (d.ok) { toast('已刪除'); showList(); } else toast(errText(d), 'err'); });
      });
    });
    var acts = el('div', null, 'form-acts');
    if (del) acts.appendChild(del);
    if (saveBot) acts.appendChild(saveBot);

    [fTitle, fSlug, fSum, r2, coverField, bodyBar, tabs, split, help, acts].forEach(function (n) { root.appendChild(n); });
    show('edit'); updCount(); renderPv();
    if (ro) root.appendChild(el('p', '唯讀模式：看得到內容，但不能修改。', 'hint'));

    function mark() { dirty = true; }
    title.addEventListener('input', function () {
      mark();
      if (!st.slugTouched && !st.id) slug.value = suggestSlug(title.value);
    });
    slug.addEventListener('input', function () { st.slugTouched = true; mark(); });
    [summary, status, pdate].forEach(function (x) { x.addEventListener('input', mark); x.addEventListener('change', mark); });

    var saving = false;
    function save(button) {
      if (saving) return;
      var bad = false;
      [fTitle, fSlug, fSum, fStatus, fDate].forEach(function (f) { setErr(f, ''); });
      var t = title.value.trim(), sl = slug.value.trim(), su = summary.value.trim();
      if (!t) { setErr(fTitle, '請填寫標題'); bad = true; }
      if (!sl && !st.id) { sl = suggestSlug(t); slug.value = sl; }
      if (!SLUG_RE.test(sl)) { setErr(fSlug, '網址代稱須為 3–60 字的小寫英文、數字與連字號（- 不能放開頭或結尾）'); bad = true; }
      if (su.length > 200) { setErr(fSum, '摘要不可超過 200 字'); bad = true; }
      if (body.value.length > BODY_MAX) { toast('內文太長了（上限 ' + BODY_MAX + ' 字）', 'err'); bad = true; }
      if (status.value === 'published' && !su) { setErr(fSum, '發佈前請先填寫摘要'); bad = true; }
      if (bad) { toast('請先修正標示的欄位', 'err'); return; }
      var payload = { title: t, slug: sl, summary: su, body: body.value, status: status.value, cover_key: st.cover_key, published_at: pdate.value || null };
      saving = true; var all = [saveTop, saveBot].filter(Boolean); all.forEach(function (b) { b.disabled = true; });
      var req = st.id ? call('articles/' + st.id, 'PATCH', payload) : call('articles', 'POST', payload);
      req.then(function (d) {
        saving = false; all.forEach(function (b) { b.disabled = false; });
        if (d.ok) {
          dirty = false;
          if (!st.id) { st.id = d.id; bar.children[1].textContent = '編輯文章'; }
          if (status.value === 'published') { viewLink.href = '/article.html?s=' + encodeURIComponent(sl); viewLink.hidden = false; } else viewLink.hidden = true;
          toast(status.value === 'published' ? '已儲存並發佈' : '已儲存草稿');
        } else {
          var f = d.fields || {};
          if (f.slug) setErr(fSlug, f.slug === '網址代稱重複' ? '這個網址代稱已經有文章在用了，請換一個' : f.slug);
          if (f.title) setErr(fTitle, f.title);
          if (f.summary) setErr(fSum, f.summary);
          if (f.published_at) setErr(fDate, f.published_at);
          toast(errText(d), 'err');
        }
      });
    }
  }

  // ---------- 啟動 ----------
  S.meP.then(function (ok) {
    if (!ok) { view.appendChild(el('p', '沒有權限或尚未登入', 'msgline err')); return; }
    isAdmin = S.getRole() === 'admin';
    document.getElementById('viewerNote').hidden = isAdmin;
    showList();
  });
})();
