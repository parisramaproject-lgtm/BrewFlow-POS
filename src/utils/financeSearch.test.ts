import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  FinanceActivityLogEntry,
  PettyCashTransaction,
  PurchaseRecord,
} from '../types';
import type { UnifiedIncomeRow } from './financeAnalytics';
import { getExpenseCategoryLabel } from './expenseCategories';
import { getFundingSourceLabel } from './expenseTempo';
import {
  buildActivityLogSearchText,
  buildIncomeRowSearchText,
  buildPettyCashSearchText,
  buildPurchaseSearchText,
  matchesFinanceDateRange,
  matchesFinanceSearch,
  normalizeFinanceSearchText,
  toFinanceLocalDateKey,
} from './financeSearch';

const SAMPLE_PURCHASE: PurchaseRecord = {
  id: 'po-1',
  expense_category: 'pembelian_bahan_baku',
  supplier_name: 'Toko Sumber Makmur',
  payee_type: 'supplier',
  invoice_number: '80S-20261106-010',
  total_cost: 92000,
  payment_method: 'cash',
  payment_source: 'kas_cafe',
  payment_term: 'cash_immediate',
  payment_status: 'paid',
  due_date: '2026-11-20',
  paid_at: '2026-11-06T12:00:00',
  paid_by_name: 'Ipan Maulana',
  settlement_payment_method: 'transfer',
  settlement_notes: 'BCA a.n Toko',
  purchase_channel: 'marketplace',
  marketplace_name: 'Shopee',
  subtotal_before_discount: 100000,
  total_item_discount: 5000,
  marketplace_voucher_discount: 3000,
  shipping_cost: 8000,
  service_fee: 2000,
  notes: 'MONTOYA 330',
  purchased_by_name: 'Kasir Rina',
  purchase_date: '2026-11-06T12:00:00',
  items: [
    {
      id: 'item-1',
      inventory_item_id: 'inv-susu',
      item_name: 'Susu UHT',
      unit: 'liter',
      quantity: 2,
      unit_price: 25000,
      package_count: 2,
      package_size: 1,
      package_label: 'kotak',
      invoice_line_price: 50000,
      item_discount: 2500,
      net_line_total: 47500,
      stock_unit: 'ml',
      stock_conversion_factor: 1000,
      stock_quantity: 2000,
      stock_unit_price: 25,
    },
  ],
};

const SAMPLE_PETTY_CASH: PettyCashTransaction = {
  id: 'pc-1',
  reference_number: 'PC-20261228-003',
  entry_type: 'expense',
  category: 'kebersihan_operasional',
  title: 'Sabun Cuci Piring',
  recipient: 'Warung Bu Tini',
  amount: 45000,
  transaction_date: '2026-12-28T14:30:00',
  recorded_by_id: 'cashier-1',
  recorded_by_name: 'Rina Kasir',
  recorded_by_role: 'cashier',
  receipt_note: 'Struk 001',
  notes: 'Beli mendadak',
  finance_approval_status: 'confirmed',
  finance_confirmed_by_name: 'Ipan Maulana',
  finance_confirmed_at: '2026-12-28T16:00:00',
  finance_confirmation_note: 'Sesuai nota',
  linked_finance_record_id: 'po-linked-9',
};

test('normalizeFinanceSearchText and toFinanceLocalDateKey normalize common input variants', () => {
  assert.equal(normalizeFinanceSearchText('  Café RÉSUMÉ  '), '  cafe resume  ');
  assert.equal(toFinanceLocalDateKey('2026-11-06'), '2026-11-06');
  assert.equal(toFinanceLocalDateKey('2026-11-06T23:30:00'), '2026-11-06');
  assert.equal(toFinanceLocalDateKey(''), '');
  assert.equal(toFinanceLocalDateKey('bukan tanggal'), '');
});

