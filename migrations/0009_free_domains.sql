-- amc.web.id dan almuthi.web.id tidak lagi gratis; daftar gratis ada di FREE_TIER_DOMAINS (src/db.js).
UPDATE domains SET tier = 'premium', updated_at = strftime('%s','now') * 1000
WHERE domain IN ('amc.web.id', 'almuthi.web.id') AND (owner_user_id IS NULL OR owner_user_id = '');

UPDATE domains SET tier = 'free', updated_at = strftime('%s','now') * 1000
WHERE domain IN ('bluebot.biz.id', 'zizi.web.id', 'simanis.biz.id', 'amcreative.web.id', 'zaelzo.biz.id')
  AND (owner_user_id IS NULL OR owner_user_id = '');
