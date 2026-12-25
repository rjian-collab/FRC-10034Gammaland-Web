// 共用小工具：JSON 回應、錯誤、安全標頭。
export class ApiError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}

export function errorResponse(e) {
  const body = { ok: false, error: e.message };
  if (e.fields) body.fields = e.fields;
  return json(body, e.status);
}

/** 對所有回應加安全標頭；/api/* 另外不快取。 */
export function withSecurity(response, path) {
  const h = new Headers(response.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('X-Frame-Options', 'DENY');
  // 只允許本站資源；行內樣式先放行（前端可能用到），不允許行內 script。
  h.set('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
    "font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  // 公開的 /api/content 自己決定快取；其餘 /api、/admin 一律不快取
  if ((path.startsWith('/api/') || path.startsWith('/admin')) && !((path === '/api/content' || path.startsWith('/api/articles')) && h.has('Cache-Control'))) {
    h.set('Cache-Control', 'no-store');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: h });
}

/** 讀 body，超過 maxBytes 就丟 413；回傳字串。 */
export async function readLimited(request, maxBytes) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > maxBytes) throw new ApiError(413, '資料太大');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { reader.cancel().catch(() => {}); throw new ApiError(413, '資料太大'); }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  return new TextDecoder().decode(all);
}

/** 要求 Content-Type: application/json，解析成物件。 */
export async function readJson(request, maxBytes = 16384) {
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('application/json')) throw new ApiError(415, '請使用 application/json 傳送資料');
  const text = await readLimited(request, maxBytes);
  let body;
  try { body = JSON.parse(text); } catch { throw new ApiError(400, '資料格式錯誤'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, '資料格式錯誤');
  return body;
}

export const nowIso = () => new Date().toISOString();

export async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
