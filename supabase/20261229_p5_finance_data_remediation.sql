-- ============================================================================
-- P5 FINANCE DATA REMEDIATION (Koreksi Data Live Hasil Audit 29 Des 2026)
-- ============================================================================
-- Jalankan manual oleh Owner di Supabase Dashboard -> SQL Editor.
-- JANGAN `supabase db push`, JANGAN pakai `service_role`.
-- Script ini idempotent: aman dijalankan berulang (run kedua = 0 baris berubah).
--
-- Isi koreksi:
--   1. Semua pembelian "langsung lunas" (cash_immediate) non-petty yang
--      `paid_at`-nya kosong atau beda tanggal (WIB) dari `purchase_date`
--      (termasuk 115 baris batch impor + 1 baris 80S-20261106-010 Rp 92.000)
--      -> `paid_at = purchase_date` dan settlement method dilengkapi.
--   2. `settlement_payment_method` pembelian QRIS yang masih tertinggal
--      `transfer`/`debit` -> disinkronkan ke `qris`.
--   3. Harga beli inventory `Pineapple` (satuan gr) yang tercatat 29.000
--      (seharusnya 29 per gr) -> dikoreksi ke 29.
--   4. `menu_id` item pesanan November 2026 yang NULL -> dipetakan ke menu saat
--      ini (normalisasi nama + alias historis, sama dengan aturan aplikasi).
--   5. `unit_hpp` item pesanan November 2026 yang rusak (0/kosong atau
--      > Rp 1.000.000, mis. Rp 2,96 juta/cup) -> dihitung ulang dari resep menu
--      x harga beli bahan terakhir. Snapshot valid tidak diubah.
--
-- Catatan:
--   - `[BFMETA]` di `purchases.notes` tidak berisi `pa`/`sm` untuk baris target
--     (sudah diverifikasi saat audit). Guard `NOT LIKE '%"pa"%'` / `'%"sm"%'`
--     menjaga agar baris dengan metadata tersebut tidak "terlihat" terkoreksi
--     padahal aplikasi masih membaca metadata lama.
--   - Tidak ada RPC, trigger, atau perubahan skema di script ini.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. paid_at pembelian langsung lunas = purchase_date
-- ----------------------------------------------------------------------------
-- Batch impor 28 Des 2026 (110 baris) + batch 1 Des (3 baris) + 26 Des (2 baris)
-- yang `paid_at`-nya bergeser ke Desember, 126 baris batch yang `paid_at`-nya
-- masih NULL, dan 1 baris non-batch `80S-20261106-010` (nota 6 Nov, tercatat
-- lunas 1 Des Rp 92.000). Pembelian petty-linked (catatan diawali
-- "[Konfirmasi Petty Cash") dikecualikan karena tidak dihitung sebagai kas
-- keluar pembelian.
UPDATE public.purchases
SET paid_at = purchase_date,
    settlement_payment_method = coalesce(settlement_payment_method, payment_method)
WHERE payment_status = 'paid'
  AND payment_term = 'cash_immediate'
  AND coalesce(notes, '') NOT LIKE '[Konfirmasi Petty Cash%'
  AND coalesce(notes, '') NOT LIKE '%"pa"%'
  AND (
    paid_at IS NULL
    OR (paid_at AT TIME ZONE 'Asia/Jakarta')::date
       <> (purchase_date AT TIME ZONE 'Asia/Jakarta')::date
    OR settlement_payment_method IS NULL
  );

-- ----------------------------------------------------------------------------
-- 2. settlement_payment_method QRIS disinkronkan ke payment_method
-- ----------------------------------------------------------------------------
-- 19 pembelian (14 `transfer` + 5 `debit`, total Rp 6.576.392) punya
-- `payment_method = 'qris'` tetapi settlement masih metode lama.
UPDATE public.purchases
SET settlement_payment_method = 'qris'
WHERE payment_method = 'qris'
  AND payment_status = 'paid'
  AND settlement_payment_method IN ('transfer', 'debit')
  AND coalesce(notes, '') NOT LIKE '%"sm"%';

-- ----------------------------------------------------------------------------
-- 3. Harga beli inventory Pineapple (gr): 29.000 -> 29 per gr
-- ----------------------------------------------------------------------------
-- Harga 29.000 membuat HPP resep "Elektrick Pineapple" (74,5 gr) menjadi
-- Rp 2.170.189/cup; dengan harga 29/gr menjadi Rp 11.849/cup.
UPDATE public.inventory_items
SET last_purchase_price = 29,
    updated_at = now()
WHERE id = '58685d5c-c1ec-4dae-a395-dd2351a7b86f'
  AND name = 'Pineapple'
  AND unit = 'gr'
  AND last_purchase_price = 29000;

