/* markdown.js：小型、安全的 Markdown 渲染器（不使用任何外部套件）。
   用法：GLMarkdown.render(markdownText, containerElement)
   安全作法：
   - 全程用 DOM API（createElement／createTextNode）建立節點，文字一律當純文字，從不使用 innerHTML。
   - 文字裡的 <script>、<img onerror=…> 等 HTML 都只會「顯示成文字」，不會執行。
   - 連結只允許 http／https／站內相對路徑；javascript:、data: 等一律只留文字，不產生連結。
   - 圖片只允許 /media/ 開頭或 https://；其他只留說明文字。
   支援：標題 # ～ ###（在文章裡降一級：# 會變成 h2）、段落、**粗體**、*斜體*、`行內程式碼`、
         ``` 程式碼區塊、> 引用、- 無序清單、1. 有序清單（可縮排巢狀）、[連結](網址)、![圖片說明](網址)、--- 分隔線。
   也提供 GLMarkdown.parse(text) 回傳節點描述樹，方便不靠瀏覽器就能測試（scripts/test-markdown.mjs）。 */
(function (root) {
  'use strict';

  var MAX_LEN = 60000;          // 超過就截斷，避免惡意超長輸入拖垮瀏覽器
  var MAX_DEPTH = 8;            // 引用／清單巢狀上限

  /* ---------- 網址檢查 ---------- */
  function cleanUrl(u) {
    u = String(u == null ? '' : u).trim();
    // eslint-disable-next-line no-control-regex
    if (!u || u.length > 2000 || /[\u0000-\u001f\u007f\s\\]/.test(u)) return '';
    return u;
  }
  /** 連結：回傳 { href, ext } 或 null。 */
  function linkTarget(u) {
    u = cleanUrl(u);
    if (!u) return null;
    if (/^https?:\/\/[^\s/]+/i.test(u)) return { href: u, ext: true };
    if (/^\/\//.test(u)) return null;                         // //evil.com
    if (u.indexOf(':') >= 0 && !/^[/#]/.test(u)) return null;  // javascript:、data:、mailto:、jav&#x61;script: 等：不是 / 或 # 開頭就不可含冒號
    return { href: u, ext: false };                           // /path、#id、../x、x.html
  }
  /** 圖片：只允許 /media/ 站內圖片或 https://。 */
  function imageSrc(u) {
    u = cleanUrl(u);
    if (!u) return '';
    if (/^\/media\/[A-Za-z0-9/_.-]+$/.test(u) && u.indexOf('..') < 0) return u;
    if (/^https:\/\/[^\s/]+\/?[^\s]*$/i.test(u)) return u;
    return '';
  }

  /* ---------- 行內 ---------- */
  function text(v) { return { t: 'text', v: v }; }
  function push(out, node) {
    var last = out[out.length - 1];
    if (node.t === 'text' && last && last.t === 'text') last.v += node.v; else out.push(node);
  }
  // 找成對的結尾符號（略過反斜線跳脫與程式碼）；找不到回 -1
  function findClose(s, from, delim) {
    for (var i = from; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '\\') { i++; continue; }
      if (ch === '`') { var e = s.indexOf('`', i + 1); if (e < 0) continue; i = e; continue; }
      if (s.substr(i, delim.length) === delim) {
        if (delim === '*' && s.charAt(i + 1) === '*') { i++; continue; }   // 單 * 找結尾時略過 **
        return i;
      }
    }
    return -1;
  }
  // 找 ](…) 的結尾：支援網址裡有成對括號
  function parseDest(s, from) {
    // s[from] 應該是 '('；回傳 { url, end } 或 null。可選標題 "title" 會被忽略。
    if (s.charAt(from) !== '(') return null;
    var depth = 1, i = from + 1;
    for (; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '\\') { i++; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (!depth) break; }
      else if (ch === '\n') return null;
    }
    if (depth) return null;
    var inner = s.slice(from + 1, i).trim();
    var m = /^(\S+)(?:\s+(?:"[^"]*"|'[^']*'))?$/.exec(inner);
    if (!m) return inner === '' ? { url: '', end: i } : null;
    return { url: m[1].replace(/^<|>$/g, ''), end: i };
  }
  function findBracketEnd(s, from) {
    var depth = 1;
    for (var i = from; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '\\') { i++; continue; }
      if (ch === '`') { var e = s.indexOf('`', i + 1); if (e > 0) i = e; continue; }
      if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (!depth) return i; }
    }
    return -1;
  }

  function inline(s, depth) {
    var out = [], buf = '', i = 0, n = s.length;
    depth = depth || 0;
    function flush() { if (buf) { push(out, text(buf)); buf = ''; } }
    while (i < n) {
      var ch = s.charAt(i);
      if (ch === '\\' && i + 1 < n && /[\\`*_{}\[\]()#+\-.!>~|<]/.test(s.charAt(i + 1))) { buf += s.charAt(i + 1); i += 2; continue; }
      if (ch === '\n') { flush(); out.push({ t: 'br' }); i++; continue; }
      if (ch === '`') {
        var run = /^`+/.exec(s.slice(i))[0], end = s.indexOf(run, i + run.length);
        if (end > i + run.length - 1 && end >= 0) {
          flush(); out.push({ t: 'code', v: s.slice(i + run.length, end).replace(/^ (.*) $/, '$1') }); i = end + run.length; continue;
        }
        buf += run; i += run.length; continue;
      }
      if ((ch === '!' && s.charAt(i + 1) === '[') || ch === '[') {
        var isImg = ch === '!', open = isImg ? i + 1 : i;
        var close = findBracketEnd(s, open + 1);
        if (close > 0 && s.charAt(close + 1) === '(') {
          var dest = parseDest(s, close + 1);
          if (dest) {
            var label = s.slice(open + 1, close);
            flush();
            if (isImg) {
              var src = imageSrc(dest.url);
              var alt = label.replace(/[\[\]*`\\]/g, '').slice(0, 200);
              if (src) out.push({ t: 'img', src: src, alt: alt }); else if (alt) push(out, text(alt));
            } else {
              var tg = linkTarget(dest.url);
              var kids = depth < MAX_DEPTH ? inline(label.replace(/!?\[[^\]]*\]\([^)]*\)/g, ''), depth + 1) : [text(label)];
              if (tg && kids.length) out.push({ t: 'a', href: tg.href, ext: tg.ext, c: kids });
              else kids.forEach(function (k) { push(out, k); });   // 不安全的網址：只留文字
            }
            i = dest.end + 1; continue;
          }
        }
      }
      if (ch === '*' && depth < MAX_DEPTH) {
        var dbl = s.charAt(i + 1) === '*', d = dbl ? '**' : '*';
        var st = i + d.length;
        if (st < n && !/\s/.test(s.charAt(st))) {
          var ce = findClose(s, st, d);
          if (ce > st && !/\s/.test(s.charAt(ce - 1))) {
            flush();
            out.push({ t: dbl ? 'strong' : 'em', c: inline(s.slice(st, ce), depth + 1) });
            i = ce + d.length; continue;
          }
        }
      }
      buf += ch; i++;
    }
    flush();
    return out;
  }

  /* ---------- 區塊 ---------- */
  var RE_FENCE = /^ {0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+#.-]*)[^`]*$/;
  var RE_HEAD = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
  var RE_HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  var RE_QUOTE = /^ {0,3}>[ ]?/;
  var RE_LI = /^( *)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;

  function isBlank(l) { return !/\S/.test(l); }
  function startsBlock(l) {
    return RE_FENCE.test(l) || RE_HEAD.test(l) || RE_HR.test(l) || RE_QUOTE.test(l) || RE_LI.test(l);
  }

  function blocks(lines, depth) {
    var out = [], i = 0, m;
    while (i < lines.length) {
      var line = lines[i];
      if (isBlank(line)) { i++; continue; }

      if ((m = RE_FENCE.exec(line))) {
        var fence = m[1], lang = m[2], body = [];
        i++;
        while (i < lines.length && !(new RegExp('^ {0,3}' + (fence.charAt(0) === '`' ? '`' : '~') + '{' + fence.length + ',}\\s*$')).test(lines[i])) { body.push(lines[i]); i++; }
        i++; // 結尾的 ```（沒有結尾就讀到最後）
        out.push({ t: 'pre', lang: /^[A-Za-z0-9_+#.-]{1,20}$/.test(lang) ? lang.toLowerCase() : '', v: body.join('\n') });
        continue;
      }
      if ((m = RE_HEAD.exec(line))) {
        out.push({ t: 'h', n: Math.min(m[1].length, 3), c: inline(m[2].trim()) });
        i++; continue;
      }
      if (RE_HR.test(line)) { out.push({ t: 'hr' }); i++; continue; }

      if (RE_QUOTE.test(line)) {
        var q = [];
        while (i < lines.length && (RE_QUOTE.test(lines[i]) || (!isBlank(lines[i]) && q.length && !startsBlock(lines[i])))) {
          q.push(lines[i].replace(RE_QUOTE, '')); i++;
        }
        out.push({ t: 'quote', c: depth < MAX_DEPTH ? blocks(q, depth + 1) : [{ t: 'p', c: [text(q.join('\n'))] }] });
        continue;
      }

      if ((m = RE_LI.exec(line))) {
        var ordered = /\d/.test(m[2].charAt(0)), baseIndent = m[1].length, items = [];
        while (i < lines.length) {
          var lm = RE_LI.exec(lines[i]);
          if (!lm || lm[1].length !== baseIndent || /\d/.test(lm[2].charAt(0)) !== ordered) break;
          var itemLines = [lm[3]];
          i++;
          // 縮排更深的行（巢狀清單或接續的文字）屬於這一項；空行後若仍有縮排也算
          while (i < lines.length) {
            var nx = lines[i];
            if (isBlank(nx)) {
              var k = i + 1; while (k < lines.length && isBlank(lines[k])) k++;
              if (k < lines.length && /^ +\S/.test(lines[k]) && lines[k].search(/\S/) > baseIndent) { itemLines.push(''); i++; continue; }
              break;
            }
            if (nx.search(/\S/) > baseIndent) { itemLines.push(nx.slice(Math.min(nx.search(/\S/), baseIndent + 2))); i++; continue; }
            break;
          }
          items.push(listItem(itemLines, depth));
          // 項目之間的空行略過；若下一行不是同層清單就結束
          var j = i; while (j < lines.length && isBlank(lines[j])) j++;
          var nm = j < lines.length ? RE_LI.exec(lines[j]) : null;
          if (nm && nm[1].length === baseIndent && /\d/.test(nm[2].charAt(0)) === ordered) i = j; else break;
        }
        var node = { t: ordered ? 'ol' : 'ul', items: items };
        if (ordered) { var st = parseInt(m[2], 10); if (st > 1 && st < 100000) node.start = st; }
        out.push(node);
        continue;
      }

      // 段落：讀到空行或下一個區塊為止
      var para = [line];
      i++;
      while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i])) { para.push(lines[i]); i++; }
      out.push({ t: 'p', c: inline(para.map(function (x) { return x.replace(/\s+$/, ''); }).join('\n').trim()) });
    }
    return out;
  }

  // 清單項目：第一個段落直接當行內內容（緊湊清單），其餘（巢狀清單等）接在後面
  function listItem(lines, depth) {
    var bs = depth < MAX_DEPTH ? blocks(lines, depth + 1) : [{ t: 'p', c: [text(lines.join('\n'))] }];
    var out = [];
    bs.forEach(function (b, idx) {
      if (idx === 0 && b.t === 'p') b.c.forEach(function (x) { out.push(x); });
      else out.push(b);
    });
    return out;
  }

  /** 解析成節點描述樹（純資料，不碰 DOM）。 */
  function parse(md) {
    md = String(md == null ? '' : md);
    if (md.length > MAX_LEN) md = md.slice(0, MAX_LEN);
    md = md.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\u0000/g, '');
    return blocks(md.split('\n'), 0);
  }

  /* ---------- 轉成 DOM（只用 createElement／createTextNode／setAttribute） ---------- */
  function build(doc, node, opt) {
    var e;
    switch (node.t) {
      case 'text': return doc.createTextNode(node.v);
      case 'br': return doc.createElement('br');
      case 'code': e = doc.createElement('code'); e.appendChild(doc.createTextNode(node.v)); return e;
      case 'strong': case 'em':
        e = doc.createElement(node.t); kids(doc, e, node.c, opt); return e;
      case 'a':
        e = doc.createElement('a'); e.setAttribute('href', node.href);
        if (node.ext) { e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener noreferrer'); }
        kids(doc, e, node.c, opt); return e;
      case 'img':
        e = doc.createElement('img'); e.setAttribute('src', node.src); e.setAttribute('alt', node.alt || '');
        e.setAttribute('loading', 'lazy'); e.setAttribute('decoding', 'async'); return e;
      case 'p': e = doc.createElement('p'); kids(doc, e, node.c, opt); return e;
      case 'h': e = doc.createElement('h' + Math.min(6, node.n + opt.headingOffset)); kids(doc, e, node.c, opt); return e;
      case 'hr': return doc.createElement('hr');
      case 'pre':
        e = doc.createElement('pre'); var c = doc.createElement('code');
        if (node.lang) c.setAttribute('class', 'lang-' + node.lang.replace(/[^a-z0-9_-]/g, ''));
        c.appendChild(doc.createTextNode(node.v)); e.appendChild(c); return e;
      case 'quote': e = doc.createElement('blockquote'); kids(doc, e, node.c, opt); return e;
      case 'ul': case 'ol':
        e = doc.createElement(node.t);
        if (node.start) e.setAttribute('start', String(node.start));
        node.items.forEach(function (it) { var li = doc.createElement('li'); kids(doc, li, it, opt); e.appendChild(li); });
        return e;
    }
    return doc.createTextNode('');
  }
  function kids(doc, parent, list, opt) { for (var i = 0; i < list.length; i++) parent.appendChild(build(doc, list[i], opt)); }

  /** 把 Markdown 轉成節點放進 container（會先清空）。opts.headingOffset：標題降幾級（預設 1，# → h2）。 */
  function render(md, container, opts) {
    var doc = container.ownerDocument || root.document;
    var opt = { headingOffset: opts && typeof opts.headingOffset === 'number' ? opts.headingOffset : 1 };
    while (container.firstChild) container.removeChild(container.firstChild);
    kids(doc, container, parse(md), opt);
    return container;
  }

  /** 取純文字摘要（給 SEO 或預設摘要用）：去掉標記符號。 */
  function plain(md, max) {
    var s = String(md || '').replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#>*`_~-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return max && s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  root.GLMarkdown = { parse: parse, render: render, plain: plain, linkTarget: linkTarget, imageSrc: imageSrc };
})(typeof window !== 'undefined' ? window : this);
