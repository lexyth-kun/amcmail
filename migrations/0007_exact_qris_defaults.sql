-- Upgrade default subscription QRIS assets to cropped exact-nominal 49k & 499k QR PNGs
UPDATE settings
SET value = '/assets/qris-premium-49k.png', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE key = 'sub_qris_premium' AND (value = '/assets/qris-amc.png' OR value = '');

UPDATE settings
SET value = 'true', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE key = 'sub_qris_premium_is_exact'
  AND EXISTS (SELECT 1 FROM settings WHERE key = 'sub_qris_premium' AND value = '/assets/qris-premium-49k.png');

UPDATE settings
SET value = '/assets/qris-ultra-499k.png', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE key = 'sub_qris_ultra' AND (value = '/assets/qris-amc.png' OR value = '');

UPDATE settings
SET value = 'true', updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE key = 'sub_qris_ultra_is_exact'
  AND EXISTS (SELECT 1 FROM settings WHERE key = 'sub_qris_ultra' AND value = '/assets/qris-ultra-499k.png');
