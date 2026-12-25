// 文章 API：公開（GET /api/articles、GET /api/articles/<slug>）與後台（/api/admin/articles）。
// 規格：docs/CONTENT-API.md 末尾「文章」。SQL 全用 prepare().bind()；欄位名稱來自程式內固定清單。
import { ApiError, json, nowIso, readJson } from './util.js';
import { audit, requireWrite } from './admin-api.js';
import { clean, isRealDate } from './validate.js';
import { KEY_RE } from './content-validate.js';

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,58})[a-z0-9]$/; // 3–60 字，不可以連字號開頭或結尾
const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=300';
const mediaUrl = (key) => (key ? '/media/' + key : null);

// ---- 驗證（純函式，可直接用 node 測）----
const text = (label, { min = 1, max, multiline = false } = {}) => (v) => {
  const s = clean(v, { multiline });
  if (s === null || s.length < min) throw `請填寫${label}`;
  if (s.length > max) throw `${label}不可超過 ${max} 字`;
  return s;
};
const FIELDS = {
  slug: { check: (v) => {
    const s = clean(v);
    if (s === null || !SLUG_RE.test(s)) throw '網址代稱須為 3–60 字的小寫英文、數字與連字號（- 不能放開頭或結尾）';
    return s;
  }, required: true },
  title: { check: text('標題', { max: 120 }), required: true },
  summary: { check: text('摘要', { min: 0, max: 200 }), def: '' },
  cover_key: { check: (v) => {
    if (v === null || v === undefined || v === '') return null;
    let s = clean(v);
    if (s === null) throw '封面圖格式不正確';
    if (s.startsWith('/media/')) s = s.slice(7);
    if (!KEY_RE.test(s)) throw '封面圖不正確，請重新上傳';
    return s;
  }, def: null },
  body: { check: text('內文', { min: 0, max: 40000, multiline: true }), def: '' },
  status: { check: (v) => { if (v !== 'draft' && v !== 'published') throw '狀態只能是 draft 或 published'; return v; }, def: 'draft' },
  published_at: { check: (v) => { // 可自訂發佈日期（YYYY-MM-DD）；null＝由伺服器決定
    if (v === null || v === undefined || v === '') return null;
    const s = clean(v);
    if (!isRealDate(s)) throw '發佈日期須為 YYYY-MM-DD';
    return s + 'T04:00:00.000Z'; // 台灣中午 12 點，避免時區讓日期差一天
  }, def: null },
};
const IGNORE = ['id', 'created_at', 'updated_at', 'cover'];

/** 回傳 { ok, value } 或 { ok:false, fields }。partial=true（PATCH）只檢查有給的欄位。 */
export function validateArticle(body, { partial = false } = {}) {
  const fields = {}, value = {};
  for (const k of Object.keys(body)) if (!(k in FIELDS) && !IGNORE.includes(k)) fields[k] = '不支援的欄位';
  for (const [name, spec] of Object.entries(FIELDS)) {
    if (!Object.prototype.hasOwnProperty.call(body, name)) {
      if (partial) continue;
      if (spec.required) fields[name] = '必填'; else value[name] = spec.def;
      continue;
    }
    try { value[name] = spec.check(body[name]); } catch (msg) {
      if (typeof msg !== 'string') throw msg;
      fields[name] = msg;
    }
  }
  if (partial && !Object.keys(fields).length && !Object.keys(value).length) fields._ = '沒有要更新的欄位';
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, value };
}

// ---------------------------------------------------------------- 公開 ----
export async function publicList({ env, url }) {
  let limit = parseInt(url.searchParams.get('limit') || '50', 10);
  if (!Number.isFinite(limit) || limit < 1) limit = 50;
  limit = Math.min(limit, 50);
  let body, cache = PUBLIC_CACHE;
  try {
    const { results } = await env.DB.prepare(
      "SELECT slug, title, summary, cover_key, published_at FROM articles WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT ?",
    ).bind(limit).all();
    body = { ok: true, articles: results.map((r) => ({
      slug: r.slug, title: r.title, summary: r.summary, cover: mediaUrl(r.cover_key), published_at: r.published_at })) };
  } catch (e) {
    console.error('articles query failed:', e && e.message); // 資料表還沒建立等：回空清單，前台顯示「還沒有文章」
    body = { ok: true, articles: [] }; cache = 'no-store';
  }
  return json(body, 200, { 'Cache-Control': cache });
}

export async function publicOne({ env }, slug) {
  if (!SLUG_RE.test(slug)) throw new ApiError(404, '找不到文章');
  let r;
  try {
    r = await env.DB.prepare(
      "SELECT slug, title, summary, cover_key, body, published_at, updated_at FROM articles WHERE slug = ? AND status = 'published'",
    ).bind(slug).first();
  } catch (e) { console.error('article query failed:', e && e.message); r = null; }
  if (!r) throw new ApiError(404, '找不到文章');
  return json({ ok: true, article: { slug: r.slug, title: r.title, summary: r.summary, cover: mediaUrl(r.cover_key),
    body: r.body, published_at: r.published_at, updated_at: r.updated_at } }, 200, { 'Cache-Control': PUBLIC_CACHE });
}

