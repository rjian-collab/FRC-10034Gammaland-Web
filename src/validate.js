// 驗證與純函式（不碰資料庫、不用網路），方便用 node 直接測試。
// 規則：所有字串先去除前後空白與控制字元，再檢查長度與格式。

// 值對應（前台顯示文字，募資計畫四級）：partner=合作夥伴（NT$10,000 以下）、silver=白銀（10,000–99,999）、
// platinum=柏金（100,000–200,000）、chief=首席（200,000 以上）、undecided=還沒決定／其他。
// 值不可隨意改：D1 資料表有 CHECK 限制，要改需做 migration（見 migrations/0003_tiers_v2.sql）。
export const TIERS = ['partner', 'silver', 'platinum', 'chief', 'undecided'];
export const CONTACT_CATEGORIES = ['join', 'sponsor', 'media', 'other'];

const EMAIL_RE = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]{2,}$/;

/** 取字串：非字串回 null；去掉控制字元（保留換行）並 trim。 */
export function clean(v, { multiline = false } = {}) {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const re = multiline ? /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g;
  return v.replace(re, '').trim();
}

/** 今天的日期（台灣時間 UTC+8）YYYY-MM-DD；now 可注入以便測試。 */
export function todayTW(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// 小工具：加入一個必填字串欄位的檢查
function str(body, key, label, fields, { min = 1, max, multiline = false } = {}) {
  const v = clean(body[key], { multiline });
  if (v === null || v.length < min) { fields[key] = `請填寫${label}`; return ''; }
  if (v.length > max) { fields[key] = `${label}不可超過 ${max} 字`; return v; }
  return v;
}
function email(body, fields) {
  const v = str(body, 'email', 'Email', fields, { max: 120 });
  if (v && !fields.email && !EMAIL_RE.test(v)) fields.email = 'Email 格式不正確';
  return v.toLowerCase();
}
function bool(body, key, fields, label) {
  const v = body[key];
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') { fields[key] = `${label}格式不正確`; return false; }
  return v;
}
function consent(body, fields) {
  if (body.consent !== true) fields.consent = '請勾選同意個資使用聲明';
}
const result = (fields, value) =>
  Object.keys(fields).length ? { ok: false, fields } : { ok: true, value };

/** 蜜罐：website 欄位有填就是機器人 */
export function isHoneypot(body) {
  return typeof body.website === 'string' && body.website.trim() !== '';
}

export function validateDonation(body, now = new Date()) {
  const f = {};
  const name = str(body, 'name', '姓名', f, { max: 50 });
  const anonymous = bool(body, 'anonymous', f, '匿名選項');
  let amount = body.amount;
  if (typeof amount === 'string' && /^\d{1,7}$/.test(amount.trim())) amount = Number(amount.trim());
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) f.amount = '金額須為 1～1,000,000 的整數（新台幣）';
  const transferDate = clean(body.transferDate);
  if (!isRealDate(transferDate)) f.transferDate = '請填寫正確的匯款日期（YYYY-MM-DD）';
  else if (transferDate > todayTW(now)) f.transferDate = '匯款日期不可是未來';
  const last5 = clean(body.last5);
  if (!/^\d{5}$/.test(last5 || '')) f.last5 = '帳號後五碼須為 5 位數字';
  const em = email(body, f);
  const needReceipt = bool(body, 'needReceipt', f, '收據選項');
  let receiptTitle = clean(body.receiptTitle) || '';
  if (needReceipt) {
    if (!receiptTitle) f.receiptTitle = '需要收據時請填寫收據抬頭';
    else if (receiptTitle.length > 80) f.receiptTitle = '收據抬頭不可超過 80 字';
  } else receiptTitle = '';
  const publicThanks = bool(body, 'publicThanks', f, '公開致謝選項');
  consent(body, f);
  return result(f, { name, anonymous, amount, transferDate, last5, email: em, needReceipt, receiptTitle, publicThanks });
}

export function validateSponsor(body) {
  const f = {};
  const company = str(body, 'company', '公司／單位名稱', f, { max: 100 });
  let taxId = clean(body.taxId) || '';
  if (taxId && !/^\d{8}$/.test(taxId)) f.taxId = '統一編號須為 8 位數字';
  const contactName = str(body, 'contactName', '聯絡人', f, { max: 50 });
  const em = email(body, f);
  const phone = str(body, 'phone', '電話', f, { max: 20 });
  if (phone && !f.phone && !/^[0-9+\-()#\s]{6,20}$/.test(phone)) f.phone = '電話格式不正確';
  const tier = clean(body.tier);
  if (!TIERS.includes(tier)) f.tier = '請選擇贊助方案';
  const message = str(body, 'message', '訊息', f, { max: 2000, multiline: true });
  consent(body, f);
  return result(f, { company, taxId, contactName, email: em, phone, tier, message });
}

export function validateContact(body) {
  const f = {};
  const name = str(body, 'name', '姓名', f, { max: 50 });
  const em = email(body, f);
  const category = clean(body.category);
  if (!CONTACT_CATEGORIES.includes(category)) f.category = '請選擇聯絡類別';
  const message = str(body, 'message', '訊息', f, { max: 2000, multiline: true });
  consent(body, f);
  return result(f, { name, email: em, category, message });
}

// ---------- CSV ----------
/** CSV 欄位：防公式注入（開頭為 = + - @ Tab CR 加單引號）＋雙引號跳脫。 */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
/** columns: [{key,label}]；回傳含 UTF-8 BOM 的字串，Excel 才能正確開啟中文。 */
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c.key])).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

// ---------- 限流（記憶體版）----------
/**
 * 固定視窗限流。store 是 Map（key → {count, reset}）。
 * 限制：每個 Worker isolate 各自計數、重啟會歸零，不是全域精確限流，只擋基本濫用。
 * 回傳 true 代表放行。
 */
export function rateLimit(store, key, { limit = 5, windowMs = 60000, now = Date.now(), maxKeys = 5000 } = {}) {
  if (store.size > maxKeys) { // 避免記憶體無限成長
    for (const [k, v] of store) if (v.reset <= now) store.delete(k);
    if (store.size > maxKeys) store.clear();
  }
  const e = store.get(key);
  if (!e || e.reset <= now) { store.set(key, { count: 1, reset: now + windowMs }); return true; }
  if (e.count >= limit) return false;
  e.count++;
  return true;
}

/** 轉成 email 清單（小寫、去空白）。 */
export function parseEmailList(s) {
  return String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
}

/** 後台搜尋用：跳脫 LIKE 的 % _ \ */
export function likeEscape(s) {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}
