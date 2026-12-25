// Markdown 渲染器測試：node scripts/test-markdown.mjs（npm test 會一起跑）
// 不需要 jsdom：用一個很小的假 DOM（只實作 createElement／createTextNode／appendChild／setAttribute），
// 再把結果序列化成字串（文字有跳脫），檢查惡意字串只會變成文字。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../public/js/markdown.js'), 'utf8');
const win = {};
vm.runInNewContext(src, { window: win });
const MD = win.GLMarkdown;

// ---- 假 DOM ----
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
class Node_ {
  constructor(tag, text) { this.tag = tag; this.text = text; this.attrs = {}; this.childNodes = []; this.ownerDocument = fakeDoc; }
  get firstChild() { return this.childNodes[0] || null; }
  appendChild(c) { this.childNodes.push(c); return c; }
  removeChild(c) { this.childNodes.splice(this.childNodes.indexOf(c), 1); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  html() {
    if (this.tag === '#text') return esc(this.text);
    const a = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    if (['br', 'hr', 'img'].includes(this.tag)) return `<${this.tag}${a}>`;
    return `<${this.tag}${a}>${this.childNodes.map((c) => c.html()).join('')}</${this.tag}>`;
  }
  all(tag) { return this.childNodes.flatMap((c) => [...(c.tag === tag ? [c] : []), ...c.all(tag)]); }
}
const fakeDoc = { createElement: (t) => new Node_(t), createTextNode: (s) => new Node_('#text', s) };
const render = (md, opts) => { const c = new Node_('div'); MD.render(md, c, opts); return c; };
const html = (md, opts) => render(md, opts).childNodes.map((n) => n.html()).join('');

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ✓', name); };

t('標題：# → h2、## → h3、### → h4（可用 headingOffset 改）；#### 以上當 h4', () => {
  assert.equal(html('# A\n## B\n### C\n#### D'), '<h2>A</h2><h3>B</h3><h4>C</h4><h4>D</h4>');
  assert.equal(html('# A', { headingOffset: 0 }), '<h1>A</h1>');
  assert.equal(html('#沒空格'), '<p>#沒空格</p>');
});
t('段落、換行、粗體、斜體、行內程式碼', () => {
  assert.equal(html('第一行\n第二行\n\n第二段'), '<p>第一行<br>第二行</p><p>第二段</p>');
  assert.equal(html('**粗** 與 *斜* 與 `code`'), '<p><strong>粗</strong> 與 <em>斜</em> 與 <code>code</code></p>');
  assert.equal(html('**粗*斜*粗**'), '<p><strong>粗<em>斜</em>粗</strong></p>');
  assert.equal(html('2 * 3 * 4'), '<p>2 * 3 * 4</p>');
  assert.equal(html('snake_case_name'), '<p>snake_case_name</p>');
  assert.equal(html('\\*不是斜體\\*'), '<p>*不是斜體*</p>');
});
t('程式碼區塊：內容原樣當文字，不解析 Markdown 或 HTML', () => {
  assert.equal(html('```js\nconst a = "<b>";\n# 不是標題\n```'), '<pre><code class="lang-js">const a = &quot;&lt;b&gt;&quot;;\n# 不是標題</code></pre>');
  assert.equal(html('```\n沒有結尾'), '<pre><code>沒有結尾</code></pre>');
});
t('引用、分隔線', () => {
  assert.equal(html('> 引用 **粗**\n> 第二行'), '<blockquote><p>引用 <strong>粗</strong><br>第二行</p></blockquote>');
  assert.equal(html('a\n\n---\n\nb'), '<p>a</p><hr><p>b</p>');
});
t('清單：無序、有序、巢狀', () => {
  assert.equal(html('- 一\n- 二\n- 三'), '<ul><li>一</li><li>二</li><li>三</li></ul>');
  assert.equal(html('1. 甲\n2. 乙'), '<ol><li>甲</li><li>乙</li></ol>');
  assert.equal(html('3. 從三開始\n4. 四'), '<ol start="3"><li>從三開始</li><li>四</li></ol>');
  assert.equal(html('- 父\n  - 子一\n  - 子二\n- 父二'), '<ul><li>父<ul><li>子一</li><li>子二</li></ul></li><li>父二</li></ul>');
});
t('連結：外部加 rel／target，站內相對路徑不加', () => {
  assert.equal(html('[隊伍](https://example.com/a?b=1)'), '<p><a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer">隊伍</a></p>');
  assert.equal(html('[關於](/about)'), '<p><a href="/about">關於</a></p>');
  assert.equal(html('[文章](articles.html)'), '<p><a href="articles.html">文章</a></p>');
  assert.equal(html('[**粗**](https://x.tw)').includes('<strong>粗</strong>'), true);
  assert.equal(html('[網址有括號](https://x.tw/a_(b))').includes('href="https://x.tw/a_(b)"'), true);
});
t('圖片：/media/ 或 https 才會變 img，並帶 loading="lazy"', () => {
  assert.equal(html('![說明](/media/u/2026/12/abc.png)'), '<p><img src="/media/u/2026/12/abc.png" alt="說明" loading="lazy" decoding="async"></p>');
  assert.ok(html('![x](https://a.tw/i.jpg)').includes('src="https://a.tw/i.jpg"'));
  for (const bad of ['http://a.tw/i.jpg', 'javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', '//evil.tw/a.png', '/media/../x.png',
    '/other/a.png', 'a.png', 'file:///etc/passwd']) {
    const out = html(`![圖](${bad})`);
    assert.ok(!out.includes('<img'), bad + ' → ' + out);
    assert.ok(out.includes('圖'));
  }
});
t('惡意字串：<script>、onerror、HTML 標籤一律變成文字', () => {
  const out = html('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<a href="javascript:alert(1)">x</a>\n\n<iframe src=//evil></iframe>');
  assert.ok(!out.includes('<script'), out);
  assert.ok(!out.includes('<img'), out);
  assert.ok(!out.includes('<iframe'), out);
  assert.ok(!out.includes('<a '), out);
  assert.ok(out.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(out.includes('&lt;img src=x onerror=alert(1)&gt;'));
  // 就算整段包在 Markdown 語法裡也一樣
  for (const md of ['**<script>alert(1)</script>**', '[<script>x</script>](https://a.tw)', '> <img src=x onerror=alert(1)>',
    '- <svg onload=alert(1)>', '# <script>', '`<script>`', '![<script>](/media/a.png)', '![" onerror="alert(1)](/media/a.png)']) {
    const o = html(md);
    assert.ok(!/<(script|svg|iframe)/i.test(o), md + ' → ' + o);
    const tree = render(md);
    const walk = (n) => [n, ...n.childNodes.flatMap(walk)];
    for (const n of walk(tree)) for (const k of Object.keys(n.attrs)) assert.ok(!/^on/i.test(k) && k !== 'style', md + ' 出現屬性 ' + k);
  }
});
t('惡意連結：javascript:／data:／vbscript:／混淆寫法都不會產生 <a>，只留文字', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', ' javascript:alert(1)',
    'java\nscript:alert(1)', 'java\tscript:alert(1)', '//evil.tw', '\\\\evil.tw', 'mailto:a@b.c', 'ftp://x.tw', 'file:///etc/passwd', 'jav&#x61;script:alert(1)']) {
    const out = html(`[點我](${bad})`);
    assert.ok(!out.includes('<a '), JSON.stringify(bad) + ' → ' + out);
    assert.ok(!/href=/.test(out), JSON.stringify(bad));
  }
  assert.equal(html('[點我](javascript:alert(1))'), '<p>點我</p>');
  assert.equal(MD.linkTarget('https://a.tw').ext, true);
  assert.equal(MD.linkTarget('/x').ext, false);
  assert.equal(MD.linkTarget('javascript:1'), null);
});
t('屬性不會被注入：alt、網址、語言標籤中的引號被跳脫或拒絕', () => {
  const r = render('![a" onerror="alert(1)](/media/u/a.png)');
  assert.deepEqual(Object.keys(r.all('img')[0].attrs).sort(), ['alt', 'decoding', 'loading', 'src']);
  const r2 = render('[x](https://a.tw/" onmouseover="alert(1))');
  for (const a of r2.all('a')) assert.deepEqual(Object.keys(a.attrs).sort(), ['href', 'rel', 'target']);
  assert.equal(html('```"><script>\nx\n```').includes('<script'), false);
});
t('極端輸入不會當掉：超長、深度巢狀、未閉合符號、null', () => {
  assert.equal(html(null), '');
  assert.equal(html(''), '');
  assert.doesNotThrow(() => html('*'.repeat(5000)));
  assert.doesNotThrow(() => html('['.repeat(3000) + '](' + '('.repeat(3000)));
  assert.doesNotThrow(() => html('> '.repeat(500) + 'x'));
  assert.doesNotThrow(() => html(Array.from({ length: 300 }, (_, i) => ' '.repeat(i) + '- x').join('\n')));
  assert.doesNotThrow(() => html('`'.repeat(4000)));
  assert.ok(html('a'.repeat(100000)).length < 70000);
});
t('plain()：去掉標記後的純文字摘要', () => {
  assert.equal(MD.plain('# 標題\n\n**粗** [連結](https://a.tw) ![圖](/media/a.png)\n```\ncode\n```', 100), '標題 粗 連結');
  assert.equal(MD.plain('一二三四五六七八九十', 5), '一二三四…');
});

console.log(`Markdown 測試全部通過：${pass} 組`);
