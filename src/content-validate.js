// 內容管理（公告／贊助商／照片／網站設定）的驗證，純函式，不碰資料庫。規格：docs/CONTENT-API.md
import { clean, isRealDate, TIERS } from './validate.js';

export const PHOTO_CATEGORIES = ['competition', 'outreach', 'build', 'team'];
export const KEY_RE = /^u\/\d{4}\/\d{2}\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/; // 伺服器產生的 key 格式
export const MEDIA_PATH_RE = /^[a-z0-9/_-]+\.(png|jpg|webp|gif)$/;          // /media/ 允許讀取的 key 格式

// site_settings 白名單：key → { label, url?:true }。值最長 200 字。
export const SETTINGS = {
  contact_email: { label: '聯絡 Email' },
  member_count: { label: '隊員人數（如 15+）' },
  stat_schools: { label: '合作學校數' },
  stat_students: { label: '接觸學生數' },
  stat_hours: { label: '志工時數' },
  social_instagram: { label: 'Instagram 網址', url: true },
  social_facebook: { label: 'Facebook 網址', url: true },
  social_github: { label: 'GitHub 網址', url: true },
  social_youtube: { label: 'YouTube 網址', url: true },
  bank_name: { label: '銀行名稱' },
  bank_code: { label: '銀行代碼' },
  bank_account: { label: '帳號' },
  bank_holder: { label: '戶名' },
  link_onshape: { label: 'CAD 模型網址（Onshape）', https: true, max: 300 },
  link_github: { label: '程式碼網址（GitHub）', https: true, max: 300 },
  members_public: { label: '公開隊員名單', flag: true },
};
export const SETTING_KEYS = Object.keys(SETTINGS);
// 只有後端能寫、使用者送了回 400；公開 API 會輸出（stats_updated_at＝統計最後更新日期 YYYY-MM-DD）
export const READONLY_SETTINGS = ['stats_updated_at'];
export const PUBLIC_SETTING_KEYS = [...SETTING_KEYS, ...READONLY_SETTINGS];
// 修改這些 key（或合作學校名單）時，後端自動更新 stats_updated_at
export const STAT_KEYS = ['stat_schools', 'stat_students', 'stat_hours'];