test('matchesFinanceSearch handles case, punctuation, compact numbers/refs, multi-token, and diacritics', () => {
  const haystack = 'Nota 80S-20261106-010 · MONTOYA 330 · Rp 92.000 · Café Résumé';

  assert.equal(matchesFinanceSearch(haystack, ''), true);
  assert.equal(matchesFinanceSearch(haystack, '   '), true);
  assert.equal(matchesFinanceSearch(haystack, '80s-20261106-010'), true);
  assert.equal(matchesFinanceSearch(haystack, '80s20261106010'), true);
  assert.equal(matchesFinanceSearch(haystack, 'monto'), true);
  assert.equal(matchesFinanceSearch(haystack, 'monto 92000'), true);
  assert.equal(matchesFinanceSearch(haystack, 'rp 92.000 resume cafe'), true);
  assert.equal(matchesFinanceSearch(haystack, '92001'), false);
  assert.equal(matchesFinanceSearch(haystack, 'monto 331'), false);
});

test('buildPurchaseSearchText covers every detail field, label, formatted nominal, and date', () => {
  const text = buildPurchaseSearchText(SAMPLE_PURCHASE);

  const expectedMatches = [
    '80S-20261106-010',
    '80s20261106010',
    'Toko Sumber Makmur',
    getExpenseCategoryLabel(SAMPLE_PURCHASE.expense_category),
    'Supplier / Vendor',
    'marketplace',
    'Shopee',
    'Rp 92.000',
    '92000',
    'Tunai / Kas Kedai',
    'Transfer Bank',
    'Kas Kedai',
    getFundingSourceLabel(SAMPLE_PURCHASE.payment_source),
    'Sudah Dibayar',
    'Lunas',
    'Tempo',
    'Ipan Maulana',
    'Kasir Rina',
    'BCA a.n Toko',
    'MONTOYA 330',
    '2026-11-06',
    '06/11/2026',
    '20261106',
    '2026-11-20',
    '20/11/2026',
    'Rp 100.000',
    'Rp 5.000',
    'Rp 3.000',
    'Rp 8.000',
    'Rp 2.000',
    'Susu UHT',
    'liter',
    'Rp 25.000',
    '25000',
    'kotak',
    '2 kemasan',
    'Rp 47.500',
    'Konversi Stok',
    'ml',
    '1000',
    '2000',
  ];

  for (const query of expectedMatches) {
    assert.equal(
      matchesFinanceSearch(text, query),
      true,
      `expected purchase search to match "${query}"`
    );
  }

  assert.equal(matchesFinanceSearch(text, 'tidak-ada-di-detail'), false);

  const cashImmediateText = buildPurchaseSearchText({
    ...SAMPLE_PURCHASE,
    due_date: undefined,
  });
  assert.equal(matchesFinanceSearch(cashImmediateText, 'Langsung Lunas'), true);
  assert.equal(matchesFinanceSearch(cashImmediateText, 'cash_immediate'), true);

  const unpaidText = buildPurchaseSearchText({
    ...SAMPLE_PURCHASE,
    payment_status: 'unpaid',
    payment_term: 'tempo',
    paid_at: undefined,
  });
  assert.equal(matchesFinanceSearch(unpaidText, 'Belum Dibayar'), true);
  assert.equal(matchesFinanceSearch(unpaidText, 'unpaid'), true);
  assert.equal(matchesFinanceSearch(unpaidText, 'Sudah Dibayar'), false);
});

test('matchesFinanceDateRange filters inclusively by local calendar date and excludes invalid dates only when bounded', () => {
  assert.equal(matchesFinanceDateRange('2026-11-06T12:00:00'), true);
  assert.equal(matchesFinanceDateRange('', ''), true);
  assert.equal(matchesFinanceDateRange('bukan tanggal'), true);

  assert.equal(matchesFinanceDateRange('2026-11-06T12:00:00', '2026-11-06', '2026-11-06'), true);
  assert.equal(matchesFinanceDateRange('2026-11-06', '2026-11-01', '2026-11-30'), true);
  assert.equal(matchesFinanceDateRange('2026-11-06', '2026-11-07', ''), false);
  assert.equal(matchesFinanceDateRange('2026-11-06', '', '2026-11-05'), false);
  assert.equal(matchesFinanceDateRange('2026-12-01', '2026-12-01', ''), true);
  assert.equal(matchesFinanceDateRange('2026-11-30', '', '2026-11-30'), true);
  assert.equal(matchesFinanceDateRange('bukan tanggal', '2026-11-01', ''), false);
  assert.equal(matchesFinanceDateRange(null, '', '2026-11-30'), false);
});

