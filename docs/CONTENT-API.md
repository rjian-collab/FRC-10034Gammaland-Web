# 內容管理 API 規格（後台可編輯公告／贊助商／照片／網站設定）

這份是前後端共用的約定。三個部分各自開發：**後端**（src/、migrations/）、**後台介面**（public/admin/content.*）、**公開網站**（public/js/content.js 與各頁）。

## 資料來源與備援
- 內容存在 D1（資料表見下），圖片存在 R2（bucket `gammaland-media`，binding `MEDIA`）。
- 公開網站讀 `GET /api/content`；讀不到（離線、預覽環境、API 壞掉）時，一律退回 `public/data.js` 的預設內容，頁面不能壞。
- 登入：沿用既有 Cloudflare Access ＋ `ADMIN_EMAILS`（可寫）／`VIEWER_EMAILS`（唯讀）。寫入需要 `admin` 角色，viewer 一律 403。寫入要同源檢查（沿用 `checkSameOrigin`）並寫 `audit_log`。

## 資料表（migrations/0002_content.sql）
```
news(id INTEGER PK AUTOINCREMENT, title TEXT NOT NULL, date TEXT NOT NULL /*YYYY-MM-DD*/, summary TEXT NOT NULL,
     content TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
sponsors(id INTEGER PK AUTOINCREMENT, name TEXT NOT NULL, logo_key TEXT /*R2 key，可空*/, url TEXT /*可空，須 http(s)*/,
     tier TEXT NOT NULL DEFAULT 'undecided' CHECK(tier IN ('partner','silver','platinum','chief','undecided')),
     amount INTEGER /*NT$，可空，>=0*/, visible INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
photos(id INTEGER PK AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('competition','outreach','build','team')),
     image_key TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', visible INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
site_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)
```
贊助商 `tier` 為募資計畫四級加「其他」（顯示名稱：partner=合作夥伴、silver=白銀、platinum=柏金、chief=首席、undecided=其他；0003 migration 已把舊值 cub/crystal/guardian/polar 依序轉成 partner/silver/platinum/chief）。

## site_settings 允許的 key（白名單，其餘一律 400）
`contact_email`, `member_count`（文字，如 `15+`）, `stat_schools`, `stat_students`, `stat_hours`（文字，如 `11`、`300+`、`150+`）,
`social_instagram`, `social_facebook`, `social_github`, `social_youtube`（需 http(s) 或空字串）,
`bank_name`, `bank_code`, `bank_account`, `bank_holder`。另有 `link_onshape`, `link_github`, `members_public`（見文末 0004 章節）；`stats_updated_at` 由後端寫入、不可手動送。每個值最長 200 字，不得含控制字元；空字串＝清除（公開 API 就不回傳該 key，網站退回 data.js 預設）。

## 公開 API（不需登入）
`GET /api/content` → 200
```json
{ "ok": true,
  "news":     [ { "id": 1, "title": "", "date": "2026-12-01", "summary": "", "content": "", "pinned": false } ],
  "sponsors": [ { "id": 1, "name": "", "logo": "/media/<key>" , "url": "", "tier": "crystal", "amount": 50000 } ],
  "photos":   [ { "id": 1, "title": "", "category": "build", "url": "/media/<key>", "description": "" } ],
  "settings": { "contact_email": "...", "stat_schools": "11" }
}
```
- news：只回 `published=1`，排序：pinned 先、再 date 新到舊；最多 50 筆。
- sponsors：只回 `visible=1`；排序：amount 大到小（NULL 當 0）→ sort_order 小到大 → id；`logo`/`url`/`amount` 沒有時為 `null`。
- photos：只回 `visible=1`；排序：sort_order 小到大 → id 新到舊。
- settings：只含已設定且非空的 key。
- 回應標頭：`Cache-Control: public, max-age=60, stale-while-revalidate=300`。

`GET /media/<key>` → 從 R2 回圖片，`Content-Type` 由儲存的 contentType 決定，`Cache-Control: public, max-age=31536000, immutable`，加 `X-Content-Type-Options: nosniff`；key 只允許 `[a-z0-9/_-]+\.(png|jpg|webp|gif)`；不存在 404。

