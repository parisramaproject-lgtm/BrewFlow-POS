# Periode Laporan & Arus Kas (Akrual vs Kas)

Dokumen ini menjelaskan **tanggal mana yang dipakai** oleh laporan keuangan BrewFlow,
supaya angka Laba Rugi dan Arus Kas tidak tertukar.

## Ringkasan aturan

| Laporan | Dasar tanggal | Arti |
|---|---|---|
| Laba Rugi / Beban | `purchase_date` | Beban diakui saat nota/transaksi terjadi (akrual). |
| Arus Kas keluar | `paid_at` (fallback `purchase_date`) | Uang dianggap keluar saat benar-benar dibayar. |
| Pembelian tempo belum lunas | tidak masuk kas | Tetap masuk beban, tetapi **tidak** mengurangi kas. |
| Pembelian langsung lunas (`cash_immediate`) | `purchase_date` | `paid_at` wajib sama dengan tanggal nota; `Tanggal Pelunasan` dari impor diabaikan untuk term ini. |
| Pembelian sumber Owner Lain / Dana Talang | tidak masuk kas kafe | Tetap menjadi beban akrual, tetapi tidak mengurangi kas kafe, pengeluaran per metode, maupun saldo QRIS/Tunai. |
| Petty Cash | `transaction_date` | Uang keluar saat kasir membelanjakan. |
| Penjualan POS | `orders.created_at` | Omzet diakui saat order selesai. |

## Contoh: pengeluaran November dibayar Desember

- Nota: 20 November, Rp 300.000, tempo.
- Dibayar: 5 Desember.

Hasil di BrewFlow:

- **Laba Rugi November**: beban Rp 300.000 (akrual).
- **Arus Kas November**: tidak ada kas keluar untuk nota ini.
- **Arus Kas Desember**: kas keluar Rp 300.000 (saat `paid_at`).

Ini standar yang benar: beban mengikuti periode terjadinya, kas mengikuti periode pembayaran.

## Data lama tanpa `paid_at`

Sebagian pembelian lama tidak punya `paid_at` (di data live: 250 dari 266 pembelian
lunas). Untuk data seperti ini sistem memakai `purchase_date` sebagai fallback, supaya
angka kas tidak hilang. Pembelian baru selalu mengisi `paid_at` saat ditandai lunas.

## Sumber dana non-kas kafe

Pembelian dengan sumber dana `owner_lain` (dana pribadi/partner owner) dan
`dana_talang` (ditalangi pihak lain) tetap dicatat sebagai beban di Laba Rugi
(akrual), tetapi **bukan** kas keluar kafe. Karena itu pembelian tersebut
dikecualikan dari:

- `totalCashOutflow` dan arus kas bersih,
- `expenseByPaymentMethod` (pengeluaran per metode bayar),
- saldo akhir QRIS & Tunai per periode.

Pembelian dengan sumber `kas_cafe` dan `keuntungan_cafe` tetap mengurangi kas
kafe. Saat pembelian sudah dibayar diedit dan `payment_method`-nya berubah,
`settlement_payment_method` ikut disinkronkan ke metode baru.

## HPP historis & fallback nama menu

HPP per item pesanan memakai snapshot `unit_hpp` saat checkout bila nilainya
valid. Snapshot dianggap rusak bila `<= 0` atau jauh di atas HPP resep saat ini
(mis. data migrasi ±Rp 2,96 juta/cup) dan akan dihitung ulang dari resep menu ×
harga beli bahan terakhir. Bila `menu_id` item lama kosong/NULL, menu dicari
berdasarkan `menu_name` yang dinormalisasi (huruf kecil, huruf & angka saja)
beserta alias nama menu historis. Snapshot valid tetap dipertahankan.

## Petty Cash tidak dihitung dua kali

Saat Owner mengonfirmasi pengeluaran Petty Cash, sistem membuat satu baris pembelian
otomatis dengan nomor nota = `reference_number` petty cash. Karena itu, laporan bulanan:

1. mengeluarkan pembelian ber-nomor petty cash dari rekap pembelian, dan
2. menghitungnya sekali lewat ringkasan Petty Cash.

Sebelum perbaikan, keduanya dijumlahkan sehingga beban dan kas keluar bulanan
**lebih besar dari seharusnya**.

## Perubahan terkait

- `src/utils/financeAnalytics.ts` — `totalCashOutflow` memakai `paid_at`; tambah
  `totalPurchaseAccrual` dan `unpaidPurchaseTotal`.
- `src/utils/excelExport.ts` — laporan bulanan tidak menghitung petty cash dua kali
  dan memakai `paid_at` untuk arus kas.
- `supabase/20261209_p1_finance_integrity.sql` — unique index nomor nota + guard
  keranjang kosong pada RPC checkout.

## Catatan untuk akuntan

Laporan ini masih **manajemen**, belum setara SAK EMKM penuh: belum ada Neraca,
Laporan Perubahan Ekuitas, klasifikasi arus kas operasi/investasi/pendanaan, jurnal
umum, dan akuntansi PPN formal. Angka Laba Rugi dan Arus Kas sudah dipisahkan
basisnya, tetapi belum menjadi laporan keuangan resmi.
