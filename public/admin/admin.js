// 後台前端：所有「使用者輸入的內容」一律用 textContent 顯示，不用 innerHTML（防 XSS）。
(function () {
  'use strict';
  var PAGE = document.body.getAttribute('data-page');
  var NAV = [['index', '總覽'], ['donations', '捐款回報'], ['inquiries', '贊助洽詢'], ['contacts', '聯絡表單'], ['content', '網站內容'], ['articles', '文章']];
  var STATUS = {
    pending: '待確認', confirmed: '已確認', rejected: '已退回',
    new: '新進', contacted: '已聯絡', closed: '已結案', done: '已處理'
  };
  /* 募資計畫四級；資料庫代碼見 migrations/0003_tiers_v2.sql */
  var TIER = { partner: '合作夥伴（1 萬以下）', silver: '白銀（1～9.9 萬）', platinum: '柏金（10～20 萬）', chief: '首席（20 萬以上）', undecided: '還沒決定／其他' };
  var CAT = { join: '加入我們', sponsor: '贊助', media: '媒體', other: '其他' };
  // 每頁設定：API 路徑、狀態選項、欄位（key、標題、顯示函式）
  var yn = function (v) { return v ? '是' : '否'; };
  var dt = function (v) { return v ? String(v).slice(0, 16).replace('T', ' ') : ''; };
  var CFG = {
    donations: {
      api: 'donation-reports', statuses: ['pending', 'confirmed', 'rejected'],
      cols: [
        ['created_at', '填寫時間', dt], ['name', '姓名'], ['amount', '金額', function (v) { return 'NT$ ' + v; }],
        ['transfer_date', '匯款日'], ['last5', '後五碼'], ['email', 'Email'],
        ['anonymous', '匿名', yn],
        ['receipt_title', '收據抬頭', function (v, r) { return r.need_receipt ? v || '' : '不需要'; }],
        ['public_thanks', '公開致謝', yn]
      ]
    },
    inquiries: {
      api: 'sponsor-inquiries', statuses: ['new', 'contacted', 'closed'],
      cols: [
        ['created_at', '填寫時間', dt], ['company', '公司'], ['tax_id', '統編'], ['contact_name', '聯絡人'],
        ['email', 'Email'], ['phone', '電話'], ['tier', '方案', function (v) { return TIER[v] || v; }],
        ['message', '訊息', null, 'msg']
      ]
    },
    contacts: {
      api: 'contacts', statuses: ['new', 'done'],
      cols: [
        ['created_at', '填寫時間', dt], ['name', '姓名'], ['email', 'Email'],
        ['category', '類別', function (v) { return CAT[v] || v; }], ['message', '訊息', null, 'msg']
      ]
    }
  };

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function api(path, opts) {
    opts = opts || {};
    opts.credentials = 'same-origin';
    return fetch('/api/admin/' + path, opts).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: '伺服器回應異常' }; }).then(function (d) {
        d.httpStatus = r.status; return d;
      });
    });
  }

  // ---- 共用頁首 ----
  var nav = document.querySelector('.nav');
  NAV.forEach(function (n) {
    var a = el('a', n[1]); a.href = '/admin/' + (n[0] === 'index' ? '' : n[0] + '.html');
    if (n[0] === PAGE) a.setAttribute('aria-current', 'page');
    nav.appendChild(a);
  });
  var role = 'viewer';
  var meP = api('me').then(function (d) {
    var who = document.getElementById('who');
    if (!d.ok) { who.textContent = d.httpStatus === 403 ? '沒有權限' : '請先登入'; return false; }
    role = d.role;
    who.textContent = d.email + ' ';
    who.appendChild(el('span', d.role === 'admin' ? '可編輯' : '唯讀', 'badge ' + d.role));
    if (d.media === false && (PAGE === 'content' || PAGE === 'articles')) {
      var wrapEl = document.querySelector('main.wrap');
      if (wrapEl) {
        var note = el('p', '圖片儲存（R2）還沒啟用：文字內容可以先填寫並儲存，上傳圖片會暫時失敗，等啟用後再補圖片就好。', 'media-note');
        note.setAttribute('role', 'status');
        wrapEl.insertBefore(note, wrapEl.firstChild);
      }
    }
    return true;
  });

  // ---- 網站內容頁（由 content.js 接手） ----
  if (PAGE === 'content' || PAGE === 'articles') {  // articles 由 articles.js 接手
    window.AdminShell = { el: el, api: api, meP: meP, getRole: function () { return role; } };
    return;
  }

  // ---- 總覽 ----
  if (PAGE === 'index') {
    meP.then(function (ok) {
      if (!ok) return;
      api('summary').then(function (d) {
        var box = document.getElementById('cards');
        if (!d.ok) { box.appendChild(el('p', d.error || '載入失敗', 'msgline err')); return; }
        var s = d.summary;
        [['donations', '捐款回報', 'donation-reports', 'pending', '待確認'],
         ['inquiries', '贊助洽詢', 'sponsor-inquiries', 'new', '新進'],
         ['contacts', '聯絡表單', 'contacts', 'new', '新進']].forEach(function (c) {
          var card = el('div', null, 'card glass');
          card.appendChild(el('h2', c[1]));
          card.appendChild(el('div', String(s[c[2]][c[3]]), 'big'));
          card.appendChild(el('div', c[4] + '件數'));
          var ul = el('ul');
          CFG[c[0]].statuses.forEach(function (st) { ul.appendChild(el('li', STATUS[st] + '：' + s[c[2]][st])); });
          card.appendChild(ul);
          var a = el('a', '前往查看', 'btn primary'); a.href = '/admin/' + c[0] + '.html';
          card.appendChild(a);
          box.appendChild(card);
        });
        var t = el('div', null, 'card glass');
        t.appendChild(el('h2', '已確認捐款總額'));
        t.appendChild(el('div', 'NT$ ' + s.confirmedAmount, 'big'));
        box.appendChild(t);
      });
    });
    return;
  }

  // ---- 列表頁 ----
  var cfg = CFG[PAGE];
  var state = { page: 1, status: '', q: '' };
  var statusSel = document.getElementById('status');
  var qIn = document.getElementById('q');
  var msg = document.getElementById('msg');
  var thead = document.querySelector('#tbl thead');
  var tbody = document.querySelector('#tbl tbody');
  function say(t, kind) { msg.textContent = t || ''; msg.className = 'msgline' + (kind ? ' ' + kind : ''); }

  var o = el('option', '全部狀態'); o.value = ''; statusSel.appendChild(o);
  cfg.statuses.forEach(function (s) { var x = el('option', STATUS[s]); x.value = s; statusSel.appendChild(x); });

  var htr = el('tr');
  cfg.cols.forEach(function (c) { htr.appendChild(el('th', c[1])); });
  htr.appendChild(el('th', '狀態')); htr.appendChild(el('th', '備註'));
  thead.appendChild(htr);

  function qs() {
    var p = new URLSearchParams();
    if (state.status) p.set('status', state.status);
    if (state.q) p.set('q', state.q);
    return p;
  }
  document.getElementById('csv').addEventListener('click', function (e) {
    e.preventDefault();
    location.href = '/api/admin/' + cfg.api + '.csv?' + qs().toString();
  });

  function patch(id, body, done) {
    api(cfg.api + '/' + id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (d) {
      if (d.ok) say('已儲存', 'ok'); else say(d.error || '儲存失敗', 'err');
      if (done) done(d.ok);
    });
  }

  function row(r) {
    var tr = el('tr');
    cfg.cols.forEach(function (c) {
      var v = r[c[0]];
      var td = el('td', c[2] ? c[2](v, r) : (v === null || v === undefined ? '' : String(v)), c[3]);
      td.setAttribute('data-label', c[1]);
      tr.appendChild(td);
    });
    var tdS = el('td'); tdS.setAttribute('data-label', '狀態');
    var sel = el('select'); sel.setAttribute('aria-label', '變更狀態');
    cfg.statuses.forEach(function (s) { var x = el('option', STATUS[s]); x.value = s; if (s === r.status) x.selected = true; sel.appendChild(x); });
    sel.disabled = role !== 'admin';
    sel.addEventListener('change', function () {
      var prev = r.status;
      patch(r.id, { status: sel.value }, function (ok) { if (ok) r.status = sel.value; else sel.value = prev; });
    });
    tdS.appendChild(sel); tr.appendChild(tdS);
    var tdN = el('td'); tdN.setAttribute('data-label', '備註');
    var note = el('input', null, 'note'); note.type = 'text'; note.maxLength = 500; note.value = r.note || '';
    note.setAttribute('aria-label', '備註'); note.disabled = role !== 'admin';
    note.addEventListener('change', function () { patch(r.id, { note: note.value }); });
    tdN.appendChild(note); tr.appendChild(tdN);
    return tr;
  }

  function load() {
    say('載入中…');
    var p = qs(); p.set('page', state.page);
    api(cfg.api + '?' + p.toString()).then(function (d) {
      tbody.textContent = '';
      if (!d.ok) { say(d.httpStatus === 401 || d.httpStatus === 403 ? '沒有權限或尚未登入' : (d.error || '載入失敗'), 'err'); return; }
      say('');
      if (!d.items.length) {
        var tr = el('tr'), td = el('td', '沒有符合的資料', 'empty'); td.colSpan = cfg.cols.length + 2;
        tr.appendChild(td); tbody.appendChild(tr);
      }
      d.items.forEach(function (r) { tbody.appendChild(row(r)); });
      var pages = Math.max(1, Math.ceil(d.total / d.pageSize));
      document.getElementById('pageinfo').textContent = '第 ' + d.page + ' / ' + pages + ' 頁（共 ' + d.total + ' 筆）';
      document.getElementById('prev').disabled = d.page <= 1;
      document.getElementById('next').disabled = d.page >= pages;
    });
  }

  document.getElementById('go').addEventListener('click', function () {
    state.status = statusSel.value; state.q = qIn.value.trim(); state.page = 1; load();
  });
  qIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') document.getElementById('go').click(); });
  statusSel.addEventListener('change', function () { document.getElementById('go').click(); });
  document.getElementById('prev').addEventListener('click', function () { state.page--; load(); });
  document.getElementById('next').addEventListener('click', function () { state.page++; load(); });
  meP.then(function (ok) { if (ok) load(); else say('沒有權限或尚未登入', 'err'); });
})();