-- ----------------------------------------------------------------------------
-- 4. menu_id item pesanan November 2026 yang NULL (hanya yang cocok)
-- ----------------------------------------------------------------------------
-- Normalisasi sama dengan `normalizeMenuNameKey` di aplikasi:
-- huruf kecil, hanya huruf & angka. Nama yang cocok persis selalu diprioritaskan
-- sebelum alias historis.
-- Item yang tidak cocok (Cheese Roll 6 pcs, 80's Widow 1 pcs) dibiarkan NULL.
WITH alias_map(src_key, dst_key) AS (
  VALUES
    ('80ssunrice', '80ssunrise'),
    ('espressoshoot', 'espresso'),
    ('kacangmetepanggang', 'kacangmete'),
    ('leachytea', 'lycheetea'),
    ('lechycano', 'lycheecano'),
    ('matchalatte', 'matchalatte80s'),
    ('matchastrawberry', 'matchastrawberry80s'),
    ('mineral', 'airmineral'),
    ('mountblanc', 'montblanc')
),
menu_key_map AS (
  SELECT DISTINCT ON (menu_key) menu_key, menu_id
  FROM (
    SELECT regexp_replace(lower(m.name), '[^a-z0-9]+', '', 'g') AS menu_key,
           m.id AS menu_id
    FROM public.menus m
  ) x
  WHERE menu_key <> ''
  ORDER BY menu_key, menu_id
),
nov_items AS (
  SELECT oi.id,
         regexp_replace(lower(btrim(coalesce(oi.menu_name, ''))), '[^a-z0-9]+', '', 'g') AS raw_key
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.status = 'completed'
    AND o.created_at >= timestamptz '2026-11-01 00:00:00+07'
    AND o.created_at <  timestamptz '2026-12-01 00:00:00+07'
    AND oi.menu_id IS NULL
)
UPDATE public.order_items oi
SET menu_id = COALESCE(exact.menu_id, aliased.menu_id)
FROM nov_items n
LEFT JOIN menu_key_map exact ON exact.menu_key = n.raw_key
LEFT JOIN alias_map am ON am.src_key = n.raw_key
LEFT JOIN menu_key_map aliased ON aliased.menu_key = am.dst_key
WHERE oi.id = n.id
  AND COALESCE(exact.menu_id, aliased.menu_id) IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 5. unit_hpp item pesanan November 2026 yang rusak -> hitung ulang dari resep
-- ----------------------------------------------------------------------------
-- Hanya item dengan snapshot tidak valid (<= 0 atau > Rp 1.000.000) yang
-- dihitung ulang; snapshot valid dipertahankan sebagai HPP historis.
-- Rumus sama dengan `calculateMenuHpp`: round(sum(harga beli terakhir x qty resep)).
WITH menu_hpp AS (
  SELECT r.menu_id,
         round(
           coalesce(
             sum(coalesce(i.last_purchase_price, 0) * coalesce(r.quantity_needed, 0)),
             0
           )
         ) AS hpp
  FROM public.menu_recipes r
  JOIN public.inventory_items i ON i.id = r.inventory_item_id
  GROUP BY r.menu_id
)
UPDATE public.order_items oi
SET unit_hpp = mh.hpp
FROM public.orders o, menu_hpp mh
WHERE oi.order_id = o.id
  AND o.status = 'completed'
  AND o.created_at >= timestamptz '2026-11-01 00:00:00+07'
  AND o.created_at <  timestamptz '2026-12-01 00:00:00+07'
  AND oi.menu_id = mh.menu_id
  AND (oi.unit_hpp IS NULL OR oi.unit_hpp <= 0 OR oi.unit_hpp > 1000000)
  AND mh.hpp > 0
  AND mh.hpp <= 1000000;

COMMIT;

-- ============================================================================
-- VERIFIKASI (jalankan terpisah setelah script di atas sukses)
-- ============================================================================
-- 1) Pembelian langsung lunas (non-petty) yang paid_at-nya masih kosong / beda
--    tanggal WIB dari purchase_date / settlement method belum terisi:
--    harus 0 baris.
-- SELECT count(*) AS sisa_paid_at_beda
-- FROM public.purchases
-- WHERE payment_status = 'paid'
--   AND payment_term = 'cash_immediate'
--   AND coalesce(notes, '') NOT LIKE '[Konfirmasi Petty Cash%'
--   AND coalesce(notes, '') NOT LIKE '%"pa"%'
--   AND (
--     paid_at IS NULL
--     OR (paid_at AT TIME ZONE 'Asia/Jakarta')::date
--        <> (purchase_date AT TIME ZONE 'Asia/Jakarta')::date
--     OR settlement_payment_method IS NULL
--   );
--
-- 1b) Cek khusus baris 80S-20261106-010: paid_at harus 2026-11-06 (setara purchase_date).
-- SELECT invoice_number, purchase_date, paid_at, payment_method, settlement_payment_method
-- FROM public.purchases
-- WHERE invoice_number = '80S-20261106-010';
--
-- 2) Pembelian QRIS dengan settlement masih transfer/debit: harus 0 baris.
-- SELECT count(*) AS sisa_settlement_beda
-- FROM public.purchases
-- WHERE payment_method = 'qris'
--   AND payment_status = 'paid'
--   AND settlement_payment_method IN ('transfer', 'debit')
--   AND coalesce(notes, '') NOT LIKE '%"sm"%';
--
-- 3) Harga Pineapple: harus 29 (gr).
-- SELECT id, name, unit, last_purchase_price
-- FROM public.inventory_items
-- WHERE id = '58685d5c-c1ec-4dae-a395-dd2351a7b86f';
--
-- 4) Rekap November 2026 setelah koreksi:
--    menu_null = 7 (Cheese Roll 6 + 80's Widow 1), hpp_rusak = 0,
--    hpp_nol = 6 (Cheese Roll), total_hpp = 8289892.
-- SELECT
--   count(*) FILTER (WHERE oi.menu_id IS NULL) AS menu_null,
--   count(*) FILTER (WHERE oi.unit_hpp > 1000000) AS hpp_rusak,
--   count(*) FILTER (WHERE oi.unit_hpp <= 0) AS hpp_nol,
--   round(sum(oi.unit_hpp * oi.quantity)) AS total_hpp
-- FROM public.order_items oi
-- JOIN public.orders o ON o.id = oi.order_id
-- WHERE o.status = 'completed'
--   AND o.created_at >= timestamptz '2026-11-01 00:00:00+07'
--   AND o.created_at <  timestamptz '2026-12-01 00:00:00+07';
-- ============================================================================