test('buildPettyCashSearchText covers petty cash table/card fields, status, nominal, and dates', () => {
  const text = buildPettyCashSearchText(SAMPLE_PETTY_CASH);

  const expectedMatches = [
    'PC-20261228-003',
    'pc20261228003',
    'Sabun Cuci Piring',
    'Kebersihan & Perlengkapan',
    'Warung Bu Tini',
    'Struk 001',
    'Beli mendadak',
    'Rp 45.000',
    '45000',
    '2026-12-28',
    '28/12/2026',
    'Rina Kasir',
    'Kasir',
    'Terkonfirmasi',
    'Ipan Maulana',
    'Sesuai nota',
    'po-linked-9',
    'Pengeluaran',
  ];

  for (const query of expectedMatches) {
    assert.equal(
      matchesFinanceSearch(text, query),
      true,
      `expected petty cash search to match "${query}"`
    );
  }

  assert.equal(matchesFinanceSearch(text, 'menunggu owner'), false);

  const pendingTopUp: PettyCashTransaction = {
    ...SAMPLE_PETTY_CASH,
    id: 'pc-2',
    reference_number: 'PC-SHF-20261229-001',
    entry_type: 'topup',
    category: 'lainnya',
    title: 'Modal Awal Shift',
    finance_approval_status: 'pending',
    finance_confirmed_by_name: undefined,
  };
  const pendingText = buildPettyCashSearchText(pendingTopUp);
  assert.equal(matchesFinanceSearch(pendingText, 'Penambahan Saldo'), true);
  assert.equal(matchesFinanceSearch(pendingText, 'Menunggu Owner'), true);
  assert.equal(matchesFinanceSearch(pendingText, 'Modal Awal Shift'), true);
  assert.equal(matchesFinanceSearch(pendingText, 'topup'), true);
});

test('buildIncomeRowSearchText and buildActivityLogSearchText cover amounts, labels, actors, and dates', () => {
  const incomeRow: UnifiedIncomeRow = {
    id: 'inc-1',
    sourceType: 'manual',
    date: '2026-12-26T10:00:00',
    reference: 'INC-20261226-756',
    categoryLabel: 'Investor',
    categoryId: 'investor',
    sourceName: 'Bpk. Hendra',
    paymentMethod: 'Tunai',
    amount: 439000,
    recordedBy: 'Ipan Maulana',
    notes: 'Order 2 Desember 2026 QRIS',
  };
  const incomeText = buildIncomeRowSearchText(incomeRow);
  assert.equal(matchesFinanceSearch(incomeText, 'Bpk. Hendra'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'INC-20261226-756'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'inc20261226756'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'Rp 439.000'), true);
  assert.equal(matchesFinanceSearch(incomeText, '439000'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'Tunai'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'Non-Penjualan'), true);
  assert.equal(matchesFinanceSearch(incomeText, '2026-12-26'), true);
  assert.equal(matchesFinanceSearch(incomeText, '26/12/2026'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'QRIS'), true);
  assert.equal(matchesFinanceSearch(incomeText, 'tidak-ada'), false);

  const log: FinanceActivityLogEntry = {
    id: 'log-1',
    action: 'edit',
    target_type: 'expense',
    record_id: 'po-1',
    reference_number: '80S-20261106-010',
    record_title: 'Pembelian Bahan Baku',
    amount_before: 100000,
    amount_after: 92000,
    summary: 'Nominal diubah',
    actor_id: 'owner-1',
    actor_name: 'Ipan Maulana',
    actor_role: 'owner',
    created_at: '2026-12-29T09:15:00',
  };
  const logText = buildActivityLogSearchText(log);
  assert.equal(matchesFinanceSearch(logText, 'Ipan Maulana'), true);
  assert.equal(matchesFinanceSearch(logText, 'Diedit'), true);
  assert.equal(matchesFinanceSearch(logText, 'Dihapus'), false);
  assert.equal(matchesFinanceSearch(logText, 'Pengeluaran'), true);
  assert.equal(matchesFinanceSearch(logText, 'Rp 100.000'), true);
  assert.equal(matchesFinanceSearch(logText, 'Rp 92.000'), true);
  assert.equal(matchesFinanceSearch(logText, 'Nominal diubah'), true);
  assert.equal(matchesFinanceSearch(logText, '2026-12-29'), true);
  assert.equal(matchesFinanceSearch(logText, '29/12/2026'), true);
});