## 後台 API（`/api/admin/...`，需 Access；GET viewer 可讀，其餘需 admin）
| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/admin/content/news`、`/sponsors`、`/photos` | 列出全部（含未發佈／隱藏），欄位為資料表原樣＋`logo`/`url` 組好的圖片網址；排序同公開 API 但包含隱藏項 |
| POST | 同上 | 建立，body 為 JSON（欄位見資料表，id／時間由伺服器產生）→ `{ok:true,id}` |
| PATCH | `/api/admin/content/{news\|sponsors\|photos}/:id` | 部分更新 → `{ok:true}`；找不到 404 |
| DELETE | `/api/admin/content/{news\|sponsors\|photos}/:id` | 刪除（若有圖片，同時刪 R2 檔）→ `{ok:true}` |
| POST | `/api/admin/content/{sponsors\|photos}/reorder` | body `{ids:[3,1,2]}` → 依序寫入 sort_order（0,1,2…） |
| GET | `/api/admin/settings` | `{ok:true,settings:{key:value...}}`（含全部白名單 key，未設定給空字串）與 `keys` 說明清單 |
| PUT | `/api/admin/settings` | body `{settings:{key:value}}`，只更新有給的 key |
| POST | `/api/admin/upload` | `multipart/form-data`，欄位 `file`（≤ 5 MB；只收 png／jpeg／webp／gif，用檔案開頭位元組驗證，不信任副檔名與 Content-Type；不收 SVG）→ `{ok:true,key:"…",url:"/media/…"}`；key 為伺服器隨機產生，如 `u/2026/12/<隨機>.jpg` |

驗證（伺服器端，前端也要做同樣檢查）：title/name 1–120 字、summary 1–300 字、content ≤ 5000 字、description ≤ 300 字、date 必須是有效 `YYYY-MM-DD`、url 必須 `http://` 或 `https://` 且 ≤ 300 字、amount 為 0–100000000 的整數或 null、tier／category 在列舉內。所有文字存入前去控制字元、trim。輸出給前端的字串一律由前端用 textContent 渲染（不可 innerHTML）。

## 合作學校／隊員名單／機器人規格／連結（migration 0004_site_data.sql）
資料表（都有 `id`、`sort_order`、`created_at`、`updated_at`，索引 `(sort_order, id)`）：
```
schools(name TEXT NOT NULL ≤60)
members(name TEXT NOT NULL ≤40, title TEXT NOT NULL ≤40)
specs(label TEXT NOT NULL ≤40, value TEXT NOT NULL ≤120)
```
- 後台 API 與公告／贊助商相同格式：`GET/POST /api/admin/content/{schools|members|specs}`（`{ok:true,items:[…]}`、`{ok:true,id}`）、`PATCH/DELETE …/:id`、`POST …/reorder`（`{ids:[…]}`）。排序一律 `sort_order ASC, id ASC`；新增時沒給 `sort_order` 就排在最後。未知欄位 400、viewer 寫入 403、同源檢查、寫 `audit_log`（`create:schools` 等）。
- 公開 `GET /api/content` 多三個**只在有資料時才出現**的 key（沒資料＝不輸出，網站退回預設）：
  `schools: [{id,name}]`、`specs: [{id,label,value}]`、`members: [{id,name,title}]`。
  **members 只有在 `members_public = '1'` 時才輸出**（預設不公開）。
- 網站「合作學校數」：`schools` 有資料時，前端用筆數取代 `stat_schools`；名單是空的才用 `stat_schools`（再退回 data.js）。
- site_settings 新增 key：`link_onshape`（CAD）、`link_github`（程式碼）：只收 `https://` 開頭、≤300 字，空字串＝清除；`members_public`：`'1'`／`'0'`（預設不公開，空字串視同 0）。
- `stats_updated_at`（YYYY-MM-DD，台灣日期）：**唯讀**，不在可寫白名單，使用者送了回 400；後端在 `stat_schools`／`stat_students`／`stat_hours` 的值真的改變，或合作學校名單新增／修改／刪除時自動寫入。公開 API 的 `settings` 與 `GET /api/admin/settings` 都會回傳它（沒有值就不回／回空字串）。前台顯示「統計至 YYYY-MM-DD」。
- 前端 `public/js/content.js`（localStorage 快取 `gl-content-v2`）合併後提供 `GLContent.data.schools`、`.members`、`.robotSpecs`（details 取後台規格、`cadLink`／`codeLink` 只取 `link_*` 設定）；頁面用 `data-gl-schools`、`data-gl-members`、`data-gl-stats-updated` 屬性標出要填入的區塊（沒資料自動 hidden）。

