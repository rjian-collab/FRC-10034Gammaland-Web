// 網站內容編輯：所有後端資料一律用 textContent／DOM API 顯示，不用 innerHTML（防 XSS）。
(function () {
  'use strict';
  var S = window.AdminShell;
  if (!S) return;
  var el = S.el;
  var MAX_MB = 5, MAX_BYTES = MAX_MB * 1024 * 1024;
  var OK_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  var OK_EXT = /\.(png|jpe?g|webp|gif)$/i;
  var TIERS = [['partner', '合作夥伴'], ['silver', '白銀'], ['platinum', '柏金'], ['chief', '首席'], ['undecided', '其他']];
  var TIER_NAME = { partner: '合作夥伴', silver: '白銀', platinum: '柏金', chief: '首席', undecided: '其他' };
  var CATS = [['competition', '比賽'], ['outreach', '推廣活動'], ['build', '製作過程'], ['team', '團隊生活']];
  var CAT_NAME = {}; CATS.forEach(function (c) { CAT_NAME[c[0]] = c[1]; });
  var TABS = [['news', '公告'], ['sponsors', '贊助商'], ['photos', '活動照片'], ['schools', '合作學校'], ['members', '隊員名單'], ['specs', '機器人規格'], ['settings', '網站設定']];
  var SETTING_GROUPS = [
    ['聯絡資料', [['contact_email', '聯絡 Email', '網站「聯絡我們」顯示的信箱，例如 team@example.com', 'email']]],
    ['首頁數字', [
      ['member_count', '隊員人數', '請輸入文字，例如「15+」', 'text'],
      ['stat_schools', '合作學校數', '例如「11」', 'text'],
      ['stat_students', '推廣學生數', '例如「300+」', 'text'],
      ['stat_hours', '服務時數', '例如「150+」', 'text']]],
    ['CAD 與程式碼連結（機器人頁的兩個按鈕）', [
      ['link_onshape', 'CAD 模型網址（Onshape）', '只能用 https:// 開頭；留空＝不顯示「查看 CAD 模型」按鈕', 'url'],
      ['link_github', '程式碼網址（GitHub）', '只能用 https:// 開頭；留空＝不顯示「查看程式碼」按鈕', 'url']]],
    ['隊員名單', [
      ['members_public', '公開隊員名單', '預設不公開。勾選後，「關於我們」頁會顯示「隊員名單」分頁裡的姓名與職稱。請先確認隊員都同意公開。', 'checkbox']]],
    ['社群連結', [
      ['social_instagram', 'Instagram 網址', '以 https:// 開頭；留空＝不顯示', 'url'],
      ['social_facebook', 'Facebook 網址', '以 https:// 開頭；留空＝不顯示', 'url'],
      ['social_github', 'GitHub 網址', '以 https:// 開頭；留空＝不顯示', 'url'],
      ['social_youtube', 'YouTube 網址', '以 https:// 開頭；留空＝不顯示', 'url']]],
    ['捐款帳戶', [
      ['bank_name', '銀行名稱', '例如「第一銀行」', 'text'],
      ['bank_code', '銀行代碼', '例如「007」', 'text'],
      ['bank_account', '帳號', '只填數字；請再三確認', 'text'],
      ['bank_holder', '戶名', '帳戶登記的名稱', 'text']]]
  ];

  var isAdmin = false;
  var view = document.getElementById('view');
  var tabsEl = document.getElementById('tabs');
  var dlg = document.getElementById('dlg');
  var current = 'news';
  var renderToken = 0;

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
    if (s === 404) return '找不到這筆資料，可能已被刪除，請重新整理';
    if (d && d.error) return d.error;
    return '操作失敗，請稍後再試';
  }
  // 呼叫 API；網路失敗也回傳統一格式
  function call(path, method, body) {
    var o = { method: method || 'GET' };
    if (body instanceof FormData) o.body = body;
    else if (body !== undefined) { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(body); }
    return S.api(path, o).catch(function () { return { ok: false, httpStatus: 0, error: '網路連線失敗，請檢查網路後再試' }; });
  }
  function withBusy(button, fn) {
    // 操作中停用按鈕，防重複送出
    if (button.disabled) return Promise.resolve();
    button.disabled = true;
    return fn().then(function (r) { button.disabled = false; return r; }, function (e) { button.disabled = false; throw e; });
  }
  function field(label, input, hint) {
    var l = el('label'); l.appendChild(el('span', label)); l.appendChild(input);
    if (hint) l.appendChild(el('span', hint, 'hint'));
    return l;
  }
  function checkbox(label, checked) {
    var l = el('label', null, 'chk'); var c = el('input'); c.type = 'checkbox'; c.checked = !!checked;
    l.appendChild(c); l.appendChild(el('span', label)); l.input = c; return l;
  }
  function textInput(type, val, max) {
    var i = el('input'); i.type = type; i.value = val == null ? '' : val; if (max) i.maxLength = max; return i;
  }
  function select(opts, val) {
    var s = el('select');
    opts.forEach(function (o) { var x = el('option', o[1]); x.value = o[0]; if (o[0] === val) x.selected = true; s.appendChild(x); });
    return s;
  }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  function today() {
    var d = new Date(); var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function checkUrl(u) { return u === '' || (/^https?:\/\/\S+$/i.test(u) && u.length <= 300); }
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
  function thumb(url, alt) {
    if (!url) { return el('span', '無圖', 'thumb ph'); }
    var i = el('img', null, 'thumb'); i.src = url; i.alt = alt || ''; i.loading = 'lazy'; return i;
  }

  // ---------- 對話框 ----------
  function openDlg(title, content) {
    dlg.textContent = '';
    var h = el('h2', title); h.id = 'dlgTitle';
    dlg.appendChild(h); dlg.appendChild(content);
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  }
  function closeDlg() { if (dlg.open) dlg.close(); dlg.textContent = ''; }
  function confirmBox(title, msg, okText) {
    return new Promise(function (resolve) {
      var box = el('div');
      box.appendChild(el('p', msg));
      var acts = el('div', null, 'form-acts');
      var no = btn('取消', '', function () { done(false); });
      var yes = btn(okText || '確定', 'primary danger', function () { done(true); });
      acts.appendChild(no); acts.appendChild(yes); box.appendChild(acts);
      var fin = false;
      function done(v) { if (fin) return; fin = true; dlg.removeEventListener('close', onClose); closeDlg(); resolve(v); }
      function onClose() { done(false); }
      dlg.addEventListener('close', onClose);
      openDlg(title, box);
      no.focus();
    });
  }
  function formDialog(title, fields, extraTop, onSubmit) {
    // fields: 已建好的元素陣列；onSubmit 回傳 Promise<{ok,...}> 或字串錯誤
    var form = el('form', null, 'form'); form.noValidate = true;
    if (extraTop) form.appendChild(extraTop);
    fields.forEach(function (f) { form.appendChild(f); });
    var err = el('p', '', 'err'); err.setAttribute('role', 'alert'); form.appendChild(err);
    var acts = el('div', null, 'form-acts');
    var cancel = btn('取消', '', closeDlg);
    var save = el('button', '儲存', 'primary'); save.type = 'submit';
    acts.appendChild(cancel); acts.appendChild(save); form.appendChild(acts);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); err.textContent = '';
      withBusy(save, function () {
        return Promise.resolve(onSubmit(form)).then(function (r) {
          if (typeof r === 'string') { err.textContent = r; toast(r, 'err'); }
          return r;
        });
      });
    });
    form.setErr = function (t) { err.textContent = t; };
    form.save = save;
    openDlg(title, form);
    var first = form.querySelector('input:not([type=hidden]),select,textarea'); if (first) first.focus();
    return form;
  }

  // 圖片欄位：選檔 → 前端檢查 → 預覽 → 立刻上傳取得 key
  function imageField(label, currentUrl, required) {
    var wrap = el('div', null, 'lbl');
    wrap.appendChild(el('span', label));
    var prev = el('img', null, 'preview'); prev.alt = '圖片預覽'; prev.hidden = true;
    if (currentUrl) { prev.src = currentUrl; prev.hidden = false; }
    var inp = el('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp,image/gif';
    inp.setAttribute('aria-label', label);
    var status = el('p', '', 'hint'); status.setAttribute('aria-live', 'polite');
    var api = { node: wrap, key: undefined, uploading: false, objUrl: null };
    var rm = null;
    wrap.appendChild(prev); wrap.appendChild(inp);
    if (!required) {
      rm = btn('移除圖片', 'sm', function () {
        api.key = null; prev.hidden = true; prev.removeAttribute('src'); inp.value = ''; status.textContent = '儲存後會移除圖片'; rm.hidden = true;
      });
      rm.hidden = !currentUrl; wrap.appendChild(rm);
    }
    wrap.appendChild(el('p', '格式：PNG、JPG、WebP、GIF；大小上限 ' + MAX_MB + ' MB', 'hint'));
    wrap.appendChild(status);
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      var bad = checkImage(f);
      if (bad) { status.textContent = bad; status.className = 'err'; inp.value = ''; toast(bad, 'err'); return; }
      status.className = 'hint';
      if (api.objUrl) URL.revokeObjectURL(api.objUrl);
      api.objUrl = URL.createObjectURL(f); prev.src = api.objUrl; prev.hidden = false;
      status.textContent = '上傳中…'; api.uploading = true; inp.disabled = true;
      uploadImage(f).then(function (d) {
        api.uploading = false; inp.disabled = false;
        if (d.ok && d.key) { api.key = d.key; status.textContent = '圖片已上傳，按「儲存」才會生效'; if (rm) rm.hidden = false; }
        else { var m = errText(d); status.textContent = m; status.className = 'err'; toast(m, 'err'); inp.value = ''; }
      });
    });
    return api;
  }

  // ---------- 清單共用 ----------
  function loadList(kind) {
    return call('content/' + kind, 'GET');
  }
  function sectionShell(title, addText, onAdd, hint) {
    view.textContent = '';
    var bar = el('div', null, 'sec-bar');
    bar.appendChild(el('p', hint || '', 'hint grow'));
    if (isAdmin && addText) { var b = btn(addText, 'primary', onAdd); bar.appendChild(b); }
    view.appendChild(bar);
    var holder = el('div'); holder.setAttribute('aria-live', 'polite'); view.appendChild(holder);
    holder.appendChild(el('p', '載入中…', 'msgline'));
    return holder;
  }
  function failBox(holder, d, retry) {
    holder.textContent = '';
    holder.appendChild(el('p', '載入失敗：' + errText(d), 'msgline err'));
    holder.appendChild(btn('重試', '', retry));
  }
  function doDelete(kind, id, label, after) {
    confirmBox('確定要刪除嗎？', '即將刪除「' + label + '」。刪除後無法復原。', '刪除').then(function (yes) {
      if (!yes) return;
      call('content/' + kind + '/' + id, 'DELETE').then(function (d) {
        if (d.ok) { toast('已刪除', 'ok'); after(); } else toast(errText(d), 'err');
      });
    });
  }
  function rowActions(item, edit, del, extra) {
    var acts = el('div', null, 'acts');
    if (extra) extra.forEach(function (x) { acts.appendChild(x); });
    if (isAdmin) {
      acts.appendChild(btn('編輯', 'sm', edit));
      acts.appendChild(btn('刪除', 'sm danger', del));
    }
    item.appendChild(acts);
  }

  // ---------- 公告 ----------
  function renderNews(tok) {
    var holder = sectionShell('公告', '新增公告', function () { newsForm(null); }, '公告會顯示在網站上。置頂的會排在最前面；「草稿」不會公開。');
    function load() {
      loadList('news').then(function (d) {
        if (tok !== renderToken) return;
        if (!d.ok) return failBox(holder, d, load);
        holder.textContent = '';
        if (!d.items || !d.items.length) { holder.appendChild(el('p', '還沒有公告。' + (isAdmin ? '按「新增公告」開始。' : ''), 'empty')); return; }
        var ul = el('ul', null, 'items');
        d.items.forEach(function (n) {
          var li = el('li', null, 'item'); var main = el('div', null, 'main');
          var t = el('div', null, 't');
          if (n.pinned) t.appendChild(el('span', '置頂', 'tag pin'));
          t.appendChild(el('span', n.published ? '已發佈' : '草稿', 'tag' + (n.published ? '' : ' draft')));
          t.appendChild(document.createTextNode(n.title));
          main.appendChild(t); main.appendChild(el('div', n.date, 'meta')); li.appendChild(main);
          rowActions(li, function () { newsForm(n); }, function () { doDelete('news', n.id, n.title, load); });
          ul.appendChild(li);
        });
        holder.appendChild(ul);
      });
    }
    load();
    newsReload = load;
  }
  var newsReload = function () {};
  function newsForm(n) {
    var title = textInput('text', n && n.title, 120);
    var date = textInput('date', n ? n.date : today());
    var summary = el('textarea'); summary.rows = 2; summary.maxLength = 300; summary.value = n ? n.summary : '';
    var content = el('textarea'); content.rows = 6; content.maxLength = 5000; content.value = n ? n.content || '' : '';
    var pinned = checkbox('置頂（排在最前面）', n && n.pinned);
    var published = checkbox('發佈（取消勾選＝存成草稿，不會公開）', n ? n.published : true);
    formDialog(n ? '編輯公告' : '新增公告', [
      field('標題（必填，最多 120 字）', title),
      field('日期', date),
      field('摘要（必填，最多 300 字，顯示在列表上）', summary),
      field('內容（選填，最多 5000 字）', content),
      pinned, published
    ], null, function (form) {
      var b = { title: title.value.trim(), date: date.value, summary: summary.value.trim(), content: content.value.trim(), pinned: pinned.input.checked ? 1 : 0, published: published.input.checked ? 1 : 0 };
      if (!b.title || b.title.length > 120) return '請填寫標題（1–120 字）';
      if (!validDate(b.date)) return '日期格式不正確，請選擇有效日期';
      if (!b.summary || b.summary.length > 300) return '請填寫摘要（1–300 字）';
      if (b.content.length > 5000) return '內容太長（上限 5000 字）';
      return call('content/news' + (n ? '/' + n.id : ''), n ? 'PATCH' : 'POST', b).then(function (d) {
        if (!d.ok) return errText(d);
        closeDlg(); toast('已儲存', 'ok'); newsReload(); return d;
      });
    });
  }

  // ---------- 贊助商 ----------
  var sponsorReload = function () {};
  function renderSponsors(tok) {
    var holder = sectionShell('贊助商', '新增贊助商', function () { sponsorForm(null); }, '「顯示」關閉的贊助商不會出現在網站。上移／下移會調整同金額贊助商的順序。');
    function load() {
      loadList('sponsors').then(function (d) {
        if (tok !== renderToken) return;
        if (!d.ok) return failBox(holder, d, load);
        holder.textContent = '';
        var items = d.items || [];
        if (!items.length) { holder.appendChild(el('p', '還沒有贊助商。' + (isAdmin ? '按「新增贊助商」開始。' : ''), 'empty')); return; }
        var ul = el('ul', null, 'items');
        items.forEach(function (s, i) {
          var li = el('li', null, 'item');
          li.appendChild(thumb(s.logo, s.name + ' 標誌'));
          var main = el('div', null, 'main'); var t = el('div', null, 't');
          t.appendChild(el('span', s.visible ? '顯示' : '隱藏', 'tag' + (s.visible ? '' : ' off')));
          t.appendChild(document.createTextNode(s.name));
          main.appendChild(t);
          main.appendChild(el('div', (TIER_NAME[s.tier] || s.tier) + '・' + (s.amount == null ? '未填金額' : 'NT$ ' + s.amount), 'meta'));
          li.appendChild(main);
          var extra = [];
          if (isAdmin) {
            var up = btn('↑ 上移', 'sm', function () { move(items, i, -1, up, down); }); up.setAttribute('aria-label', '上移 ' + s.name); up.disabled = i === 0;
            var down = btn('↓ 下移', 'sm', function () { move(items, i, 1, up, down); }); down.setAttribute('aria-label', '下移 ' + s.name); down.disabled = i === items.length - 1;
            extra = [up, down];
          }
          rowActions(li, function () { sponsorForm(s); }, function () { doDelete('sponsors', s.id, s.name, load); }, extra);
          ul.appendChild(li);
        });
        holder.appendChild(ul);
      });
    }
    function move(items, i, dir, up, down) {
      var ids = items.map(function (x) { return x.id; });
      var j = i + dir; var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
      up.disabled = true; down.disabled = true;
      call('content/sponsors/reorder', 'POST', { ids: ids }).then(function (d) {
        if (d.ok) toast('已調整順序', 'ok'); else toast(errText(d), 'err');
        load();
      });
    }
    load(); sponsorReload = load;
  }
  function sponsorForm(s) {
    var name = textInput('text', s && s.name, 120);
    var url = textInput('url', s && s.url, 300); url.placeholder = 'https://';
    var tiers = TIERS.slice();
    if (s && TIER_NAME[s.tier] && !tiers.some(function (t) { return t[0] === s.tier; })) tiers.push([s.tier, TIER_NAME[s.tier]]);
    var tier = select(tiers, s ? s.tier : 'undecided');
    var amount = textInput('number', s && s.amount != null ? s.amount : ''); amount.min = 0; amount.max = 100000000; amount.step = 1; amount.inputMode = 'numeric';
    var visible = checkbox('顯示在網站上', s ? s.visible : true);
    var logo = imageField('標誌（Logo，選填）', s && s.logo, false);
    formDialog(s ? '編輯贊助商' : '新增贊助商', [
      field('名稱（必填，最多 120 字）', name),
      field('官網網址（選填，要以 http:// 或 https:// 開頭）', url),
      field('方案', tier),
      field('金額（NT$，選填，只填整數）', amount, '金額越高，在網站上排越前面'),
      visible, logo.node
    ], null, function () {
      if (logo.uploading) return '圖片還在上傳，請稍等一下再儲存';
      var b = { name: name.value.trim(), url: url.value.trim() || null, tier: tier.value, visible: visible.input.checked ? 1 : 0 };
      if (!b.name || b.name.length > 120) return '請填寫名稱（1–120 字）';
      if (b.url && !checkUrl(b.url)) return '官網網址要以 http:// 或 https:// 開頭';
      var a = amount.value.trim();
      if (a === '') b.amount = null;
      else if (!/^\d+$/.test(a) || +a > 100000000) return '金額請填 0 到 100000000 的整數';
      else b.amount = +a;
      if (logo.key !== undefined) b.logo_key = logo.key;
      return call('content/sponsors' + (s ? '/' + s.id : ''), s ? 'PATCH' : 'POST', b).then(function (d) {
        if (!d.ok) return errText(d);
        closeDlg(); toast('已儲存', 'ok'); sponsorReload(); return d;
      });
    });
  }

  // ---------- 活動照片 ----------
  var photoReload = function () {};
  function renderPhotos(tok) {
    view.textContent = '';
    if (isAdmin) {
      var bar = el('div', null, 'sec-bar');
      var cat = select(CATS, 'team'); cat.setAttribute('aria-label', '新照片的分類');
      var file = el('input'); file.type = 'file'; file.multiple = true; file.accept = 'image/png,image/jpeg,image/webp,image/gif'; file.hidden = true; file.setAttribute('aria-label', '選擇照片');
      var pick = btn('選擇照片上傳（可多選）', 'primary', function () { file.click(); });
      bar.appendChild(el('span', '新照片分類：'));
      bar.appendChild(cat); bar.appendChild(pick); bar.appendChild(file);
      bar.appendChild(el('p', '一次可選多張，會逐張上傳；每張 ≤ ' + MAX_MB + ' MB。上傳後可再改標題。', 'hint grow'));
      view.appendChild(bar);
      var q = el('ul', null, 'upq'); q.setAttribute('aria-live', 'polite'); view.appendChild(q);
      file.addEventListener('change', function () {
        var files = Array.prototype.slice.call(file.files || []); file.value = '';
        if (!files.length) return;
        runUploads(files, cat.value, q);
      });
    } else {
      view.appendChild(el('p', '網站上顯示的活動照片（唯讀）。', 'hint'));
    }
    var holder = el('div'); holder.setAttribute('aria-live', 'polite'); view.appendChild(holder);
    holder.appendChild(el('p', '載入中…', 'msgline'));
    function load() {
      loadList('photos').then(function (d) {
        if (tok !== renderToken) return;
        if (!d.ok) return failBox(holder, d, load);
        holder.textContent = '';
        var items = d.items || [];
        if (!items.length) { holder.appendChild(el('p', '還沒有照片。' + (isAdmin ? '按上方「選擇照片上傳」。' : ''), 'empty')); return; }
        var ul = el('ul', null, 'grid');
        items.forEach(function (p, i) {
          var li = el('li', null, 'pcard' + (p.visible ? '' : ' hidden'));
          var img = el('img'); img.src = p.url; img.alt = p.title; img.loading = 'lazy'; li.appendChild(img);
          var t = el('div', null, 't');
          t.appendChild(el('span', CAT_NAME[p.category] || p.category, 'tag'));
          if (!p.visible) t.appendChild(el('span', '隱藏', 'tag off'));
          t.appendChild(document.createTextNode(p.title));
          li.appendChild(t);
          if (isAdmin) {
            var acts = el('div', null, 'acts');
            var l = btn('←', 'sm', function () { movePhoto(items, i, -1); }); l.setAttribute('aria-label', '往前移 ' + p.title); l.disabled = i === 0;
            var r = btn('→', 'sm', function () { movePhoto(items, i, 1); }); r.setAttribute('aria-label', '往後移 ' + p.title); r.disabled = i === items.length - 1;
            acts.appendChild(l); acts.appendChild(r);
            acts.appendChild(btn('編輯', 'sm', function () { photoForm(p); }));
            acts.appendChild(btn('刪除', 'sm danger', function () { doDelete('photos', p.id, p.title, load); }));
            li.appendChild(acts);
          }
          ul.appendChild(li);
        });
        holder.appendChild(ul);
      });
    }
    function movePhoto(items, i, dir) {
      var ids = items.map(function (x) { return x.id; });
      var j = i + dir; var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
      holder.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      call('content/photos/reorder', 'POST', { ids: ids }).then(function (d) {
        if (d.ok) toast('已調整順序', 'ok'); else toast(errText(d), 'err');
        load();
      });
    }
    load(); photoReload = load;
  }
  function runUploads(files, category, q) {
    var jobs = files.map(function (f) {
      var li = el('li'); var fn = el('span', f.name, 'fn'); var bar = el('span', null, 'bar-p'); var fill = el('i'); bar.appendChild(fill);
      var st = el('span', '等待中'); var retry = btn('重試', 'sm'); retry.hidden = true;
      li.appendChild(fn); li.appendChild(bar); li.appendChild(st); li.appendChild(retry); q.appendChild(li);
      return { f: f, li: li, fill: fill, st: st, retry: retry, key: null };
    });
    var total = jobs.length, finished = 0;
    function fail(j, msg) { j.st.textContent = '失敗：' + msg; j.st.className = 'fail'; j.fill.style.width = '100%'; j.retry.hidden = false; j.retry.disabled = false; }
    function run(j) {
      j.retry.hidden = true; j.st.className = ''; j.fill.style.width = '10%';
      var bad = checkImage(j.f);
      if (bad) { fail(j, bad); j.retry.hidden = true; return Promise.resolve(false); }
      var step = j.key ? Promise.resolve({ ok: true, key: j.key }) : (j.st.textContent = '上傳中…', uploadImage(j.f));
      return step.then(function (d) {
        if (!d.ok) { fail(j, errText(d)); return false; }
        j.key = d.key; j.fill.style.width = '60%'; j.st.textContent = '儲存中…';
        var title = j.f.name.replace(/\.[^.]+$/, '').slice(0, 120) || '未命名';
        return call('content/photos', 'POST', { title: title, category: category, image_key: j.key, description: '', visible: 1 }).then(function (r) {
          if (!r.ok) { fail(j, errText(r)); return false; }
          j.fill.style.width = '100%'; j.st.textContent = '完成'; return true;
        });
      });
    }
    jobs.forEach(function (j) {
      j.retry.addEventListener('click', function () { j.retry.disabled = true; run(j).then(function (ok) { if (ok) { photoReload(); toast('「' + j.f.name + '」上傳完成', 'ok'); } }); });
    });
    // 逐張上傳
    var chain = Promise.resolve(); var okCount = 0;
    jobs.forEach(function (j) {
      chain = chain.then(function () { return run(j); }).then(function (ok) { finished++; if (ok) okCount++; });
    });
    chain.then(function () {
      if (okCount) photoReload();
      if (okCount === total) toast('已上傳 ' + total + ' 張照片，可以再編輯標題', 'ok');
      else toast('完成 ' + okCount + ' / ' + total + ' 張，失敗的可以按「重試」', 'err');
    });
  }
  function photoForm(p) {
    var title = textInput('text', p.title, 120);
    var cat = select(CATS, p.category);
    var desc = el('textarea'); desc.rows = 3; desc.maxLength = 300; desc.value = p.description || '';
    var visible = checkbox('顯示在網站上', p.visible);
    var img = el('img', null, 'preview'); img.src = p.url; img.alt = p.title;
    formDialog('編輯照片', [
      field('標題（必填，最多 120 字）', title), field('分類', cat),
      field('說明（選填，最多 300 字）', desc), visible
    ], img, function () {
      var b = { title: title.value.trim(), category: cat.value, description: desc.value.trim(), visible: visible.input.checked ? 1 : 0 };
      if (!b.title || b.title.length > 120) return '請填寫標題（1–120 字）';
      if (b.description.length > 300) return '說明太長（上限 300 字）';
      return call('content/photos/' + p.id, 'PATCH', b).then(function (d) {
        if (!d.ok) return errText(d);
        closeDlg(); toast('已儲存', 'ok'); photoReload(); return d;
      });
    });
  }

  // ---------- 網站設定 ----------
  function renderSettings(tok) {
    view.textContent = '';
    var holder = el('div'); view.appendChild(holder);
    holder.appendChild(el('p', '載入中…', 'msgline'));
    function load() {
      call('settings', 'GET').then(function (d) {
        if (tok !== renderToken) return;
        if (!d.ok) return failBox(holder, d, load);
        holder.textContent = '';
        var vals = d.settings || {}; var inputs = {};
        var form = el('form', null, 'form'); form.noValidate = true;
        form.appendChild(el('p', '欄位留空＝清除，網站會改用預設內容。', 'hint'));
        SETTING_GROUPS.forEach(function (g) {
          var fs = el('fieldset'); fs.appendChild(el('legend', g[0]));
          var inner = el('div', null, 'form-in');
          g[1].forEach(function (f) {
            if (f[3] === 'checkbox') {
              var cb = checkbox(f[1], vals[f[0]] === '1'); cb.input.disabled = !isAdmin; inputs[f[0]] = cb.input;
              inner.appendChild(cb); inner.appendChild(el('p', f[2], 'hint')); return;
            }
            var i = textInput(f[3], vals[f[0]] || '', f[0].indexOf('link_') === 0 ? 300 : 200); i.disabled = !isAdmin; inputs[f[0]] = i;
            if (f[3] === 'email') i.autocomplete = 'off';
            inner.appendChild(field(f[1], i, f[2]));
          });
          if (g[0] === '首頁數字') inner.appendChild(el('p', vals.stats_updated_at ? '統計最後更新日：' + vals.stats_updated_at + '（修改學校名單或上面的數字時，系統會自動更新）' : '統計最後更新日：尚未記錄（修改學校名單或上面的數字時，系統會自動記錄）', 'hint'));
          fs.appendChild(inner); form.appendChild(fs);
        });
        var err = el('p', '', 'err'); err.setAttribute('role', 'alert'); form.appendChild(err);
        if (isAdmin) {
          var acts = el('div', null, 'form-acts'); var save = el('button', '儲存設定', 'primary'); save.type = 'submit'; acts.appendChild(save); form.appendChild(acts);
          form.addEventListener('submit', function (e) {
            e.preventDefault(); err.textContent = '';
            var body = {}, bad = '';
            Object.keys(inputs).forEach(function (k) {
              if (inputs[k].type === 'checkbox') { body[k] = inputs[k].checked ? '1' : '0'; return; }
              var v = inputs[k].value.trim(); body[k] = v;
              if (v.length > (k.indexOf('link_') === 0 ? 300 : 200)) bad = k.indexOf('link_') === 0 ? '連結最多 300 字' : '每個欄位最多 200 字';
              if (k.indexOf('link_') === 0 && v && !/^https:\/\/\S+$/i.test(v)) bad = 'CAD／程式碼連結要以 https:// 開頭（或留空）';
              if (k.indexOf('social_') === 0 && !checkUrl(v)) bad = '社群網址要以 http:// 或 https:// 開頭（或留空）';
              if (k === 'contact_email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad = '聯絡 Email 格式不正確';
            });
            if (bad) { err.textContent = bad; toast(bad, 'err'); return; }
            withBusy(save, function () {
              return call('settings', 'PUT', { settings: body }).then(function (r) {
                if (r.ok) toast('已儲存', 'ok'); else { err.textContent = errText(r); toast(errText(r), 'err'); }
              });
            });
          });
        }
        holder.appendChild(form);
      });
    }
    load();
  }

  // ---------- 合作學校／隊員名單／機器人規格（同一種「簡單清單」：新增、編輯、刪除、上移下移） ----------
  var LISTS = {
    schools: {
      add: '新增學校', dlgAdd: '新增學校', dlgEdit: '編輯學校', empty: '還沒有學校。',
      hint: '網站上的「合作學校數」會自動等於這裡的學校數量；名單是空的時候，才使用「網站設定」裡填的數字。',
      fields: [['name', '學校名稱（必填，最多 60 字）', 60, 'text']],
      main: function (r) { return r.name; }, meta: function () { return ''; }
    },
    members: {
      add: '新增隊員', dlgAdd: '新增隊員', dlgEdit: '編輯隊員', empty: '還沒有隊員。',
      hint: '名單預設不公開。要公開時，請到「網站設定」勾選「公開隊員名單」。只填姓名與職稱，請先確認隊員同意公開。',
      fields: [['name', '姓名（必填，最多 40 字）', 40, 'text'], ['title', '職稱（必填，最多 40 字，例如「隊長」「機構組組員」）', 40, 'text']],
      main: function (r) { return r.name; }, meta: function (r) { return r.title; }
    },
    specs: {
      add: '新增規格', dlgAdd: '新增規格', dlgEdit: '編輯規格', empty: '還沒有規格。',
      hint: '會顯示在「機器人」頁的規格表。完全沒有規格時，機器人頁會用預設內容。',
      fields: [['label', '規格名稱（必填，最多 40 字，例如「重量」）', 40, 'text'], ['value', '規格內容（必填，最多 120 字，例如「53.5 公斤」）', 120, 'text']],
      main: function (r) { return r.label; }, meta: function (r) { return r.value; }
    }
  };
  var listReload = {};
  function renderSimple(kind, tok) {
    var cfg = LISTS[kind];
    var holder = sectionShell(kind, cfg.add, function () { simpleForm(kind, null); }, cfg.hint);
    function load() {
      loadList(kind).then(function (d) {
        if (tok !== renderToken) return;
        if (!d.ok) return failBox(holder, d, load);
        holder.textContent = '';
        var items = d.items || [];
        if (kind === 'schools') holder.appendChild(el('p', '目前共 ' + items.length + ' 所。', 'hint'));
        if (!items.length) { holder.appendChild(el('p', cfg.empty + (isAdmin ? '按「' + cfg.add + '」開始。' : ''), 'empty')); return; }
        var ul = el('ul', null, 'items');
        items.forEach(function (r, i) {
          var li = el('li', null, 'item'); var main = el('div', null, 'main');
          main.appendChild(el('div', cfg.main(r), 't'));
          var m = cfg.meta(r); if (m) main.appendChild(el('div', m, 'meta'));
          li.appendChild(main);
          var extra = [];
          if (isAdmin) {
            var up = btn('↑ 上移', 'sm', function () { moveSimple(kind, items, i, -1, load); }); up.setAttribute('aria-label', '上移 ' + cfg.main(r)); up.disabled = i === 0;
            var down = btn('↓ 下移', 'sm', function () { moveSimple(kind, items, i, 1, load); }); down.setAttribute('aria-label', '下移 ' + cfg.main(r)); down.disabled = i === items.length - 1;
            extra = [up, down];
          }
          rowActions(li, function () { simpleForm(kind, r); }, function () { doDelete(kind, r.id, cfg.main(r), load); }, extra);
          ul.appendChild(li);
        });
        holder.appendChild(ul);
      });
    }
    load(); listReload[kind] = load;
  }
  function moveSimple(kind, items, i, dir, reload) {
    var ids = items.map(function (x) { return x.id; });
    var j = i + dir; var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    view.querySelectorAll('.items button').forEach(function (b) { b.disabled = true; });
    call('content/' + kind + '/reorder', 'POST', { ids: ids }).then(function (d) {
      if (d.ok) toast('已調整順序', 'ok'); else toast(errText(d), 'err');
      reload();
    });
  }
  function simpleForm(kind, r) {
    var cfg = LISTS[kind], inputs = {};
    var fields = cfg.fields.map(function (f) {
      var i = textInput(f[3], r && r[f[0]], f[2]); inputs[f[0]] = i; return field(f[1], i);
    });
    formDialog(r ? cfg.dlgEdit : cfg.dlgAdd, fields, null, function () {
      var b = {};
      for (var n = 0; n < cfg.fields.length; n++) {
        var f = cfg.fields[n], v = inputs[f[0]].value.trim();
        if (!v || v.length > f[2]) return '請填寫「' + f[1].split('（')[0] + '」（1–' + f[2] + ' 字）';
        b[f[0]] = v;
      }
      return call('content/' + kind + (r ? '/' + r.id : ''), r ? 'PATCH' : 'POST', b).then(function (d) {
        if (!d.ok) return errText(d);
        closeDlg(); toast('已儲存', 'ok'); listReload[kind](); return d;
      });
    });
  }

  // ---------- 分頁 ----------
  var RENDER = { news: renderNews, sponsors: renderSponsors, photos: renderPhotos, settings: renderSettings,
    schools: function (t) { renderSimple('schools', t); }, members: function (t) { renderSimple('members', t); }, specs: function (t) { renderSimple('specs', t); } };
  function show(id, focusTab) {
    current = id; renderToken++;
    Array.prototype.forEach.call(tabsEl.children, function (b) {
      var on = b.getAttribute('data-tab') === id;
      b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
      if (on && focusTab) b.focus();
    });
    view.setAttribute('role', 'tabpanel');
    view.setAttribute('aria-labelledby', 'tab-' + id);
    RENDER[id](renderToken);
  }
  TABS.forEach(function (t) {
    var b = el('button', t[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.id = 'tab-' + t[0]; b.setAttribute('data-tab', t[0]);
    b.addEventListener('click', function () { show(t[0]); });
    b.addEventListener('keydown', function (e) {
      var i = TABS.findIndex(function (x) { return x[0] === current; }), n = i;
      if (e.key === 'ArrowRight') n = (i + 1) % TABS.length; else if (e.key === 'ArrowLeft') n = (i + TABS.length - 1) % TABS.length;
      else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = TABS.length - 1; else return;
      e.preventDefault(); show(TABS[n][0], true);
    });
    tabsEl.appendChild(b);
  });

  S.meP.then(function (ok) {
    if (!ok) { view.appendChild(el('p', '沒有權限或尚未登入', 'msgline err')); tabsEl.hidden = true; return; }
    isAdmin = S.getRole() === 'admin';
    if (!isAdmin) document.getElementById('viewerNote').hidden = false;
    show('news');
  });
})();
