/* content.js：公開網站讀取後台內容（GET /api/content），讀不到就退回 data.js 預設。
   - 請在 <head> 以一般（非 defer）script 載入，且要放在 site.js／home.js／photos.js 之前。
   - window.GLContent = { ready: Promise<data>, data, apply(), safeUrl() }
       ready：第一版內容準備好時 resolve（有 24 小時內的快取就立刻；沒有就等 API 回應，最多約 0.8 秒）。
       data ：目前合併後的內容（news / sponsors / gallery / photos / settings ＋ data.js 其餘欄位）。
     之後 API 回來內容有變，會觸發 document 的 'gl:content' 事件（detail = data），各頁請重新渲染。
   - 合併規則：news／sponsors／photos 若 API 回「ok===true 且為陣列」就取代預設（空陣列也取代＝後台刪光了）；
     settings 逐 key 覆蓋。API 失敗（離線、404、回 HTML、逾時）就維持 data.js 預設。
   - 外部來的字串只用 textContent／setAttribute；連結只接受 http(s)、站內路徑、mailto。 */
(function () {
  'use strict';
  var KEY = 'gl-content-v2', MAX_AGE = 24 * 3600 * 1000, TIMEOUT = 3000, FIRST_WAIT = 800;
  var doc = document;
  var TIER = { chief: 4, platinum: 3, silver: 2, partner: 1 };
  var SETTING_KEYS = ['contact_email', 'member_count', 'stat_schools', 'stat_students', 'stat_hours',
    'social_instagram', 'social_facebook', 'social_github', 'social_youtube',
    'bank_name', 'bank_code', 'bank_account', 'bank_holder', 'link_onshape', 'link_github', 'members_public', 'stats_updated_at'];
  var SOCIAL_MAP = { instagram: 'social_instagram', facebook: 'social_facebook', github: 'social_github', youtube: 'social_youtube', email: 'contact_email' };

  var api = null;          // 目前採用的 API 內容（快取或剛抓到的）
  var lastSig = null;      // 上一次交給頁面的內容簽章
  var cached = null, merged = null, mergedFor = null;

  /* ---------- 小工具 ---------- */
  function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
  // 只接受 http(s) 或站內路徑（/media/…、img/…），不接受 javascript:、data:、// 開頭
  function safeUrl(u, opts) {
    u = str(u).trim();
    if (!u || /[\u0000-\u001f\s]/.test(u)) return '';
    if (/^https?:\/\/[^\s]+$/i.test(u)) return u;
    if (opts && opts.http) return '';
    if (/^\/(?!\/)[^\s]*$/.test(u)) return u;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u) && u.indexOf('//') !== 0) return u;
    return '';
  }
  function safeEmail(v) { v = str(v).trim(); return /^[^\s@<>"'()]+@[^\s@<>"'()]+\.[^\s@<>"'()]+$/.test(v) ? v : ''; }
  function objs(a) { return a.filter(function (x) { return x && typeof x === 'object'; }); }

  function readCache() {
    try { localStorage.removeItem('gl-content-v1'); } catch (e) { /* 忽略 */ }
    try {
      var r = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (r && typeof r.t === 'number' && Date.now() - r.t >= 0 && Date.now() - r.t <= MAX_AGE && r.data && r.data.ok === true) return r.data;
    } catch (e) { /* 無痕模式或被封鎖：略過 */ }
    return null;
  }
  function writeCache(d) { try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), data: d })); } catch (e) { /* 忽略 */ } }

  /* ---------- 合併 ---------- */
  function defaults() { return window.GammalandDefaultData || {}; }
  function defaultSettings(D) {
    var s = {}, soc = (D.teamInfo && D.teamInfo.socialLinks) || {};
    if (soc.email) s.contact_email = soc.email;
    if (soc.instagram) s.social_instagram = soc.instagram;
    if (soc.facebook) s.social_facebook = soc.facebook;
    if (soc.youtube) s.social_youtube = soc.youtube;
    if (soc.github) s.social_github = soc.github;
    return s;
  }
  function sortDefaultSponsors(list) {
    function has(s) { return typeof s.amount === 'number' && isFinite(s.amount); }
    return list.slice().sort(function (a, b) {
      if (has(a) && has(b) && a.amount !== b.amount) return b.amount - a.amount;
      if (has(a) !== has(b)) return has(a) ? -1 : 1;
      var t = (TIER[b.tier] || 0) - (TIER[a.tier] || 0);
      if (t) return t;
      return str(a.name).localeCompare(str(b.name), 'zh-Hant');
    });
  }
  function build() {
    var D = defaults(), out = {}, k;
    for (k in D) if (Object.prototype.hasOwnProperty.call(D, k)) out[k] = D[k];
    out.news = objs(D.news || []).slice().sort(function (a, b) { return str(b.date).localeCompare(str(a.date)); });
    out.sponsors = sortDefaultSponsors(objs(D.sponsors || []));
    out.gallery = objs(D.gallery || []);
    out.settings = defaultSettings(D);
    out.fromApi = false;
    if (api && api.ok === true) {
      out.fromApi = true;
      if (Array.isArray(api.news)) {
        out.news = objs(api.news).map(function (n) {
          return { id: n.id, title: str(n.title), date: str(n.date), summary: str(n.summary), content: str(n.content), pinned: !!n.pinned };
        });
      }
      if (Array.isArray(api.sponsors)) {
        out.sponsors = objs(api.sponsors).map(function (s) {
          var amt = (typeof s.amount === 'number' && isFinite(s.amount)) ? s.amount : undefined;
          return { id: s.id, name: str(s.name), logo: safeUrl(s.logo), url: safeUrl(s.url, { http: true }), tier: str(s.tier) || 'undecided', amount: amt };
        }).filter(function (s) { return s.name; });
      }
      if (Array.isArray(api.photos)) {
        out.gallery = objs(api.photos).map(function (p) {
          return { id: p.id, title: str(p.title), category: str(p.category), url: safeUrl(p.url), description: str(p.description) };
        }).filter(function (p) { return p.url; });
      }
      if (api.settings && typeof api.settings === 'object') {
        SETTING_KEYS.forEach(function (key) {
          var v = api.settings[key];
          if (typeof v === 'string' && v.trim()) out.settings[key] = v.trim();
        });
      }
    }
    // 合作學校名單：有資料就用名單筆數當「合作學校數」；沒有就用 stat_schools（或 data.js）後備值
    out.schools = [];
    out.members = [];
    if (out.fromApi) {
      if (Array.isArray(api.schools)) out.schools = objs(api.schools).map(function (x) { return { id: x.id, name: str(x.name).trim() }; }).filter(function (x) { return x.name; });
      if (out.settings.members_public === '1' && Array.isArray(api.members)) {
        out.members = objs(api.members).map(function (x) { return { id: x.id, name: str(x.name).trim(), title: str(x.title).trim() }; }).filter(function (x) { return x.name; });
      }
    }
    if (out.schools.length) out.settings.stat_schools = String(out.schools.length);
    // 機器人規格表與連結：規格取後台資料（沒有就用 data.js）；CAD／程式碼連結只用後台設定（只收 https）
    var rs = {}, R = D.robotSpecs || {};
    for (k in R) if (Object.prototype.hasOwnProperty.call(R, k)) rs[k] = R[k];
    if (out.fromApi && Array.isArray(api.specs)) {
      var rows = objs(api.specs).map(function (x) { return { label: str(x.label).trim(), value: str(x.value).trim() }; }).filter(function (x) { return x.label && x.value; });
      if (rows.length) rs.details = rows;
    }
    function httpsOnly(v) { v = safeUrl(v, { http: true }); return /^https:\/\//i.test(v) ? v : ''; }
    rs.cadLink = httpsOnly(out.settings.link_onshape);
    rs.codeLink = httpsOnly(out.settings.link_github);
    out.robotSpecs = rs;
    out.photos = out.gallery;
    return out;
  }
  var ver = 0, mergedVer = -1;
  function getData() {
    var D = defaults();
    if (!merged || mergedFor !== D || mergedVer !== ver) { merged = build(); mergedFor = D; mergedVer = ver; }
    return merged;
  }
  function sig() { try { return JSON.stringify(getData()); } catch (e) { return String(Date.now()); } }

  /* ---------- 套用設定到頁面（data-setting／data-setting-href／data-social） ---------- */
  function keepOrig(n) {
    if (!n._glOrig) {
      n._glOrig = { kids: Array.prototype.slice.call(n.childNodes).map(function (c) { return c.cloneNode(true); }), count: n.getAttribute('data-count'), suffix: n.getAttribute('data-suffix') };
    }
  }
  function restoreText(n) {
    if (!n._glOrig || !n._glSet) return;
    while (n.firstChild) n.removeChild(n.firstChild);
    n._glOrig.kids.forEach(function (c) { n.appendChild(c.cloneNode(true)); });
    if (n._glOrig.count == null) n.removeAttribute('data-count'); else n.setAttribute('data-count', n._glOrig.count);
    if (n._glOrig.suffix == null) n.removeAttribute('data-suffix'); else n.setAttribute('data-suffix', n._glOrig.suffix);
    n._glSet = false;
  }
  function setHref(a, v) {
    if (!a._glHref) a._glHref = { href: a.getAttribute('href') };
    if (v) { if (a.getAttribute('href') !== v) a.setAttribute('href', v); a._glHrefSet = true; }
    else if (a._glHrefSet) { if (a._glHref.href == null) a.removeAttribute('href'); else a.setAttribute('href', a._glHref.href); a._glHrefSet = false; }
  }
  function hrefFor(key, settings) {
    var v = settings[key];
    if (key === 'contact_email') { var m = safeEmail(v); return m ? 'mailto:' + m : ''; }
    return safeUrl(v, { http: true });
  }
  function apply(root) {
    var s = getData().settings || {};
    root = root || doc;
    Array.prototype.forEach.call(root.querySelectorAll('[data-setting]'), function (n) {
      var key = n.getAttribute('data-setting'), v = s[key];
      if (key === 'contact_email') v = safeEmail(v);
      keepOrig(n);
      if (typeof v === 'string' && v) {
        if (n.textContent !== v || !n._glSet) n.textContent = v;
        if (n.hasAttribute('data-count') || (n._glOrig && n._glOrig.count != null)) {
          var m = /^(\d+)(\D*)$/.exec(v);
          if (m) { n.setAttribute('data-count', m[1]); n.setAttribute('data-suffix', m[2]); } else n.removeAttribute('data-count');
        }
        n._glSet = true;
      } else restoreText(n);
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-setting-href]'), function (a) {
      setHref(a, hrefFor(a.getAttribute('data-setting-href'), s));
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-social]'), function (a) {
      var k = a.getAttribute('data-social'), key = SOCIAL_MAP[k];
      if (!key) return;
      var h = hrefFor(key, s);
      setHref(a, h);
      if (k === 'email' && a.hasAttribute('data-text')) {
        keepOrig(a);
        var em = safeEmail(s.contact_email);
        if (em) { a.textContent = em; a._glSet = true; } else restoreText(a);
      }
    });
    renderLists(root);
  }

  /* ---------- 名單與「統計至」日期（data-gl-schools／data-gl-members／data-gl-stats-updated） ---------- */
  // 容器裡的 [data-gl-list]（ul）填入名單；沒有資料就把容器 hidden。只用 textContent。
  function fillList(box, items, text) {
    var sg = JSON.stringify(items);
    if (box._glSig !== sg) {
      box._glSig = sg;
      var ul = box.querySelector('[data-gl-list]');
      if (ul) {
        while (ul.firstChild) ul.removeChild(ul.firstChild);
        items.forEach(function (it) {
          var li = doc.createElement('li');
          var a = doc.createElement('span'); a.className = 'gl-p-name'; a.textContent = it.name; li.appendChild(a);
          if (it.title) { var b = doc.createElement('span'); b.className = 'gl-p-title'; b.textContent = it.title; li.appendChild(b); }
          ul.appendChild(li);
        });
      }
    }
    var cnt = box.querySelector('[data-gl-count]');
    if (cnt) cnt.textContent = text || '';
    box.hidden = !items.length;
  }
  function renderLists(root) {
    var d = getData();
    root = root || doc;
    Array.prototype.forEach.call(root.querySelectorAll('[data-gl-schools]'), function (b) { fillList(b, d.schools || [], '（共 ' + (d.schools || []).length + ' 所）'); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-gl-members]'), function (b) { fillList(b, d.members || [], ''); });
    var u = (d.settings && d.settings.stats_updated_at) || '';
    var okDate = /^\d{4}-\d{2}-\d{2}$/.test(u);
    Array.prototype.forEach.call(root.querySelectorAll('[data-gl-stats-updated]'), function (n) {
      n.textContent = okDate ? '統計至 ' + u : ''; n.hidden = !okDate;
    });
  }

  /* ---------- 通知與就緒 ---------- */
  var GL = window.GLContent = { data: null, apply: apply, safeUrl: safeUrl };
  Object.defineProperty(GL, 'data', { enumerable: true, get: function () { return getData(); } });

  var resolveReady, readyDone = false, domReady = false, fetchSettled = false, haveFirst = false;
  GL.ready = new Promise(function (res) { resolveReady = res; });
  function finishReady() {
    if (readyDone || !domReady) return;
    readyDone = true; lastSig = sig(); apply(); resolveReady(getData());
  }
  function onDom() {
    domReady = true;
    if (haveFirst || fetchSettled) finishReady();
    else setTimeout(finishReady, FIRST_WAIT);
  }
  function notify() {
    if (!readyDone) return;               // ready 還沒發出：第一版內容會直接含最新資料
    var s = sig();
    if (s === lastSig) return;
    lastSig = s; apply();
    try { doc.dispatchEvent(new CustomEvent('gl:content', { detail: getData() })); } catch (e) { /* 舊瀏覽器忽略 */ }
  }
  function setApi(v) { api = v; ver++; }

  cached = readCache();
  if (cached) { setApi(cached); haveFirst = true; }

  // data.js 在頁面底部才載入，所以等 DOM 完成再合併
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', onDom); else onDom();

  function fetchContent() {
    if (typeof fetch !== 'function') { fetchSettled = true; finishReady(); return; }
    var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT);
    var opts = { credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (ctl) opts.signal = ctl.signal;
    fetch('/api/content', opts).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }).then(function (t) {
      var d = JSON.parse(t);                // 回 HTML 時這裡會丟錯，退回預設
      if (!d || d.ok !== true) throw new Error('bad payload');
      writeCache(d);
      setApi(d);
    }).catch(function () { /* 失敗：維持快取或 data.js 預設 */ }).then(function () {
      clearTimeout(timer);
      fetchSettled = true;
      if (!readyDone) finishReady(); else notify();
    });
  }
  fetchContent();
})();