export function isHttpUrl(s) {
  if (typeof s !== 'string' || !/^https?:\/\//i.test(s)) return false;
  try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
}

// ---- 欄位驗證器：回傳 [值] 或 丟字串（錯誤訊息）----
const text = (label, { min = 1, max, multiline = false } = {}) => (v) => {
  const s = clean(v, { multiline });
  if (s === null) throw `請填寫${label}`;
  if (s.length < min) throw `請填寫${label}`;
  if (s.length > max) throw `${label}不可超過 ${max} 字`;
  return s;
};
const flag = (label) => (v) => {
  if (v === true || v === 1) return 1;
  if (v === false || v === 0) return 0;
  throw `${label}格式不正確`;
};
const optUrl = (label) => (v) => {
  if (v === null || v === undefined) return null;
  const s = clean(v);
  if (s === null) throw `${label}格式不正確`;
  if (s === '') return null;
  if (s.length > 300 || !isHttpUrl(s)) throw `${label}須為 http:// 或 https:// 開頭、300 字以內的網址`;
  return s;
};
const amount = (v) => {
  if (v === null || v === undefined || v === '') return null;
  let n = v;
  if (typeof n === 'string' && /^\d{1,9}$/.test(n.trim())) n = Number(n.trim());
  if (!Number.isInteger(n) || n < 0 || n > 100000000) throw '金額須為 0～100,000,000 的整數或留空';
  return n;
};
const sortOrder = (v) => {
  if (!Number.isInteger(v) || v < 0 || v > 1000000) throw '排序值須為 0～1,000,000 的整數';
  return v;
};
const oneOf = (label, list) => (v) => {
  const s = clean(v);
  if (!list.includes(s)) throw `${label}不正確`;
  return s;
};
// R2 key：只收伺服器產生的格式；順手容忍 "/media/<key>"（上傳回傳的 url）
const mediaKey = (label, { nullable }) => (v) => {
  if (v === null || v === undefined || v === '') {
    if (nullable) return null;
    throw `請先上傳${label}`;
  }
  let s = clean(v);
  if (s === null) throw `${label}格式不正確`;
  if (s.startsWith('/media/')) s = s.slice(7);
  if (!KEY_RE.test(s)) throw `${label}不正確，請重新上傳`;
  return s;
};

// 每種資料：欄位 → { check, required, def }；ignore＝讀取時多出的唯讀欄位（送來也忽略）
export const SCHEMAS = {
  news: {
    fields: {
      title: { check: text('標題', { max: 120 }), required: true },
      date: { check: (v) => { const s = clean(v); if (!isRealDate(s)) throw '請填寫正確的日期（YYYY-MM-DD）'; return s; }, required: true },
      summary: { check: text('摘要', { max: 300 }), required: true },
      content: { check: text('內文', { min: 0, max: 5000, multiline: true }), def: '' },
      pinned: { check: flag('置頂'), def: 0 },
      published: { check: flag('發佈'), def: 1 },
    },
    ignore: ['id', 'created_at', 'updated_at'],
  },
  sponsors: {
    fields: {
      name: { check: text('名稱', { max: 120 }), required: true },
      logo_key: { check: mediaKey('Logo', { nullable: true }), def: null },
      url: { check: optUrl('網址'), def: null },
      tier: { check: oneOf('贊助等級', TIERS), def: 'undecided' },
      amount: { check: amount, def: null },
      visible: { check: flag('顯示'), def: 1 },
      sort_order: { check: sortOrder, def: 0 },
    },
    ignore: ['id', 'created_at', 'updated_at', 'logo'],
  },
  photos: {
    fields: {
      title: { check: text('標題', { max: 120 }), required: true },
      category: { check: oneOf('分類', PHOTO_CATEGORIES), required: true },
      image_key: { check: mediaKey('照片', { nullable: false }), required: true },
      description: { check: text('說明', { min: 0, max: 300, multiline: true }), def: '' },
      visible: { check: flag('顯示'), def: 1 },
      sort_order: { check: sortOrder, def: 0 },
    },
    ignore: ['id', 'created_at', 'updated_at', 'url'],
  },
  // ---- 以下三種由 migrations/0004_site_data.sql 建立 ----
  schools: {
    fields: {
      name: { check: text('學校名稱', { max: 60 }), required: true },
      sort_order: { check: sortOrder, def: 0 },
    },
    ignore: ['id', 'created_at', 'updated_at'],
  },
  members: {
    fields: {
      name: { check: text('姓名', { max: 40 }), required: true },
      title: { check: text('職稱', { max: 40 }), required: true },
      sort_order: { check: sortOrder, def: 0 },
    },
    ignore: ['id', 'created_at', 'updated_at'],
  },
  specs: {
    fields: {
      label: { check: text('規格名稱', { max: 40 }), required: true },
      value: { check: text('規格內容', { max: 120 }), required: true },
      sort_order: { check: sortOrder, def: 0 },
    },
    ignore: ['id', 'created_at', 'updated_at'],
  },
};

/** 驗證 body。partial=true（PATCH）只檢查有給的欄位。回傳 { ok, value:{col:val} } 或 { ok:false, fields }。 */
export function validateContent(kind, body, { partial = false } = {}) {
  const schema = SCHEMAS[kind];
  const fields = {}, value = {};
  for (const k of Object.keys(body)) {
    if (!(k in schema.fields) && !schema.ignore.includes(k)) fields[k] = '不支援的欄位';
  }
  for (const [name, spec] of Object.entries(schema.fields)) {
    const given = Object.prototype.hasOwnProperty.call(body, name);
    if (!given) {
      if (partial) continue;
      if (spec.required) { fields[name] = '必填'; continue; }
      value[name] = spec.def;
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

/** 驗證 PUT /api/admin/settings 的 settings 物件。回傳 { ok, value:{key:string} } 或 { ok:false, fields }。 */
export function validateSettings(obj) {
  const fields = {}, value = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, fields: { settings: '格式不正確' } };
  for (const [k, raw] of Object.entries(obj)) {
    const spec = Object.prototype.hasOwnProperty.call(SETTINGS, k) ? SETTINGS[k] : null;
    if (!spec) { fields[k] = '不支援的設定項目'; continue; }
    let v = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw;
    if (typeof v !== 'string') { fields[k] = '格式不正確'; continue; }
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(v)) { fields[k] = '不可包含控制字元'; continue; }
    v = v.trim();
    const max = spec.max || 200;
    if (v.length > max) { fields[k] = `不可超過 ${max} 字`; continue; }
    if (v && spec.url && !isHttpUrl(v)) { fields[k] = '須為 http:// 或 https:// 開頭的網址'; continue; }
    if (v && spec.https && !(/^https:\/\//i.test(v) && isHttpUrl(v))) { fields[k] = '須為 https:// 開頭的網址'; continue; }
    if (v && spec.flag && v !== '0' && v !== '1') { fields[k] = '只能是 1（公開）或 0（不公開）'; continue; }
    value[k] = v;
  }
  if (!Object.keys(fields).length && !Object.keys(value).length) fields.settings = '沒有要更新的項目';
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, value };
}

/** 以檔案開頭位元組判斷圖片類型；不認得回 null（SVG、文字檔都會是 null）。 */
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a)
    return { ext: 'png', type: 'image/png' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  const ascii = (from, n) => String.fromCharCode(...b.slice(from, from + n));
  if (b.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return { ext: 'gif', type: 'image/gif' };
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}
