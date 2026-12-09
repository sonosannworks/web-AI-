-- 2026/12 無料配布を4種類(居宅・施設・グループホーム・予防)に増やすための列追加
-- Turso: web-ai-support に1回だけ実行(プッシュより先に実行する)
ALTER TABLE gift_claims ADD COLUMN dl_shisetsu INTEGER NOT NULL DEFAULT 0; -- 施設ケアプランZIPのダウンロード回数
ALTER TABLE gift_claims ADD COLUMN dl_gh       INTEGER NOT NULL DEFAULT 0; -- グループホーム計画書ZIPのダウンロード回数
ALTER TABLE gift_claims ADD COLUMN dl_yobou    INTEGER NOT NULL DEFAULT 0; -- 介護予防プランZIPのダウンロード回数