/** 公開路由：/api/articles、/api/articles/<slug>。不是這個前綴回 null。 */
export async function handlePublic(ctx) {
  const { path, method } = ctx;
  if (path !== '/api/articles' && !path.startsWith('/api/articles/')) return null;
  if (method !== 'GET') throw new ApiError(405, '不支援的操作');
  if (path === '/api/articles') return publicList(ctx);
  return publicOne(ctx, decodeURIComponent(path.slice('/api/articles/'.length)).slice(0, 100));
}

// ---------------------------------------------------------------- 後台 ----
const withCover = (r) => ({ ...r, cover: mediaUrl(r.cover_key) });

async function deleteMedia(env, key, why) {
  if (!key || !env.MEDIA) return;
  try { await env.MEDIA.delete(key); } catch (e) { console.error('R2 delete failed:', why, key, e && e.message); }
}
const isUnique = (e) => /UNIQUE|constraint/i.test(String(e && e.message));

async function listAll({ env }) {
  // 列表不帶 body（可能很長）；編輯時再用 GET /:id 取全文
  const { results } = await env.DB.prepare(
    'SELECT id, slug, title, summary, cover_key, status, published_at, created_at, updated_at FROM articles ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT 1000',
  ).all();
  return json({ ok: true, items: results.map(withCover) });
}
async function getOne({ env }, id) {
  const r = await env.DB.prepare('SELECT * FROM articles WHERE id = ?').bind(id).first();
  if (!r) throw new ApiError(404, '找不到資料');
  return json({ ok: true, item: withCover(r) });
}
async function create({ request, env, admin }) {
  requireWrite(admin);
  const body = await readJson(request, 160000);
  const v = validateArticle(body);
  if (!v.ok) throw new ApiError(400, '資料有誤，請檢查標示的欄位', v.fields);
  const d = v.value, now = nowIso();
  if (d.status === 'published' && !d.published_at) d.published_at = now;
  let id;
  try {
    const cols = Object.keys(d);
    const r = await env.DB.prepare(`INSERT INTO articles (${cols.join(', ')}, created_at, updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`)
      .bind(...cols.map((c) => d[c]), now, now).run();
    id = r.meta.last_row_id;
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '這個網址代稱已經有文章在用了，請換一個', { slug: '網址代稱重複' });
    throw e;
  }
  await audit(env.DB, admin, 'create:articles', 'articles', id);
  return json({ ok: true, id });
}
async function patch({ request, env, admin }, id) {
  requireWrite(admin);
  const body = await readJson(request, 160000);
  const v = validateArticle(body, { partial: true });
  if (!v.ok) throw new ApiError(400, '資料有誤，請檢查標示的欄位', v.fields);
  const old = await env.DB.prepare('SELECT cover_key, status, published_at FROM articles WHERE id = ?').bind(id).first();
  if (!old) throw new ApiError(404, '找不到資料');
  const d = v.value, now = nowIso();
  // 第一次發佈才補發佈時間；已有時間的文章改回草稿再發佈，不會改變原本日期
  if ((d.status || old.status) === 'published' && !('published_at' in d) && !old.published_at) d.published_at = now;
  const cols = Object.keys(d);
  try {
    const r = await env.DB.prepare(`UPDATE articles SET ${cols.map((c) => c + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...cols.map((c) => d[c]), now, id).run();
    if (!r.meta || r.meta.changes < 1) throw new ApiError(404, '找不到資料');
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '這個網址代稱已經有文章在用了，請換一個', { slug: '網址代稱重複' });
    throw e;
  }
  await audit(env.DB, admin, 'update:articles', 'articles', id);
  if ('cover_key' in d && old.cover_key && old.cover_key !== d.cover_key) await deleteMedia(env, old.cover_key, 'replace cover ' + id);
  return json({ ok: true });
}
async function remove({ env, admin }, id) {
  requireWrite(admin);
  const row = await env.DB.prepare('SELECT cover_key FROM articles WHERE id = ?').bind(id).first();
  if (!row) throw new ApiError(404, '找不到資料');
  const r = await env.DB.prepare('DELETE FROM articles WHERE id = ?').bind(id).run();
  if (!r.meta || r.meta.changes < 1) throw new ApiError(404, '找不到資料');
  await audit(env.DB, admin, 'delete:articles', 'articles', id);
  await deleteMedia(env, row.cover_key, 'delete cover ' + id); // 內文插圖可能被別處使用，不自動刪
  return json({ ok: true });
}

const ADMIN_RE = /^\/api\/admin\/articles(?:\/(\d{1,9}))?$/;
/** 後台路由；不是文章路徑回 null。viewer 只能 GET，寫入在各函式內檢查 admin 角色。 */
export async function handleAdmin(ctx) {
  const m = ADMIN_RE.exec(ctx.path);
  if (!m) return null;
  const { method } = ctx;
  if (m[1] === undefined) {
    if (method === 'GET') return listAll(ctx);
    if (method === 'POST') return create(ctx);
  } else {
    const id = Number(m[1]);
    if (method === 'GET') return getOne(ctx, id);
    if (method === 'PATCH') return patch(ctx, id);
    if (method === 'DELETE') return remove(ctx, id);
  }
  throw new ApiError(405, '不支援的操作');
}
