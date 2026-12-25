-- =====================================================================
-- Gammaland 官網 ── 資料庫結構 0005：文章（技術分享、比賽心得、活動紀錄）
-- 規格見 docs/CONTENT-API.md 末尾「文章」。時間一律存 UTC ISO 8601 文字。
-- 套用：npm run db:migrate:local ／ npx wrangler d1 migrations apply DB --remote
-- =====================================================================
CREATE TABLE IF NOT EXISTS articles (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  slug         TEXT    NOT NULL,                                   -- 網址代稱：小寫英數與連字號，3–60 字
  title        TEXT    NOT NULL,
  summary      TEXT    NOT NULL DEFAULT '',                        -- 列表與 SEO description
  cover_key    TEXT,                                               -- R2 key，可空
  body         TEXT    NOT NULL DEFAULT '',                        -- Markdown，最多 40000 字
  status       TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at TEXT,                                               -- 第一次發佈的時間（草稿可空）
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_slug ON articles(slug);
CREATE INDEX IF NOT EXISTS idx_articles_list ON articles(status, published_at DESC, id DESC);
