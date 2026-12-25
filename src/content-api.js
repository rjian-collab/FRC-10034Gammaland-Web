// 內容管理 API：公開（GET /api/content、GET /media/*）與後台（公告／贊助商／照片／設定／上傳）。
// 規格：docs/CONTENT-API.md。SQL 全用 prepare().bind()；資料表與欄位名稱來自程式內固定清單，不吃使用者輸入。
import { ApiError, json, nowIso, readJson } from './util.js';
import { audit, requireWrite } from './admin-api.js';
import {
  MEDIA_PATH_RE, PUBLIC_SETTING_KEYS, SCHEMAS, SETTINGS, SETTING_KEYS, STAT_KEYS, sniffImage, validateContent, validateSettings,
} from './content-validate.js';
import { todayTW } from './validate.js';

const MAX_UPLOAD = 5 * 1024 * 1024;        // 檔案上限 5 MB
const MAX_REQUEST = 6 * 1024 * 1024;       // 整個 multipart 請求上限 6 MB（含欄位標頭）
const TABLES = { news: 'news', sponsors: 'sponsors', photos: 'photos', schools: 'schools', members: 'members', specs: 'specs' }; // 固定白名單
const LIST_KINDS = ['schools', 'members', 'specs']; // 0004：新增時排在最後面、可排序

// 三種資料的排序（公開與後台一致；後台不篩 published/visible）
const ORDER = {
  news: 'pinned DESC, date DESC, id DESC',
  sponsors: 'COALESCE(amount, 0) DESC, sort_order ASC, id ASC',
  photos: 'sort_order ASC, id DESC',
  schools: 'sort_order ASC, id ASC',
  members: 'sort_order ASC, id ASC',
  specs: 'sort_order ASC, id ASC',
};
const mediaUrl = (key) => (key ? '/media/' + key : null);

// ---------------------------------------------------------------- 公開 ----

const EMPTY = () => ({ ok: true, news: [], sponsors: [], photos: [], settings: {} });

export async function publicContent({ env }) {
  let body;
  let cache = 'public, max-age=60, stale-while-revalidate=300';
  try {
    const db = env.DB;
    const [news, sponsors, photos, settings] = await db.batch([
      db.prepare(`SELECT id, title, date, summary, content, pinned FROM news WHERE published = 1 ORDER BY ${ORDER.news} LIMIT 50`),
      db.prepare(`SELECT id, name, logo_key, url, tier, amount FROM sponsors WHERE visible = 1 ORDER BY ${ORDER.sponsors}`),
      db.prepare(`SELECT id, title, category, image_key, description FROM photos WHERE visible = 1 ORDER BY ${ORDER.photos}`),
      db.prepare("SELECT key, value FROM site_settings WHERE value <> ''"),
    ]);
    const st = {};
    for (const r of settings.results) if (PUBLIC_SETTING_KEYS.includes(r.key)) st[r.key] = r.value;
    body = {
      ok: true,
      news: news.results.map((r) => ({ id: r.id, title: r.title, date: r.date, summary: r.summary, content: r.content, pinned: !!r.pinned })),
      sponsors: sponsors.results.map((r) => ({
        id: r.id, name: r.name, logo: mediaUrl(r.logo_key), url: r.url || null, tier: r.tier, amount: r.amount ?? null,
      })),
      photos: photos.results.map((r) => ({ id: r.id, title: r.title, category: r.category, url: mediaUrl(r.image_key), description: r.description })),
      settings: st,
    };
    await addSiteData(db, body); // 0004：學校／隊員／規格（資料表還沒建也不影響上面的內容）
  } catch (e) {
    // 資料表不存在或 D1 暫時壞掉：回空內容，網站會退回 data.js 預設值
    console.error('content query failed:', e && e.message);
    body = EMPTY();
    cache = 'no-store';
  }
  return json(body, 200, { 'Cache-Control': cache });
}