---

## 文章（migrations/0005_articles.sql、src/articles-api.js）
用來寫長文章（技術分享、比賽心得、活動紀錄）。內文存 Markdown，前台由 `public/js/markdown.js`（自製、不依賴外部套件）用 DOM API 安全渲染，不使用 innerHTML。

### 資料表
```
articles(id INTEGER PK AUTOINCREMENT, slug TEXT NOT NULL UNIQUE /*小寫英數與連字號，3–60 字，不能 - 開頭或結尾*/,
     title TEXT NOT NULL /*≤120*/, summary TEXT NOT NULL DEFAULT '' /*≤200，列表與 SEO description*/,
     cover_key TEXT /*R2 key，可空*/, body TEXT NOT NULL DEFAULT '' /*Markdown，≤40000 字*/,
     status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
     published_at TEXT /*第一次發佈的時間（ISO）；草稿可空*/, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)
```
- 發佈時若沒有 `published_at`，由伺服器補上現在時間；之後改回草稿再發佈不會改日期。也可在後台指定發佈日期（`YYYY-MM-DD`，存成當天台灣中午）。
- 封面與內文插圖都用既有的 `POST /api/admin/upload` 上傳，網址是 `/media/<key>`；內文用 `![說明](/media/<key>)`。換封面或刪文章時，舊封面檔一併從 R2 刪除；內文插圖可能被別處使用，不會自動刪。

### 公開 API（不需登入，只能 GET）
| 路徑 | 說明 |
|---|---|
| `GET /api/articles?limit=N` | 只回 `published`，依 `published_at` 新到舊（再依 id）。`limit` 預設與上限都是 50。回 `{ok:true, articles:[{slug,title,summary,cover,published_at}]}`；`cover` 沒有時為 `null`。資料表不存在時回空陣列。 |
| `GET /api/articles/<slug>` | 回 `{ok:true, article:{slug,title,summary,cover,body,published_at,updated_at}}`；草稿、不存在、slug 格式不對一律 404 `{ok:false,error:"找不到文章"}`。 |
- 兩者都帶 `Cache-Control: public, max-age=60, stale-while-revalidate=300`（404 不快取）。

### 後台 API（需 Access；GET viewer 可讀，其餘需 admin；寫入要同源，並寫 `audit_log`）
| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/admin/articles` | 列出全部（含草稿），**不含 body**；欄位為資料表原樣＋`cover`（組好的圖片網址） |
| GET | `/api/admin/articles/:id` | 單篇（含 body）→ `{ok:true,item}`；找不到 404 |
| POST | `/api/admin/articles` | 建立。必填 `slug`、`title`；選填 `summary`、`cover_key`、`body`、`status`、`published_at` → `{ok:true,id}` |
| PATCH | `/api/admin/articles/:id` | 部分更新 → `{ok:true}`；找不到 404 |
| DELETE | `/api/admin/articles/:id` | 刪除（同時刪封面 R2 檔）→ `{ok:true}` |
- 錯誤：欄位驗證失敗 400（`fields` 指出哪個欄位）；`slug` 已被使用 409（`fields.slug`）；未知欄位 400；viewer／跨站 403；未登入 401。
- audit_log 動作名稱：`create:articles`、`update:articles`、`delete:articles`。

### 前台頁面（靜態檔，沒有動態路由）
- `/articles`（`public/articles.html`）：文章列表；首頁「最新文章」顯示最新 3 篇，沒有文章就整塊隱藏。
- `/article?s=<slug>`（`public/article.html`）：單篇。JS 動態更新 `<title>`、description、`og:*`、`twitter:*`、canonical，並注入 JSON-LD（Article）；找不到時顯示友善訊息、title 為「找不到文章」並加 `noindex`。
- Markdown 支援：標題 `#`～`###`（頁面上降一級，`#` 會變 `<h2>`）、段落、粗體、斜體、行內程式碼、程式碼區塊、引用、無序／有序清單（可巢狀）、連結、圖片、分隔線。其餘 HTML 一律顯示成文字。連結只允許 http／https／站內相對路徑（外部連結自動加 `rel="noopener noreferrer" target="_blank"`）；圖片只允許 `/media/` 或 `https://`，並加 `loading="lazy"`。
- 測試：`scripts/test-markdown.mjs`（渲染器與 XSS 字串）、`scripts/verify-api.mjs`（文章 API）。
