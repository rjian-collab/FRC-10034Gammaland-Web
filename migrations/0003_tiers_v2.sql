-- =====================================================================
-- Gammaland 官網 ── 資料庫結構 0003：贊助方案改為募資計畫四級
-- 舊代碼 → 新代碼：cub→partner、crystal→silver、guardian→platinum、polar→chief、undecided 不變
-- SQLite 無法直接改 CHECK，所以「建新表 → 搬資料（同時轉換代碼）→ 刪舊表 → 改名 → 重建索引」。
-- 影響兩張表：sponsor_inquiries（贊助洽詢）、sponsors（贊助商牆）。其他資料不動。
-- =====================================================================

-- ---------- sponsor_inquiries ----------
CREATE TABLE sponsor_inquiries_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT NOT NULL,
  company       TEXT NOT NULL,
  tax_id        TEXT,
  contact_name  TEXT NOT NULL,
  email         TEXT NOT NULL,
  phone         TEXT NOT NULL,
  tier          TEXT NOT NULL CHECK (tier IN ('partner','silver','platinum','chief','undecided')),
  message       TEXT NOT NULL,
  consent_at    TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
  note          TEXT
);
INSERT INTO sponsor_inquiries_new
  (id, created_at, company, tax_id, contact_name, email, phone, tier, message, consent_at, status, note)
SELECT id, created_at, company, tax_id, contact_name, email, phone,
  CASE tier WHEN 'cub' THEN 'partner' WHEN 'crystal' THEN 'silver' WHEN 'guardian' THEN 'platinum'
            WHEN 'polar' THEN 'chief' ELSE 'undecided' END,
  message, consent_at, status, note
FROM sponsor_inquiries;
DROP TABLE sponsor_inquiries;
ALTER TABLE sponsor_inquiries_new RENAME TO sponsor_inquiries;
CREATE INDEX IF NOT EXISTS idx_sponsor_status_created ON sponsor_inquiries(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sponsor_created ON sponsor_inquiries(created_at DESC);

-- ---------- sponsors ----------
CREATE TABLE sponsors_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  logo_key    TEXT,
  url         TEXT,
  tier        TEXT    NOT NULL DEFAULT 'undecided'
              CHECK (tier IN ('partner','silver','platinum','chief','undecided')),
  amount      INTEGER CHECK (amount IS NULL OR amount >= 0),
  visible     INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0,1)),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);
INSERT INTO sponsors_new
  (id, name, logo_key, url, tier, amount, visible, sort_order, created_at, updated_at)
SELECT id, name, logo_key, url,
  CASE tier WHEN 'cub' THEN 'partner' WHEN 'crystal' THEN 'silver' WHEN 'guardian' THEN 'platinum'
            WHEN 'polar' THEN 'chief' ELSE 'undecided' END,
  amount, visible, sort_order, created_at, updated_at
FROM sponsors;
DROP TABLE sponsors;
ALTER TABLE sponsors_new RENAME TO sponsors;
CREATE INDEX IF NOT EXISTS idx_sponsors_list ON sponsors(visible, sort_order, id);