// 有資料才輸出（沒資料＝不給這個 key，前端退回預設值）；隊員名單只在 members_public = '1' 時輸出
async function addSiteData(db, body) {
  try {
    const stmts = [
      db.prepare(`SELECT id, name FROM schools ORDER BY ${ORDER.schools}`),
      db.prepare(`SELECT id, label, value FROM specs ORDER BY ${ORDER.specs}`),
    ];
    const pub = body.settings.members_public === '1';
    if (pub) stmts.push(db.prepare(`SELECT id, name, title FROM members ORDER BY ${ORDER.members}`));
    const [schools, specs, members] = await db.batch(stmts);
    if (schools.results.length) body.schools = schools.results.map((r) => ({ id: r.id, name: r.name }));
    if (specs.results.length) body.specs = specs.results.map((r) => ({ id: r.id, label: r.label, value: r.value }));
    if (pub && members.results.length) body.members = members.results.map((r) => ({ id: r.id, name: r.name, title: r.title }));
  } catch (e) {
    console.error('site data query failed:', e && e.message);
  }
}

// 學校名單、統計數字改動時，由伺服器寫入「統計最後更新日」（台灣日期 YYYY-MM-DD）
async function touchStats(env) {
  const now = nowIso();
  await env.DB.prepare(
    'INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  ).bind('stats_updated_at', todayTW(), now).run();
}

export async function media(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new ApiError(405, '不支援的操作');
  const key = url.pathname.slice('/media/'.length);
  if (!MEDIA_PATH_RE.test(key) || key.length > 200) throw new ApiError(404, '找不到資料');
  if (!env.MEDIA) { console.error('R2 binding MEDIA is missing'); throw new ApiError(404, '找不到資料'); }
  const obj = await env.MEDIA.get(key);
  if (!obj) throw new ApiError(404, '找不到資料');
  const headers = new Headers();
  headers.set('Content-Type', (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (obj.httpEtag) headers.set('ETag', obj.httpEtag);
  return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
}

// ---------------------------------------------------------------- 後台 ----

async function deleteMedia(env, key, why) {
  if (!key) return;
  try { await env.MEDIA.delete(key); } catch (e) { console.error('R2 delete failed:', why, key, e && e.message); }
}

function withUrls(kind, r) {
  if (kind === 'sponsors') return { ...r, logo: mediaUrl(r.logo_key) };
  if (kind === 'photos') return { ...r, url: mediaUrl(r.image_key) };
  return r;
}

async function listAll(kind, { env }) {
  const { results } = await env.DB.prepare(`SELECT * FROM ${TABLES[kind]} ORDER BY ${ORDER[kind]} LIMIT 1000`).all();
  return json({ ok: true, items: results.map((r) => withUrls(kind, r)) });
}

async function createItem(kind, { request, env, admin }) {
  requireWrite(admin);
  const body = await readJson(request, 32768);
  const v = validateContent(kind, body);
  if (!v.ok) throw new ApiError(400, '資料有誤，請檢查標示的欄位', v.fields);
  if (LIST_KINDS.includes(kind) && !Object.prototype.hasOwnProperty.call(body, 'sort_order')) {
    const m = await env.DB.prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM ${TABLES[kind]}`).first(); // 新的排在最後
    v.value.sort_order = Math.min(m ? m.n : 0, 1000000);
  }
  const cols = Object.keys(v.value), now = nowIso();
  const r = await env.DB.prepare(
    `INSERT INTO ${TABLES[kind]} (${cols.join(', ')}, created_at, updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`,
  ).bind(...cols.map((c) => v.value[c]), now, now).run();
  const id = r.meta.last_row_id;
  await audit(env.DB, admin, 'create:' + kind, TABLES[kind], id);
  if (kind === 'schools') await touchStats(env);
  return json({ ok: true, id });
}

const KEY_COL = { sponsors: 'logo_key', photos: 'image_key' };

async function patchItem(kind, { request, env, admin, id }) {
  requireWrite(admin);
  const body = await readJson(request, 32768);
  const v = validateContent(kind, body, { partial: true });
  if (!v.ok) throw new ApiError(400, '資料有誤，請檢查標示的欄位', v.fields);
  const table = TABLES[kind], kc = KEY_COL[kind];
  const old = await env.DB.prepare(`SELECT ${kc ? kc + ' AS k' : 'id AS k'} FROM ${table} WHERE id = ?`).bind(id).first();
  if (!old) throw new ApiError(404, '找不到資料');
  const cols = Object.keys(v.value);
  const r = await env.DB.prepare(`UPDATE ${table} SET ${cols.map((c) => c + ' = ?').join(', ')}, updated_at = ? WHERE id = ?`)
    .bind(...cols.map((c) => v.value[c]), nowIso(), id).run();
  if (!r.meta || r.meta.changes < 1) throw new ApiError(404, '找不到資料');
  await audit(env.DB, admin, 'update:' + kind, table, id);
  if (kind === 'schools') await touchStats(env);
  // 換了圖片 → 舊檔刪掉
  if (kc && cols.includes(kc) && old.k && old.k !== v.value[kc]) await deleteMedia(env, old.k, 'replace ' + kind + ' ' + id);
  return json({ ok: true });
}

async function deleteItem(kind, { env, admin, id }) {
  requireWrite(admin);
  const table = TABLES[kind], kc = KEY_COL[kind];
  const row = await env.DB.prepare(`SELECT ${kc ? kc + ' AS k' : 'id AS k'} FROM ${table} WHERE id = ?`).bind(id).first();
  if (!row) throw new ApiError(404, '找不到資料');
  const r = await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
  if (!r.meta || r.meta.changes < 1) throw new ApiError(404, '找不到資料');
  await audit(env.DB, admin, 'delete:' + kind, table, id);
  if (kind === 'schools') await touchStats(env);
  if (kc) await deleteMedia(env, row.k, 'delete ' + kind + ' ' + id);
  return json({ ok: true });
}

async function reorder(kind, { request, env, admin }) {
  requireWrite(admin);
  const body = await readJson(request, 32768);
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((n) => Number.isInteger(n) && n > 0)
    || new Set(ids).size !== ids.length) throw new ApiError(400, 'ids 須為不重複的正整數陣列（最多 500 個）');
  const now = nowIso(), table = TABLES[kind];
  const stmt = env.DB.prepare(`UPDATE ${table} SET sort_order = ?, updated_at = ? WHERE id = ?`);
  await env.DB.batch(ids.map((id, i) => stmt.bind(i, now, id)));
  await audit(env.DB, admin, 'reorder:' + kind, table, null);
  return json({ ok: true });
}

const CONTENT_RE = /^\/api\/admin\/content\/(news|sponsors|photos|schools|members|specs)(?:\/(\d{1,9})|\/(reorder))?$/;

/** 回傳 Response；不是內容相關的路徑回 null（交給 worker.js 原本的流程）。 */
export async function handleContentAdmin(ctx) {
  const { path, method } = ctx;
  const m = CONTENT_RE.exec(path);
  if (m) {
    const kind = m[1];
    if (m[3]) { // reorder
      if (kind === 'news') throw new ApiError(404, '找不到資料');
      if (method === 'POST') return reorder(kind, ctx);
    } else if (m[2] === undefined) {
      if (method === 'GET') return listAll(kind, ctx);
      if (method === 'POST') return createItem(kind, ctx);
    } else {
      const c = { ...ctx, id: Number(m[2]) };
      if (method === 'PATCH') return patchItem(kind, c);
      if (method === 'DELETE') return deleteItem(kind, c);
    }
    throw new ApiError(405, '不支援的操作');
  }
  if (path === '/api/admin/settings') {
    if (method === 'GET') return getSettings(ctx);
    if (method === 'PUT') return putSettings(ctx);
    throw new ApiError(405, '不支援的操作');
  }
  if (path === '/api/admin/upload') {
    if (method === 'POST') return upload(ctx);
    throw new ApiError(405, '不支援的操作');
  }
  return null;
}

async function getSettings({ env }) {
  const { results } = await env.DB.prepare('SELECT key, value FROM site_settings').all();
  const settings = Object.fromEntries(SETTING_KEYS.map((k) => [k, '']));
  settings.stats_updated_at = '';
  for (const r of results) if (PUBLIC_SETTING_KEYS.includes(r.key)) settings[r.key] = r.value;
  const keys = SETTING_KEYS.map((k) => ({ key: k, label: SETTINGS[k].label, url: !!(SETTINGS[k].url || SETTINGS[k].https), max: SETTINGS[k].max || 200 }));
  return json({ ok: true, settings, keys });
}

async function putSettings({ request, env, admin }) {
  requireWrite(admin);
  const body = await readJson(request, 32768);
  const v = validateSettings(body.settings);
  if (!v.ok) throw new ApiError(400, '資料有誤，請檢查標示的欄位', v.fields);
  const now = nowIso();
  const up = env.DB.prepare(
    'INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  );
  const del = env.DB.prepare('DELETE FROM site_settings WHERE key = ?');
  const ops = Object.entries(v.value).map(([k, val]) => (val === '' ? del.bind(k) : up.bind(k, val, now)));
  // 統計數字真的有變（空字串＝沒設定）才更新「統計最後更新日」
  const given = STAT_KEYS.filter((k) => k in v.value);
  if (given.length) {
    const { results } = await env.DB.prepare(`SELECT key, value FROM site_settings WHERE key IN (${STAT_KEYS.map(() => '?').join(',')})`).bind(...STAT_KEYS).all();
    const old = Object.fromEntries(results.map((r) => [r.key, r.value]));
    if (given.some((k) => (old[k] || '') !== v.value[k])) ops.push(up.bind('stats_updated_at', todayTW(), now));
  }
  await env.DB.batch(ops);
  await audit(env.DB, admin, 'update:settings', 'site_settings', null);
  return json({ ok: true });
}

// 讀 request body 為位元組，超過上限就 413（Content-Length 與實際讀到的量都檢查）
async function readBytesLimited(request, maxBytes) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > maxBytes) throw new ApiError(413, '檔案太大（上限 5 MB）');
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { reader.cancel().catch(() => {}); throw new ApiError(413, '檔案太大（上限 5 MB）'); }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  return all;
}

const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function upload({ request, env, admin }) {
  requireWrite(admin);
  const ct = request.headers.get('content-type') || '';
  if (!/^multipart\/form-data/i.test(ct)) throw new ApiError(415, '請使用 multipart/form-data 上傳');
  const raw = await readBytesLimited(request, MAX_REQUEST);
  let form;
  try { form = await new Response(raw, { headers: { 'Content-Type': ct } }).formData(); }
  catch { throw new ApiError(400, '上傳資料格式錯誤'); }
  const file = form.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') throw new ApiError(400, '請選擇要上傳的圖片（欄位名稱 file）');
  if (file.size > MAX_UPLOAD) throw new ApiError(413, '檔案太大（上限 5 MB）');
  if (file.size < 1) throw new ApiError(400, '檔案是空的');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) throw new ApiError(400, '只接受 PNG、JPEG、WebP、GIF 圖片');
  if (!env.MEDIA) { console.error('R2 binding MEDIA is missing'); throw new ApiError(500, '伺服器發生錯誤，請稍後再試'); }
  const d = new Date();
  const key = `u/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${randHex(12)}.${kind.ext}`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: kind.type } });
  await audit(env.DB, admin, 'upload', 'media', null);
  return json({ ok: true, key, url: '/media/' + key });
}
