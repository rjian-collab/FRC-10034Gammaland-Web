/* articles.js：文章列表（articles.html）與首頁「最新文章」。資料來自 GET /api/articles。
   文字一律用 textContent，不用 innerHTML。window.GLArticles 提供 fetchList、card、formatDate 給其他頁用。 */
(function () {
  'use strict';
  var doc = document;
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  /** 日期顯示成台灣時間的 2026/12/25；壞資料回空字串。 */
  function formatDate(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) return '';
    var t = new Date(d.getTime() + 8 * 3600 * 1000).toISOString();
    return t.slice(0, 4) + '/' + t.slice(5, 7) + '/' + t.slice(8, 10);
  }
  function isoDay(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }
  // 只接受站內 /media/ 圖片（API 回傳的 cover），其他一律不顯示
  function safeCover(u) { return typeof u === 'string' && /^\/media\/[A-Za-z0-9/_.-]+$/.test(u) && u.indexOf('..') < 0 ? u : ''; }
  function slugOk(s) { return typeof s === 'string' && /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(s); }

  function fetchList(limit) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : null;
    return fetch('/api/articles?limit=' + (limit || 50), { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); })
      .then(function (d) {
        if (timer) clearTimeout(timer);
        if (!d || d.ok !== true || !Array.isArray(d.articles)) throw new Error('bad payload');
        return d.articles.filter(function (a) { return a && slugOk(a.slug) && typeof a.title === 'string'; });
      }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  /** 一張文章卡片：封面（可無）、日期、標題、摘要。 */
  function card(a, delay) {
    var link = el('a', 'glass art-card reveal in');
    link.href = 'article.html?s=' + encodeURIComponent(a.slug);
    if (delay) link.style.setProperty('--d', delay + 'ms');
    var cover = safeCover(a.cover);
    var fig = el('span', 'art-cover' + (cover ? '' : ' art-cover-ph'));
    if (cover) { var im = el('img'); im.src = cover; im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; fig.appendChild(im); }
    else fig.setAttribute('aria-hidden', 'true');
    link.appendChild(fig);
    var body = el('span', 'art-body');
    var date = formatDate(a.published_at);
    if (date) { var t = el('time', 'art-date', date); t.setAttribute('datetime', isoDay(a.published_at)); body.appendChild(t); }
    body.appendChild(el('strong', 'art-title', a.title));
    if (a.summary) body.appendChild(el('span', 'art-sum', a.summary));
    body.appendChild(el('span', 'art-more', '閱讀全文'));
    link.appendChild(body);
    return link;
  }

  window.GLArticles = { fetchList: fetchList, card: card, formatDate: formatDate, isoDay: isoDay, safeCover: safeCover, slugOk: slugOk };

  /* ---------- articles.html：完整列表 ---------- */
  var list = doc.getElementById('art-list');
  if (list) {
    var status = doc.getElementById('art-status');
    list.setAttribute('aria-busy', 'true');
    fetchList(50).then(function (items) {
      list.textContent = ''; list.removeAttribute('aria-busy');
      if (!items.length) {
        list.appendChild(el('p', 'glass pad art-empty', '目前還沒有文章。隊伍正在整理技術分享、比賽心得與活動紀錄，很快就會陸續發佈，歡迎之後再來看看。'));
        return;
      }
      items.forEach(function (a, i) { list.appendChild(card(a, Math.min(i, 6) * 40)); });
      if (status) status.textContent = '共 ' + items.length + ' 篇文章';
    }, function () {
      list.textContent = ''; list.removeAttribute('aria-busy');
      var box = el('div', 'glass pad art-empty');
      box.appendChild(el('p', null, '文章暫時載入失敗，可能是網路不穩。請稍後重新整理再試一次。'));
      var b = el('button', 'btn btn-secondary', '重新整理'); b.type = 'button';
      b.addEventListener('click', function () { location.reload(); });
      box.appendChild(b); list.appendChild(box);
    });
  }

  /* ---------- 首頁：最新 3 篇，沒有文章（或載入失敗）就整塊隱藏 ---------- */
  var home = doc.getElementById('home-articles');
  if (home) {
    var grid = doc.getElementById('ha-list');
    fetchList(3).then(function (items) {
      if (!items.length || !grid) return;
      grid.textContent = '';
      items.slice(0, 3).forEach(function (a, i) { grid.appendChild(card(a, i * 60)); });
      home.hidden = false;
    }, function () { /* 載入失敗：維持隱藏 */ });
  }
})();
