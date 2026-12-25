-- =====================================================================
-- Gammaland 官網 ── 資料庫結構 0004：合作學校名單／隊員名單／機器人規格表
-- 規格見 docs/CONTENT-API.md。時間一律存 UTC ISO 8601 文字。
-- 套用：npm run db:migrate:local ／ npx wrangler d1 migrations apply DB --remote
-- =====================================================================

-- 合作學校
CREATE TABLE IF NOT EXISTS schools (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schools_list ON schools(sort_order, id);

-- 隊員名單（是否公開由 site_settings.members_public 控制，預設不公開）
CREATE TABLE IF NOT EXISTS members (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  title       TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_members_list ON members(sort_order, id);

-- 機器人規格表（名稱＋內容）
CREATE TABLE IF NOT EXISTS specs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  label       TEXT    NOT NULL,
  value       TEXT    NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_specs_list ON specs(sort_order, id);
