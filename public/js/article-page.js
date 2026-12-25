/* article-page.js：article.html?s=<slug> 讀取單篇文章並渲染。
   - 內文用 GLMarkdown（js/markdown.js）安全渲染，標題、摘要等一律 textContent。
   - 動態更新 document.title、meta description、og:*、twitter:*、canonical，並注入 JSON-LD（textContent，不是可執行腳本）。
   - 找不到文章：顯示友善訊息，title 改成「找不到文章」，並加 noindex。 */
(function () {
  'use strict';
  var doc = document, SITE = 'https://gammaland.tw', SITE_NAME = 'FRC 10034 Gammaland';
  var GA = window.GLArticles, MD = window.GLMarkdown;
  var box = doc.getElementById('art-view');
  if (!box || !GA || !MD) return;
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function setMeta(kind, key, val) {            // kind：'name' 或 'property'
    var m = doc.querySelector('meta[' + kind + '="' + key + '"]');
    if (!m) { m = doc.createElement('meta'); m.setAttribute(kind, key); doc.head.appendChild(m); }
    m.setAttribute('content', val);
  }
  function setCanonical(href) {
    var l = doc.querySelector('link[rel="canonical"]');
    if (!l) { l = doc.createElement('link'); l.setAttribute('rel', 'canonical'); doc.head.appendChild(l); }
    l.setAttribute('href', href);
  }
  function setSeo(o) {
    doc.title = o.title;
    setMeta('name', 'description', o.description);
    setMeta('property', 'og:title', o.title);
    setMeta('property', 'og:description', o.description);
    setMeta('property', 'og:url', o.url);
    setMeta('property', 'og:image', o.image);
    setMeta('property', 'og:type', o.type);
    setMeta('name', 'twitter:title', o.title);
    setMeta('name', 'twitter:description', o.description);
    setMeta('name', 'twitter:image', o.image);
    setCanonical(o.url);
  }

  function notFound(msg) {
    setSeo({ title: '找不到文章｜' + SITE_NAME, description: '找不到這篇文章，它可能已被移除，或網址有誤。', url: SITE + '/articles', image: SITE + '/logo.jpg', type: 'website' });
    doc.title = '找不到文章';
    setMeta('name', 'robots', 'noindex');
    var h1 = doc.getElementById('art-title'); if (h1) h1.textContent = '找不到文章';
    var meta = doc.getElementById('art-meta'); if (meta) meta.hidden = true;
    box.textContent = '';
    var p = el('div', 'glass pad art-empty');
    p.appendChild(el('p', null, msg || '這篇文章不存在，可能已被移除，或網址有誤。'));
    var a = el('a', 'btn btn-secondary', '回到文章列表'); a.href = 'articles.html'; p.appendChild(a);
    box.appendChild(p);
  }

  var slug = '';
  try { slug = new URLSearchParams(location.search).get('s') || ''; } catch (e) { slug = ''; }
  if (!GA.slugOk(slug)) { notFound(); return; }

  box.setAttribute('aria-busy', 'true');
  fetch('/api/articles/' + encodeURIComponent(slug), { headers: { Accept: 'application/json' } }).then(function (r) {
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('status ' + r.status);
    return r.json();
  }).then(function (d) {
    box.removeAttribute('aria-busy');
    if (d === null) { notFound(); return; }
    var a = d && d.ok === true && d.article;
    if (!a || typeof a.title !== 'string' || typeof a.body !== 'string') throw new Error('bad payload');
    render(a);
  }).catch(function () {
    box.removeAttribute('aria-busy');
    box.textContent = '';
    var p = el('div', 'glass pad art-empty');
    p.appendChild(el('p', null, '文章暫時載入失敗，可能是網路不穩。請稍後重新整理再試一次。'));
    var b = el('button', 'btn btn-secondary', '重新整理'); b.type = 'button'; b.addEventListener('click', function () { location.reload(); });
    p.appendChild(b); box.appendChild(p);
  });

  function render(a) {
    var url = SITE + '/article?s=' + encodeURIComponent(a.slug);
    var cover = GA.safeCover(a.cover);
    var image = cover ? SITE + cover : SITE + '/logo.jpg';
    var desc = (a.summary && a.summary.trim()) || MD.plain(a.body, 150) || '來自 ' + SITE_NAME + ' 的文章';
    setSeo({ title: a.title + '｜' + SITE_NAME, description: desc, url: url, image: image, type: 'article' });

    var h1 = doc.getElementById('art-title'); if (h1) h1.textContent = a.title;
    var meta = doc.getElementById('art-meta');
    if (meta) {
      meta.textContent = '';
      var day = GA.formatDate(a.published_at);
      if (day) { var t = el('time', null, day); t.setAttribute('datetime', GA.isoDay(a.published_at)); meta.appendChild(t); meta.hidden = false; }
      else meta.hidden = true;
    }
    var lead = doc.getElementById('art-lead'); if (lead) { lead.textContent = a.summary || ''; lead.hidden = !a.summary; }

    box.textContent = '';
    var wrap = el('article', 'glass pad art-article');
    if (cover) { var im = el('img', 'art-hero'); im.src = cover; im.alt = ''; im.decoding = 'async'; wrap.appendChild(im); }
    var md = el('div', 'md'); MD.render(a.body, md); wrap.appendChild(md);
    box.appendChild(wrap);
    var back = el('p', 'art-back'); var link = el('a', 'btn btn-secondary', '← 返回文章列表'); link.href = 'articles.html'; back.appendChild(link);
    box.appendChild(back);

    // 結構化資料（JSON-LD）：內容用 textContent，type 不是 JavaScript，不受 CSP script-src 影響
    var ld = {
      '@context': 'https://schema.org', '@type': 'Article', headline: a.title.slice(0, 110), description: desc, image: [image],
      datePublished: a.published_at || undefined, dateModified: a.updated_at || a.published_at || undefined,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url }, author: { '@type': 'Organization', name: SITE_NAME },
      publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: SITE + '/logo.jpg' } }
    };
    var old = doc.getElementById('art-jsonld'); if (old) old.parentNode.removeChild(old);
    var s = doc.createElement('script'); s.type = 'application/ld+json'; s.id = 'art-jsonld';
    s.textContent = JSON.stringify(ld).replace(/</g, '\\u003c');
    doc.head.appendChild(s);
  }
})();
