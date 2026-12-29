import type {
  EmployeeAllowanceLog,
  ExpenseCategoryId,
  ExpenseFundingSource,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  FinanceIncomeCategoryId,
  FinanceIncomeRecord,
  InventoryItem,
  MenuItem,
  OrderRecord,
  PettyCashFinanceApprovalStatus,
  PettyCashTransaction,
  PurchaseItemRecord,
  PurchaseRecord,
} from '../types';
import { getExpenseCategory, getExpenseCategoryLabel } from './expenseCategories';
import {
  getFundingSourceLabel,
  resolvePurchasePaymentSource,
  resolvePurchasePaymentStatus,
} from './expenseTempo';
import { resolvePettyCashApprovalStatus } from './pettyCash';
import { buildMenuHppLookup, resolveOrderItemUnitHpp } from './posCalculations';
import {
  getEffectiveStockQuantity,
  getPurchaseLineNetTotal,
  isMismatchedUnconvertedUnitForInventory,
} from './purchaseUnitConversion';

export interface FinanceIncomeCategoryDef {
  id: FinanceIncomeCategoryId;
  label: string;
  description: string;
  /** True when capital/equity injection (counted in Cash Inflow, separated from Operating Revenue) */
  isCapitalInjection: boolean;
}

export const FINANCE_INCOME_CATEGORIES: FinanceIncomeCategoryDef[] = [
  {
    id: 'investor',
    label: 'Dana Investor',
    description: 'Suntikan dana investasi, bagi hasil, atau pendanaan ekspansi kedai.',
    isCapitalInjection: true,
  },
  {
    id: 'tambahan_modal',
    label: 'Tambahan Modal Owner',
    description: 'Setoran modal pribadi owner untuk kas operasional atau pembelian aset.',
    isCapitalInjection: true,
  },
  {
    id: 'catering_event',
    label: 'Catering / Event / Pop-up',
    description: 'Pemasukan dari pesanan coffee cart, acara kantor, atau booth event.',
    isCapitalInjection: false,
  },
  {
    id: 'penjualan_biji_merch',
    label: 'Penjualan Biji / Merch B2B',
    description: 'Penjualan roasted beans grosir, botol literan B2B, atau merchandise di luar kasir.',
    isCapitalInjection: false,
  },
  {
    id: 'sewa_tempat_kolaborasi',
    label: 'Sewa Ruang / Kolaborasi',
    description: 'Pemasukan dari sewa ruang meeting, workshop, atau kolaborasi brand.',
    isCapitalInjection: false,
  },
  {
    id: 'pendapatan_lainnya',
    label: 'Pemasukan Lainnya',
    description: 'Cashback marketplace, refund supplier, penjualan barang bekas, dan lainnya.',
    isCapitalInjection: false,
  },
];

const INCOME_CATEGORY_MAP = new Map(FINANCE_INCOME_CATEGORIES.map((c) => [c.id, c]));

export function getFinanceIncomeCategory(id: FinanceIncomeCategoryId): FinanceIncomeCategoryDef {
  return INCOME_CATEGORY_MAP.get(id) ?? FINANCE_INCOME_CATEGORIES[FINANCE_INCOME_CATEGORIES.length - 1];
}

export function getFinanceIncomeCategoryLabel(id: FinanceIncomeCategoryId): string {
  return getFinanceIncomeCategory(id).label;
}

export type FinancePeriodPreset =
  | 'today'
  | '7d'
  | 'month'
  | 'all'
  | 'custom_month'
  | 'custom_range';

export interface FinancePeriodFilter {
  preset: FinancePeriodPreset;
  /** YYYY-MM when preset === 'custom_month' */
  customMonth?: string;
  /** YYYY-MM-DD (local, inclusive) when preset === 'custom_range' */
  startDate?: string;
  /** YYYY-MM-DD (local, inclusive) when preset === 'custom_range' */
  endDate?: string;
  now?: Date;
}

function toLocalYmd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function isTimestampInFinancePeriod(iso: string, filter: FinancePeriodFilter): boolean {
  if (filter.preset === 'all') return true;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  const now = filter.now ?? new Date();

  if (filter.preset === 'today') {
    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    );
  }

  if (filter.preset === '7d') {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
    return date.getTime() >= sevenDaysAgo.getTime() && date.getTime() <= now.getTime() + 86_400_000;
  }

  if (filter.preset === 'custom_range') {
    const ymd = toLocalYmd(date);
    if (filter.startDate && ymd < filter.startDate) return false;
    if (filter.endDate && ymd > filter.endDate) return false;
    return true;
  }

  if (filter.preset === 'custom_month' && filter.customMonth) {
    const [yStr, mStr] = filter.customMonth.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (!Number.isFinite(y) || !Number.isFinite(m)) return true;
    return date.getFullYear() === y && date.getMonth() + 1 === m;
  }

  // Default: current calendar month ('month')
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

/**
 * Batas awal/akhir periode lokal untuk perhitungan saldo kas periode, tunggakan,
 * dan talangan Owner. `null` berarti tanpa batas (preset `all`).
 */
export function resolveFinancePeriodBounds(
  filter: FinancePeriodFilter,
  nowInput?: Date
): { start: Date | null; end: Date | null } {
  if (filter.preset === 'all') return { start: null, end: null };
  const now = filter.now ?? nowInput ?? new Date();
  const startOfDay = (y: number, mZeroBased: number, d: number) =>
    new Date(y, mZeroBased, d, 0, 0, 0, 0);
  const endOfDay = (y: number, mZeroBased: number, d: number) =>
    new Date(y, mZeroBased, d, 23, 59, 59, 999);

  if (filter.preset === 'today') {
    return {
      start: startOfDay(now.getFullYear(), now.getMonth(), now.getDate()),
      end: endOfDay(now.getFullYear(), now.getMonth(), now.getDate()),
    };
  }

  if (filter.preset === '7d') {
    const start = startOfDay(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - 6);
    return {
      start,
      end: endOfDay(now.getFullYear(), now.getMonth(), now.getDate()),
    };
  }

  if (filter.preset === 'custom_range') {
    const start = filter.startDate ? new Date(`${filter.startDate}T00:00:00`) : null;
    const end = filter.endDate ? new Date(`${filter.endDate}T23:59:59.999`) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
    };
  }

  if (filter.preset === 'custom_month' && filter.customMonth) {
    const [yStr, mStr] = filter.customMonth.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (!Number.isFinite(y) || !Number.isFinite(m)) return { start: null, end: null };
    return {
      start: startOfDay(y, m - 1, 1),
      end: endOfDay(y, m, 0),
    };
  }

  return {
    start: startOfDay(now.getFullYear(), now.getMonth(), 1),
    end: endOfDay(now.getFullYear(), now.getMonth() + 1, 0),
  };
}

const CANCELLED_STATUS_TOKENS = new Set([
  'cancelled',
  'canceled',
  'void',
  'voided',
  'batal',
  'dibatalkan',
  'refunded',
  'refund',
]);

const CANCELLED_NOTE_PATTERN = /\[DIBATALKAN\b|\bdibatalkan\s+oleh\b/i;

/**
 * Normalizes raw order status (including legacy DB rows where cancellation was only stamped
 * into `notes` as `[DIBATALKAN oleh ...]`, or imported casing/Indonesian labels) into
 * strict `'completed' | 'draft' | 'cancelled'`.
 */
export function normalizeOrderStatus(
  rawStatus?: string | null,
  notes?: string | null
): 'draft' | 'completed' | 'cancelled' {
  const token = String(rawStatus ?? '').trim().toLowerCase();
  if (CANCELLED_STATUS_TOKENS.has(token)) {
    return 'cancelled';
  }
  if (notes && CANCELLED_NOTE_PATTERN.test(notes)) {
    return 'cancelled';
  }
  if (token === 'draft' || token === 'pending') {
    return 'draft';
  }
  return 'completed';
}

export function isOrderCancelled(
  order: Pick<OrderRecord, 'status' | 'notes'>
): boolean {
  return normalizeOrderStatus(order.status, order.notes) === 'cancelled';
}

export function isOrderRevenueEligible(
  order: Pick<OrderRecord, 'status' | 'notes'>
): boolean {
  return normalizeOrderStatus(order.status, order.notes) === 'completed';
}

export interface UnifiedIncomeRow {
  id: string;
  sourceType: 'pos_auto' | 'manual';
  date: string;
  reference: string;
  categoryLabel: string;
  categoryId: string;
  sourceName: string;
  paymentMethod: string;
  amount: number;
  recordedBy: string;
  notes?: string;
  /** Original manual record id (present when sourceType === 'manual') */
  manualRecordId?: string;
}

export interface ExpenseCategoryBreakdownRow {
  categoryId: ExpenseCategoryId;
  label: string;
  group: 'stock_asset' | 'operational';
  total: number;
  count: number;
}

export type ExpenseMethodLabel = 'QRIS' | 'Tunai' | 'Transfer Bank' | 'Kartu Debit';

export const EXPENSE_PAYMENT_METHOD_ORDER: ExpenseMethodLabel[] = [
  'QRIS',
  'Tunai',
  'Transfer Bank',
  'Kartu Debit',
];

export function resolveExpensePaymentMethodLabel(method?: string | null): ExpenseMethodLabel {
  if (method === 'qris') return 'QRIS';
  if (method === 'cash') return 'Tunai';
  if (method === 'debit') return 'Kartu Debit';
  return 'Transfer Bank';
}

export function createEmptyExpenseByPaymentMethod(): Record<ExpenseMethodLabel, number> {
  return { QRIS: 0, Tunai: 0, 'Transfer Bank': 0, 'Kartu Debit': 0 };
}

export interface CashMethodBalanceRow {
  method: 'qris' | 'cash';
  label: 'QRIS' | 'Tunai';
  /** Kas masuk metode ini pada periode terpilih (per bulan, tanpa saldo awal bulan sebelumnya). */
  periodInflow: number;
  periodOutflow: number;
  periodNetFlow: number;
  /** Sisa kas periode = periodInflow - periodOutflow (bukan akumulasi lintas bulan). */
  endingBalance: number;
}

export interface CashMethodEndingBalances {
  qris: CashMethodBalanceRow;
  cash: CashMethodBalanceRow;
}

export interface CashBalanceOrderInput {
  order_number: string;
  status?: string | null;
  notes?: string | null;
  payment_method?: string | null;
  total_amount: number;
  created_at: string;
}

export interface CashBalancePurchaseInput {
  invoice_number: string;
  total_cost: number;
  payment_status?: ExpensePaymentStatus;
  payment_method?: ExpensePaymentMethod;
  settlement_payment_method?: ExpensePaymentMethod;
  payment_source?: ExpenseFundingSource;
  paid_at?: string;
  purchase_date: string;
}

export interface CashBalanceIncomeInput {
  reference_number?: string | null;
  amount: number;
  payment_method?: string | null;
  income_date: string;
}

export interface CashBalancePettyCashInput {
  reference_number?: string | null;
  entry_type: 'expense' | 'topup';
  amount: number;
  transaction_date: string;
  finance_approval_status?: PettyCashFinanceApprovalStatus;
}

export interface CashBalanceLedgerInputs {
  orders: CashBalanceOrderInput[];
  purchases: CashBalancePurchaseInput[];
  financeIncomes: CashBalanceIncomeInput[];
  pettyCashTransactions: CashBalancePettyCashInput[];
}

export interface FinanceDashboardMetrics {
  // Pemasukan (Income)
  posSalesCount: number;
  posSalesGross: number;
  posSalesDiscount: number;
  posSalesTax: number;
  posSalesNetIncome: number; // Cash received from completed POS orders (total_amount)
  manualOperatingIncome: number; // Catering, B2B beans/merch, sewa ruang, lainnya
  manualCapitalIncome: number; // Investor + Tambahan Modal Owner
  manualTotalIncome: number;
  manualIncomeCount: number;
  totalCashInflow: number; // posSalesNetIncome + manualTotalIncome

  // HPP & Laba Kotor Penjualan
  salesHppCost: number;
  grossSalesProfit: number; // (posSalesNetIncome - posSalesTax) - salesHppCost
  grossMarginPercent: number;

  // Pengeluaran (Expenses & Purchases)
  purchaseCount: number;
  rawMaterialPurchases: number;
  packagingPurchases: number;
  assetPurchases: number;
  stockAndAssetPurchases: number; // raw + packaging + asset
  operatingExpenses: number; // gaji, sewa, listrik, promo, perawatan, dll. + pengeluaran petty cash
  /** Total pengeluaran petty cash non-ditolak pada periode (semua status konfirmasi). */
  pettyCashExpenseTotal: number;
  pettyCashExpenseCount: number;
  totalPurchaseDiscountSaved: number;
  /** Total pembelian (stok + aset + opex) apa pun status bayarnya — dasar Laba Rugi akrual. */
  totalPurchaseAccrual: number;
  /** Tunggakan: seluruh invoice pembelian belum lunas sampai akhir periode (termasuk bulan sebelumnya). */
  unpaidPurchaseTotal: number;
  outstandingPayableTotal: number;
  outstandingPayableCount: number;
  /** Kas keluar riil: hanya pembelian yang sudah dibayar. */
  totalCashOutflow: number;
  employeeAllowanceCount: number;
  employeeAllowanceHpp: number;

  // Keuntungan Kafe (HPP tetap terpisah dari Beban Operasional Kafe)
  /** Pendapatan Operasional = Penjualan ex-pajak + Pemasukan Non-Penjualan Operasional. */
  operatingRevenue: number;
  /** Laba Kotor = Pendapatan Operasional - HPP Penjualan. */
  cafeGrossProfit: number;
  /** Beban gaji karyawan dari transaksi kategori `gaji_karyawan` pada periode. */
  employeeSalaryExpense: number;
  /** Beban operasional lain (non-gaji, non-petty cash) dari transaksi pembelian operasional. */
  otherOperatingExpenses: number;
  /** Beban Operasional Kafe = gaji + operasional lain + petty cash + jatah karyawan (tanpa HPP penjualan). */
  cafeOperatingExpenses: number;
  /** Keuntungan Kafe = Laba Kotor - Beban Operasional Kafe. */
  cafeProfit: number;

  // Pengeluaran per Metode Bayar (hanya transaksi pembayaran riil)
  /** Seluruh pembelian sudah dibayar pada periode + petty cash (Tunai). Total = totalCashOutflow. */
  expenseByPaymentMethod: Record<ExpenseMethodLabel, number>;
  expenseByPaymentMethodTotal: number;

  /** Talangan Owner/pihak lain yang belum diganti: pembelian belum lunas dengan `paid_by_name` terisi. */
  unpaidOwnerAdvanceTotal: number;
  unpaidOwnerAdvanceCount: number;
  unpaidOwnerAdvancesByPayer: UnpaidOwnerAdvanceGroup[];

  // Saldo akhir QRIS & Tunai untuk periode terpilih (per bulan, bukan akumulasi lintas bulan)
  cashMethodBalances: CashMethodEndingBalances;

  // Laba Rugi & Arus Kas
  /** Operating P&L: (Penjualan ex-pajak + Pemasukan Non-Penjualan Operasional) - HPP Terjual - Biaya Operasional - Beban HPP Jatah Karyawan */
  operatingNetProfit: number;
  /** Net Cash Flow: Total Pemasukan (Kasir + Non-Penjualan + Modal/Investor) - Total Pengeluaran */
  netCashFlow: number;

  // Valuasi Aset & Stok (Anchored to Data Keuangan purchases when available, fallback to Inventori)
  valuationSource: 'finance_purchases' | 'inventory_fallback';
  totalAssetValue: number;
  assetSkuCount: number;
  totalRawMaterialValue: number;
  rawMaterialSkuCount: number;
  totalPackagingValue: number;
  packagingSkuCount: number;
  totalOperationalStockValue: number;
  operationalSkuCount: number;
  totalInventoryValuation: number; // Aset + Bahan Baku + Kemasan + Operasional
  lowStockSkuCount: number;

  // Breakdowns
  expenseBreakdown: ExpenseCategoryBreakdownRow[];
  incomeByPaymentMethod: Record<string, number>;
}

export interface FinanceGroundedValuationSummary {
  valuationSource: 'finance_purchases' | 'inventory_fallback';
  totalAssetValue: number;
  assetSkuCount: number;
  totalRawMaterialValue: number;
  rawMaterialSkuCount: number;
  totalPackagingValue: number;
  packagingSkuCount: number;
  totalOperationalStockValue: number;
  operationalSkuCount: number;
  totalInventoryValuation: number;
  lowStockSkuCount: number;
}

/**
 * Pure helper: computes a safe Rupiah valuation for a single inventory row without
 * inflating by 1,000x-19,000x when `current_stock` is in ml/gr while `last_purchase_price`
 * still holds a per-container/per-invoice price.
 */
export function computeSafeInventoryItemValuation(
  item: InventoryItem,
  purchases: PurchaseRecord[] = []
): number {
  const lowerName = item.name.trim().toLowerCase();
  const matchedLines: PurchaseItemRecord[] = [];

  for (const purchase of purchases) {
    for (const line of purchase.items) {
      const sameId = Boolean(line.inventory_item_id && line.inventory_item_id === item.id);
      const sameName = Boolean(
        !line.inventory_item_id && line.item_name.trim().toLowerCase() === lowerName
      );
      if (sameId || sameName) {
        matchedLines.push(line);
      }
    }
  }

  if (matchedLines.length > 0) {
    let totalFinanceCost = 0;
    let totalFinanceStockQty = 0;
    let hasMismatchedUnit = false;

    for (const line of matchedLines) {
      totalFinanceCost += getPurchaseLineNetTotal(line);
      totalFinanceStockQty += getEffectiveStockQuantity(line);
      if (isMismatchedUnconvertedUnitForInventory(item.unit, line)) {
        hasMismatchedUnit = true;
      }
    }

    if (item.category_type === 'asset' || hasMismatchedUnit) {
      return Math.round(Math.max(0, totalFinanceCost));
    }

    if (totalFinanceStockQty > 0 && totalFinanceCost > 0) {
      const weightedUnitCost = totalFinanceCost / totalFinanceStockQty;
      const safeStock = Math.max(0, Number(item.current_stock) || 0);
      return Math.round(safeStock * weightedUnitCost);
    }

    return Math.round(Math.max(0, totalFinanceCost));
  }

  return Math.round(
    Math.max(0, Number(item.current_stock) || 0) *
      Math.max(0, Number(item.last_purchase_price) || 0)
  );
}

/**
 * Pure helper: computes Total Aset & Stok grounded directly in actual Data Keuangan
 * (`purchases` cumulative all-time `total_cost` per stock/asset category) whenever
 * Finance contains at least one Aset / Bahan Baku / Kemasan purchase.
 *
 * This guarantees Total Aset & Stok always matches recorded financial spending rather
 * than multiplying `current_stock (ml/gr) × last_purchase_price (Rp/kemasan)`.
 * Falls back cleanly to inventory snapshot valuation only when no Finance stock/asset
 * purchases exist yet.
 */
export function calculateFinanceGroundedValuation(
  purchases: PurchaseRecord[],
  inventory: InventoryItem[]
): FinanceGroundedValuationSummary {
  let lowStockSkuCount = 0;
  for (const item of inventory) {
    if (item.category_type !== 'asset' && item.current_stock <= item.min_stock_threshold) {
      lowStockSkuCount += 1;
    }
  }

  let finAssetVal = 0;
  let finAssetTxCount = 0;
  let finRawVal = 0;
  let finRawTxCount = 0;
  let finPackVal = 0;
  let finPackTxCount = 0;

  for (const p of purchases) {
    const cost = Math.max(0, Number(p.total_cost) || 0);
    const catDef = getExpenseCategory(p.expense_category);
    if (catDef.id === 'pembelian_asset') {
      finAssetVal += cost;
      finAssetTxCount += 1;
    } else if (catDef.id === 'pembelian_bahan_baku') {
      finRawVal += cost;
      finRawTxCount += 1;
    } else if (catDef.id === 'kemasan_perlengkapan') {
      finPackVal += cost;
      finPackTxCount += 1;
    } else if (catDef.group === 'stock_asset') {
      finRawVal += cost;
      finRawTxCount += 1;
    }
  }

  const hasFinanceStockOrAssetPurchases =
    finAssetTxCount + finRawTxCount + finPackTxCount > 0;

  if (hasFinanceStockOrAssetPurchases) {
    const totalAssetValue = Math.round(finAssetVal);
    const totalRawMaterialValue = Math.round(finRawVal);
    const totalPackagingValue = Math.round(finPackVal);
    const totalOperationalStockValue = 0;
    return {
      valuationSource: 'finance_purchases',
      totalAssetValue,
      assetSkuCount: finAssetTxCount,
      totalRawMaterialValue,
      rawMaterialSkuCount: finRawTxCount,
      totalPackagingValue,
      packagingSkuCount: finPackTxCount,
      totalOperationalStockValue,
      operationalSkuCount: 0,
      totalInventoryValuation:
        totalAssetValue + totalRawMaterialValue + totalPackagingValue + totalOperationalStockValue,
      lowStockSkuCount,
    };
  }

  let totalAssetValue = 0;
  let assetSkuCount = 0;
  let totalRawMaterialValue = 0;
  let rawMaterialSkuCount = 0;
  let totalPackagingValue = 0;
  let packagingSkuCount = 0;
  let totalOperationalStockValue = 0;
  let operationalSkuCount = 0;

  for (const item of inventory) {
    const val = computeSafeInventoryItemValuation(item, purchases);
    switch (item.category_type) {
      case 'asset':
        totalAssetValue += val;
        assetSkuCount += 1;
        break;
      case 'raw_material':
        totalRawMaterialValue += val;
        rawMaterialSkuCount += 1;
        break;
      case 'packaging':
        totalPackagingValue += val;
        packagingSkuCount += 1;
        break;
      case 'operational':
        totalOperationalStockValue += val;
        operationalSkuCount += 1;
        break;
    }
  }

  return {
    valuationSource: 'inventory_fallback',
    totalAssetValue: Math.round(totalAssetValue),
    assetSkuCount,
    totalRawMaterialValue: Math.round(totalRawMaterialValue),
    rawMaterialSkuCount,
    totalPackagingValue: Math.round(totalPackagingValue),
    packagingSkuCount,
    totalOperationalStockValue: Math.round(totalOperationalStockValue),
    operationalSkuCount,
    totalInventoryValuation: Math.round(
      totalAssetValue + totalRawMaterialValue + totalPackagingValue + totalOperationalStockValue
    ),
    lowStockSkuCount,
  };
}

/**
 * Referensi petty cash (nomor referensi transaksi) yang dipakai untuk mendeteksi
 * `purchases` hasil konfirmasi petty cash. Pembelian itu TIDAK boleh dihitung dua
 * kali: laporan memakai ringkasan petty cash (sama seperti Laporan Bulanan).
 */
export function buildPettyCashReferenceSet(
  pettyCashTransactions: Array<Pick<PettyCashTransaction, 'reference_number'>>
): Set<string> {
  return new Set(
    pettyCashTransactions
      .map((tx) => (tx.reference_number ?? '').trim().toUpperCase())
      .filter(Boolean)
  );
}

export function isPettyCashLinkedPurchaseRecord(
  purchase: Pick<PurchaseRecord, 'invoice_number'>,
  pettyCashRefSet: Set<string>
): boolean {
  const ref = (purchase.invoice_number ?? '').trim().toUpperCase();
  return Boolean(ref) && pettyCashRefSet.has(ref);
}

export function summarizePettyCashExpensesForPeriod(
  pettyCashTransactions: PettyCashTransaction[],
  filter: FinancePeriodFilter
): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const tx of pettyCashTransactions) {
    if (tx.entry_type !== 'expense') continue;
    if (resolvePettyCashApprovalStatus(tx) === 'rejected') continue;
    if (!isTimestampInFinancePeriod(tx.transaction_date, filter)) continue;
    total += Math.max(0, Math.round(Number(tx.amount) || 0));
    count += 1;
  }
  return { total, count };
}

/** Tanggal kas keluar pembelian: `paid_at` (bulan pembayaran), fallback `purchase_date` untuk data lama. */
export function resolvePurchasePaymentDate(
  purchase: Pick<PurchaseRecord, 'paid_at' | 'purchase_date'>
): string {
  return purchase.paid_at || purchase.purchase_date;
}

/**
 * Metode bayar efektif pembelian. Untuk pembelian tempo yang diselesaikan,
 * `settlement_payment_method` (metode penyelesaian) dipakai lebih dulu.
 */
export function resolvePurchaseSettlementMethod(
  purchase: Pick<PurchaseRecord, 'settlement_payment_method' | 'payment_method'>
): ExpensePaymentMethod {
  return purchase.settlement_payment_method ?? purchase.payment_method ?? 'transfer';
}

/**
 * Sumber dana yang bukan kas kafe: `owner_lain` (dana pribadi/partner owner)
 * dan `dana_talang` (ditalangi pihak lain). Pembelian dari sumber ini tetap
 * menjadi beban/laba akrual, tetapi TIDAK mengurangi kas kafe (arus kas,
 * pengeluaran per metode, dan saldo QRIS/Tunai).
 */
const NON_CAFE_CASH_FUNDING_SOURCES: ReadonlySet<ExpenseFundingSource> = new Set([
  'owner_lain',
  'dana_talang',
]);

export function isCafeCashOutflowPurchase(
  purchase: Pick<PurchaseRecord, 'payment_source'>
): boolean {
  return !NON_CAFE_CASH_FUNDING_SOURCES.has(resolvePurchasePaymentSource(purchase));
}

/**
 * Pengeluaran kafe per metode bayar untuk periode terpilih.
 * Hanya transaksi pembayaran riil yang sudah dibayar dari kas kafe:
 * - pembelian (stok, aset, operasional) dengan status lunas dan sumber dana
 *   kas cafe/keuntungan cafe, pada tanggal `paid_at || purchase_date`
 *   (pembelian tempo masuk bulan/metode penyelesaian);
 * - pengeluaran petty cash non-ditolak (masuk Tunai).
 * Pembelian hasil konfirmasi petty cash dikecualikan agar tidak dihitung dobel;
 * pembelian dari Owner Lain/Dana Talang tidak dihitung sebagai kas keluar kafe.
 * Jumlah seluruh bucket = `totalCashOutflow`.
 */
export function summarizeExpensesByPaymentMethod(params: {
  purchases: PurchaseRecord[];
  pettyCashTransactions: PettyCashTransaction[];
  filter: FinancePeriodFilter;
}): Record<ExpenseMethodLabel, number> {
  const { purchases, pettyCashTransactions, filter } = params;
  const pettyCashRefSet = buildPettyCashReferenceSet(pettyCashTransactions);
  const pettyCashExpense = summarizePettyCashExpensesForPeriod(pettyCashTransactions, filter);
  const result = createEmptyExpenseByPaymentMethod();

  for (const purchase of purchases) {
    if (isPettyCashLinkedPurchaseRecord(purchase, pettyCashRefSet)) continue;
    if (!isCafeCashOutflowPurchase(purchase)) continue;
    if (resolvePurchasePaymentStatus(purchase) !== 'paid') continue;
    if (!isTimestampInFinancePeriod(resolvePurchasePaymentDate(purchase), filter)) continue;
    const label = resolveExpensePaymentMethodLabel(resolvePurchaseSettlementMethod(purchase));
    result[label] += Math.max(0, Math.round(Number(purchase.total_cost) || 0));
  }
  result.Tunai += pettyCashExpense.total;
  return result;
}

export function sumExpensesByPaymentMethod(
  breakdown: Record<ExpenseMethodLabel, number>
): number {
  return EXPENSE_PAYMENT_METHOD_ORDER.reduce((sum, label) => sum + (breakdown[label] ?? 0), 0);
}

/**
 * Tunggakan: seluruh invoice pembelian yang belum lunas sampai akhir periode,
 * termasuk invoice bulan sebelumnya. Pembelian yang baru dibayar setelah akhir
 * periode juga dianggap belum lunas pada saat itu. Pembelian petty cash
 * dikecualikan karena sudah tercatat sebagai pengeluaran petty cash.
 */
export function calculateOutstandingPayablesAsOfEnd(params: {
  purchases: Array<
    Pick<
      PurchaseRecord,
      'invoice_number' | 'total_cost' | 'payment_status' | 'paid_at' | 'purchase_date'
    >
  >;
  pettyCashTransactions: Array<Pick<PettyCashTransaction, 'reference_number'>>;
  end: Date | null;
}): { total: number; count: number } {
  const { purchases, pettyCashTransactions, end } = params;
  const pettyCashRefSet = new Set(
    pettyCashTransactions
      .map((tx) => (tx.reference_number ?? '').trim().toUpperCase())
      .filter(Boolean)
  );
  const endMs = end ? end.getTime() : null;
  let total = 0;
  let count = 0;

  for (const purchase of purchases) {
    const refKey = (purchase.invoice_number ?? '').trim().toUpperCase();
    if (refKey && pettyCashRefSet.has(refKey)) continue;
    const purchaseMs = new Date(purchase.purchase_date).getTime();
    if (endMs !== null && (Number.isNaN(purchaseMs) || purchaseMs > endMs)) continue;

    let isUnpaid = resolvePurchasePaymentStatus(purchase) === 'unpaid';
    if (!isUnpaid && endMs !== null && purchase.paid_at) {
      const paidMs = new Date(purchase.paid_at).getTime();
      if (!Number.isNaN(paidMs) && paidMs > endMs) isUnpaid = true;
    }
    if (!isUnpaid) continue;

    total += Math.max(0, Math.round(Number(purchase.total_cost) || 0));
    count += 1;
  }
  return { total, count };
}

export interface UnpaidOwnerAdvanceItem {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  categoryLabel: string;
  purchaseDate: string;
  dueDate?: string;
  totalCost: number;
  fundingSource: ExpenseFundingSource;
  fundingSourceLabel: string;
  notes?: string;
}

export interface UnpaidOwnerAdvanceGroup {
  payerName: string;
  total: number;
  count: number;
  items: UnpaidOwnerAdvanceItem[];
}

export interface UnpaidOwnerAdvancesSummary {
  total: number;
  count: number;
  payerCount: number;
  byPayer: UnpaidOwnerAdvanceGroup[];
}

export type UnpaidOwnerAdvancePurchaseInput = Pick<
  PurchaseRecord,
  | 'id'
  | 'expense_category'
  | 'supplier_name'
  | 'invoice_number'
  | 'total_cost'
  | 'payment_status'
  | 'paid_at'
  | 'purchase_date'
  | 'paid_by_name'
  | 'due_date'
  | 'payment_source'
  | 'notes'
>;

/**
 * Talangan Owner/pihak lain yang belum diganti sampai akhir periode:
 * pembelian berstatus belum lunas (termasuk yang baru dibayar setelah akhir periode)
 * yang ditandai dibayarkan oleh seseorang (`paid_by_name` terisi).
 * Pembelian yang sudah lunas tidak dihitung; pembelian hasil konfirmasi petty cash
 * dikecualikan agar tidak dobel dengan ringkasan petty cash.
 */
export function calculateUnpaidOwnerAdvancesAsOfEnd(params: {
  purchases: UnpaidOwnerAdvancePurchaseInput[];
  pettyCashTransactions: Array<Pick<PettyCashTransaction, 'reference_number'>>;
  end: Date | null;
}): UnpaidOwnerAdvancesSummary {
  const { purchases, pettyCashTransactions, end } = params;
  const pettyCashRefSet = buildPettyCashReferenceSet(pettyCashTransactions);
  const endMs = end ? end.getTime() : null;
  const groups = new Map<string, UnpaidOwnerAdvanceGroup>();
  let total = 0;
  let count = 0;

  for (const purchase of purchases) {
    const refKey = (purchase.invoice_number ?? '').trim().toUpperCase();
    if (refKey && pettyCashRefSet.has(refKey)) continue;
    const purchaseMs = new Date(purchase.purchase_date).getTime();
    if (endMs !== null && (Number.isNaN(purchaseMs) || purchaseMs > endMs)) continue;

    const payerName = String(purchase.paid_by_name ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    if (!payerName) continue;

    let isUnpaid = resolvePurchasePaymentStatus(purchase) === 'unpaid';
    if (!isUnpaid && endMs !== null && purchase.paid_at) {
      const paidMs = new Date(purchase.paid_at).getTime();
      if (!Number.isNaN(paidMs) && paidMs > endMs) isUnpaid = true;
    }
    if (!isUnpaid) continue;

    const cost = Math.max(0, Math.round(Number(purchase.total_cost) || 0));
    const source = resolvePurchasePaymentSource(purchase);
    const item: UnpaidOwnerAdvanceItem = {
      id: purchase.id,
      invoiceNumber: (purchase.invoice_number ?? '').trim() || '-',
      supplierName: (purchase.supplier_name ?? '').trim() || '-',
      categoryLabel: getExpenseCategoryLabel(purchase.expense_category),
      purchaseDate: purchase.purchase_date,
      dueDate: purchase.due_date,
      totalCost: cost,
      fundingSource: source,
      fundingSourceLabel: getFundingSourceLabel(source),
      notes: purchase.notes?.trim() || undefined,
    };

    const groupKey = payerName.toUpperCase();
    let group = groups.get(groupKey);
    if (!group) {
      group = { payerName, total: 0, count: 0, items: [] };
      groups.set(groupKey, group);
    }
    group.total += cost;
    group.count += 1;
    group.items.push(item);
    total += cost;
    count += 1;
  }

  const byPayer = Array.from(groups.values())
    .map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => {
        const ta = new Date(a.purchaseDate).getTime();
        const tb = new Date(b.purchaseDate).getTime();
        return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
      }),
    }))
    .sort((a, b) => b.total - a.total || a.payerName.localeCompare(b.payerName, 'id'));

  return { total, count, payerCount: byPayer.length, byPayer };
}

/**
 * Saldo akhir QRIS & Tunai untuk periode terpilih (per bulan, bukan akumulasi
 * lintas bulan): kas masuk metode (POS selesai + pemasukan manual termasuk modal)
 * dikurangi pengeluaran sudah dibayar metode tersebut (pembelian QRIS/Tunai
 * + petty cash non-ditolak untuk Tunai) HANYA di dalam periode terpilih.
 * Tidak ada saldo awal yang dibawa dari bulan-bulan sebelumnya.
 */
export function calculateCashMethodEndingBalances(
  ledger: CashBalanceLedgerInputs,
  filter: FinancePeriodFilter
): CashMethodEndingBalances {
  const bounds = resolveFinancePeriodBounds(filter);
  const startMs = bounds.start ? bounds.start.getTime() : null;
  const endMs = bounds.end ? bounds.end.getTime() : null;

  const cancelledOrderNumbers = new Set(
    ledger.orders
      .filter((order) => normalizeOrderStatus(order.status, order.notes) === 'cancelled')
      .map((order) => String(order.order_number ?? '').trim().toUpperCase())
      .filter(Boolean)
  );
  const pettyCashRefSet = new Set(
    (ledger.pettyCashTransactions ?? [])
      .map((tx) => (tx.reference_number ?? '').trim().toUpperCase())
      .filter(Boolean)
  );

  interface CashFlowEntry {
    method: 'qris' | 'cash';
    kind: 'in' | 'out';
    amount: number;
    time: number;
  }
  const flows: CashFlowEntry[] = [];
  const pushFlow = (
    method: 'qris' | 'cash' | null,
    kind: 'in' | 'out',
    amount: unknown,
    iso: string
  ) => {
    if (!method) return;
    const time = new Date(iso).getTime();
    if (Number.isNaN(time)) return;
    const rounded = Math.max(0, Math.round(Number(amount) || 0));
    if (rounded <= 0) return;
    flows.push({ method, kind, amount: rounded, time });
  };
  const resolveInflowMethod = (raw?: string | null): 'qris' | 'cash' | null =>
    raw === 'qris' ? 'qris' : raw === 'cash' ? 'cash' : null;

  for (const order of ledger.orders) {
    if (normalizeOrderStatus(order.status, order.notes) !== 'completed') continue;
    pushFlow(
      resolveInflowMethod(order.payment_method),
      'in',
      order.total_amount,
      order.created_at
    );
  }

  for (const income of ledger.financeIncomes) {
    const refKey = (income.reference_number ?? '').trim().toUpperCase();
    if (refKey && cancelledOrderNumbers.has(refKey)) continue;
    pushFlow(
      resolveInflowMethod(income.payment_method),
      'in',
      income.amount,
      income.income_date
    );
  }

  for (const purchase of ledger.purchases) {
    const refKey = (purchase.invoice_number ?? '').trim().toUpperCase();
    if (refKey && pettyCashRefSet.has(refKey)) continue;
    if (!isCafeCashOutflowPurchase(purchase)) continue;
    if (resolvePurchasePaymentStatus(purchase) !== 'paid') continue;
    const method = resolvePurchaseSettlementMethod(purchase);
    if (method !== 'qris' && method !== 'cash') continue;
    pushFlow(
      method,
      'out',
      purchase.total_cost,
      purchase.paid_at || purchase.purchase_date
    );
  }

  for (const tx of ledger.pettyCashTransactions ?? []) {
    if (tx.entry_type !== 'expense') continue;
    if (resolvePettyCashApprovalStatus(tx) === 'rejected') continue;
    pushFlow('cash', 'out', tx.amount, tx.transaction_date);
  }

  const buildRow = (method: 'qris' | 'cash', label: 'QRIS' | 'Tunai'): CashMethodBalanceRow => {
    let periodIn = 0;
    let periodOut = 0;
    for (const flow of flows) {
      if (flow.method !== method) continue;
      if (startMs !== null && flow.time < startMs) continue;
      if (endMs !== null && flow.time > endMs) continue;
      if (flow.kind === 'in') {
        periodIn += flow.amount;
      } else {
        periodOut += flow.amount;
      }
    }
    const periodNetFlow = periodIn - periodOut;
    return {
      method,
      label,
      periodInflow: periodIn,
      periodOutflow: periodOut,
      periodNetFlow,
      endingBalance: periodNetFlow,
    };
  };

  return {
    qris: buildRow('qris', 'QRIS'),
    cash: buildRow('cash', 'Tunai'),
  };
}

const POS_ALLOWANCE_ORDER_REF_PATTERN = /Order\s+([A-Z0-9-]+)/i;

/**
 * Klaim jatah karyawan yang dibuat lewat POS menyimpan nomor order di `notes`
 * (format `Klaim via POS · Order BF-...`). HPP item yang ditanggung jatah sudah
 * ikut masuk ke HPP order POS, jadi harus dipisahkan agar tidak dihitung dua kali:
 * - HPP order penjualan = HPP item yang benar-benar dibayar pelanggan
 * - Beban jatah karyawan = seluruh HPP klaim jatah
 */
export function summarizePosLinkedAllowanceHpp(
  allowances: EmployeeAllowanceLog[],
  completedOrderNumbers: Iterable<string>
): { totalHpp: number; hppByOrderNumber: Map<string, number> } {
  const orderNumberSet = new Set(
    Array.from(completedOrderNumbers, (num) => String(num).trim().toUpperCase()).filter(Boolean)
  );
  let totalHpp = 0;
  const hppByOrderNumber = new Map<string, number>();

  for (const alw of allowances) {
    const match = (alw.notes || '').match(POS_ALLOWANCE_ORDER_REF_PATTERN);
    if (!match) continue;
    const orderNumber = match[1].trim().toUpperCase();
    if (!orderNumberSet.has(orderNumber)) continue;
    const hpp = Math.max(0, Number(alw.total_hpp) || 0);
    totalHpp += hpp;
    hppByOrderNumber.set(orderNumber, (hppByOrderNumber.get(orderNumber) ?? 0) + hpp);
  }

  return { totalHpp, hppByOrderNumber };
}

export function calculateFinanceDashboardMetrics(params: {
  orders: OrderRecord[];
  purchases: PurchaseRecord[];
  financeIncomes: FinanceIncomeRecord[];
  inventory: InventoryItem[];
  menus: MenuItem[];
  employeeAllowances?: EmployeeAllowanceLog[];
  pettyCashTransactions?: PettyCashTransaction[];
  periodFilter?: FinancePeriodFilter;
}): FinanceDashboardMetrics {
  const filter: FinancePeriodFilter = params.periodFilter ?? { preset: 'month' };
  const allowances = params.employeeAllowances ?? [];
  const pettyCashTransactions = params.pettyCashTransactions ?? [];
  const pettyCashRefSet = buildPettyCashReferenceSet(pettyCashTransactions);
  const pettyCashExpense = summarizePettyCashExpensesForPeriod(pettyCashTransactions, filter);

  const cancelledOrderNumbers = new Set(
    params.orders
      .filter((o) => isOrderCancelled(o))
      .map((o) => o.order_number.trim().toUpperCase())
      .filter(Boolean)
  );

  const completedOrders = params.orders.filter(
    (o) => isOrderRevenueEligible(o) && isTimestampInFinancePeriod(o.created_at, filter)
  );
  // Pembelian hasil konfirmasi petty cash dikecualikan dari rekap purchase dan
  // dihitung lewat ringkasan petty cash (mencegah dobel hitung seperti Laporan Bulanan).
  const periodPurchases = params.purchases.filter(
    (p) =>
      isTimestampInFinancePeriod(p.purchase_date, filter) &&
      !isPettyCashLinkedPurchaseRecord(p, pettyCashRefSet)
  );
  const periodIncomes = params.financeIncomes.filter((inc) => {
    if (!isTimestampInFinancePeriod(inc.income_date, filter)) return false;
    const refKey = (inc.reference_number ?? '').trim().toUpperCase();
    if (refKey && cancelledOrderNumbers.has(refKey)) return false;
    return true;
  });
  const periodAllowances = allowances.filter((a) =>
    isTimestampInFinancePeriod(a.consumed_at, filter)
  );

  // Menu lookup untuk fallback HPP item yang tidak punya snapshot `unit_hpp` valid.
  const menuById = new Map(params.menus.map((menu) => [menu.id, menu]));
  const menuHppLookup = buildMenuHppLookup(params.menus);

  const completedOrderNumbers = new Set(completedOrders.map((o) => o.order_number));

  let posSalesGross = 0;
  let posSalesDiscount = 0;
  let posSalesTax = 0;
  let posSalesNetIncome = 0;
  let salesHppCost = 0;
  const incomeByPaymentMethod: Record<string, number> = {
    Tunai: 0,
    QRIS: 0,
    'Kartu Debit': 0,
    'Transfer Bank': 0,
  };

  for (const order of completedOrders) {
    posSalesGross += Math.max(0, Number(order.subtotal) || 0);
    posSalesDiscount += Math.max(0, Number(order.discount_amount) || 0);
    posSalesTax += Math.max(0, Number(order.tax_amount) || 0);
    const totalAmt = Math.max(0, Number(order.total_amount) || 0);
    posSalesNetIncome += totalAmt;

    const methodLabel =
      order.payment_method === 'cash'
        ? 'Tunai'
        : order.payment_method === 'qris'
          ? 'QRIS'
          : 'Kartu Debit';
    incomeByPaymentMethod[methodLabel] = (incomeByPaymentMethod[methodLabel] ?? 0) + totalAmt;

    for (const item of order.items) {
      const unitHpp = resolveOrderItemUnitHpp(
        item,
        menuById.get(item.menu_id),
        params.inventory,
        menuHppLookup
      );
      salesHppCost += unitHpp * (Number(item.quantity) || 0);
    }
  }

  // Prevent double-counting HPP when a POS employee allowance claim is also recorded as an Order
  const posLinkedAllowance = summarizePosLinkedAllowanceHpp(
    periodAllowances,
    completedOrderNumbers
  );
  salesHppCost = Math.max(0, salesHppCost - posLinkedAllowance.totalHpp);

  let manualOperatingIncome = 0;
  let manualCapitalIncome = 0;
  for (const inc of periodIncomes) {
    const amt = Math.max(0, Number(inc.amount) || 0);
    const cat = getFinanceIncomeCategory(inc.category);
    if (cat.isCapitalInjection) {
      manualCapitalIncome += amt;
    } else {
      manualOperatingIncome += amt;
    }

    const methodLabel =
      inc.payment_method === 'cash'
        ? 'Tunai'
        : inc.payment_method === 'qris'
          ? 'QRIS'
          : inc.payment_method === 'debit'
            ? 'Kartu Debit'
            : 'Transfer Bank';
    incomeByPaymentMethod[methodLabel] = (incomeByPaymentMethod[methodLabel] ?? 0) + amt;
  }

  const manualTotalIncome = manualOperatingIncome + manualCapitalIncome;
  const totalCashInflow = posSalesNetIncome + manualTotalIncome;

  const salesRevenueExTax = Math.max(0, posSalesNetIncome - posSalesTax);
  const grossSalesProfit = Math.round(salesRevenueExTax - salesHppCost);
  const grossMarginPercent =
    salesRevenueExTax > 0 ? Math.round((grossSalesProfit / salesRevenueExTax) * 1000) / 10 : 0;

  let rawMaterialPurchases = 0;
  let packagingPurchases = 0;
  let assetPurchases = 0;
  let operatingExpenses = 0;
  let employeeSalaryExpense = 0;
  let totalPurchaseDiscountSaved = 0;
  let totalCashOutflowFromPaidPurchases = 0;
  let unpaidPurchaseTotal = 0;
  const breakdownMap = new Map<ExpenseCategoryId, ExpenseCategoryBreakdownRow>();

  for (const p of periodPurchases) {
    const cost = Math.max(0, Number(p.total_cost) || 0);
    if (resolvePurchasePaymentStatus(p) !== 'paid') {
      unpaidPurchaseTotal += cost;
    }
    const catDef = getExpenseCategory(p.expense_category);
    if (catDef.id === 'pembelian_bahan_baku') {
      rawMaterialPurchases += cost;
    } else if (catDef.id === 'kemasan_perlengkapan') {
      packagingPurchases += cost;
    } else if (catDef.id === 'pembelian_asset') {
      assetPurchases += cost;
    } else if (catDef.group === 'stock_asset') {
      rawMaterialPurchases += cost;
    } else {
      operatingExpenses += cost;
      if (catDef.id === 'gaji_karyawan') {
        employeeSalaryExpense += cost;
      }
    }

    const itemDisc = Math.max(0, Number(p.total_item_discount) || 0);
    const voucherDisc = Math.max(0, Number(p.marketplace_voucher_discount) || 0);
    totalPurchaseDiscountSaved += itemDisc + voucherDisc;

    const existing = breakdownMap.get(catDef.id);
    if (existing) {
      existing.total += cost;
      existing.count += 1;
    } else {
      breakdownMap.set(catDef.id, {
        categoryId: catDef.id,
        label: getExpenseCategoryLabel(catDef.id),
        group: catDef.group,
        total: cost,
        count: 1,
      });
    }
  }

  const stockAndAssetPurchases = rawMaterialPurchases + packagingPurchases + assetPurchases;
  // Beban operasional dari transaksi pembelian (non-stok/aset) sebelum petty cash.
  const operationalPurchasesTotal = operatingExpenses;
  // Pengeluaran petty cash kasir (semua status kecuali ditolak) adalah beban operasional
  // dan kas keluar, sama seperti perlakuan di Laporan Bulanan.
  operatingExpenses += pettyCashExpense.total;
  // Arus kas memakai tanggal pembayaran (`paid_at`), bukan tanggal nota. Dengan begitu:
  // - pembelian tempo yang dibayar bulan berikutnya masuk kas pada bulan pembayaran;
  // - pembelian tempo yang belum dibayar tidak mengurangi kas sama sekali.
  // Data lama tanpa `paid_at` memakai `purchase_date` sebagai fallback.
  for (const p of params.purchases) {
    if (isPettyCashLinkedPurchaseRecord(p, pettyCashRefSet)) continue;
    if (!isCafeCashOutflowPurchase(p)) continue;
    if (resolvePurchasePaymentStatus(p) !== 'paid') continue;
    if (!isTimestampInFinancePeriod(resolvePurchasePaymentDate(p), filter)) continue;
    totalCashOutflowFromPaidPurchases += Math.max(0, Math.round(Number(p.total_cost) || 0));
  }
  const totalCashOutflow = totalCashOutflowFromPaidPurchases + pettyCashExpense.total;

  const employeeAllowanceHpp = Math.round(
    periodAllowances.reduce((acc, a) => acc + Math.max(0, Number(a.total_hpp) || 0), 0)
  );

  // Tunggakan: seluruh invoice belum lunas sampai akhir periode (termasuk bulan sebelumnya).
  const periodBounds = resolveFinancePeriodBounds(filter);
  const outstandingPayables = calculateOutstandingPayablesAsOfEnd({
    purchases: params.purchases,
    pettyCashTransactions,
    end: periodBounds.end,
  });

  // Pengeluaran kafe per metode bayar (hanya sudah dibayar; total = totalCashOutflow).
  const expenseByPaymentMethod = summarizeExpensesByPaymentMethod({
    purchases: params.purchases,
    pettyCashTransactions,
    filter,
  });
  const expenseByPaymentMethodTotal = sumExpensesByPaymentMethod(expenseByPaymentMethod);

  // Talangan Owner/pihak lain yang belum diganti sampai akhir periode.
  const unpaidOwnerAdvances = calculateUnpaidOwnerAdvancesAsOfEnd({
    purchases: params.purchases,
    pettyCashTransactions,
    end: periodBounds.end,
  });

  // Saldo akhir QRIS & Tunai untuk periode terpilih (per bulan, bukan kumulatif).
  const cashMethodBalances = calculateCashMethodEndingBalances(
    {
      orders: params.orders,
      purchases: params.purchases,
      financeIncomes: params.financeIncomes,
      pettyCashTransactions,
    },
    filter
  );

  // Operating Net Profit (Laba/Rugi Operasional):
  // Penjualan ex-pajak + Pemasukan Non-Penjualan Operasional - HPP Terjual - Biaya Operasional - Beban Jatah Karyawan
  const operatingNetProfit = Math.round(
    salesRevenueExTax +
      manualOperatingIncome -
      salesHppCost -
      operatingExpenses -
      employeeAllowanceHpp
  );

  // Keuntungan Kafe: HPP Penjualan tetap baris terpisah, bukan bagian beban operasional.
  // - Laba Kotor = Pendapatan Operasional - HPP Penjualan
  // - Beban Operasional Kafe = gaji + operasional lain + petty cash + jatah karyawan
  // - Keuntungan Kafe = Laba Kotor - Beban Operasional Kafe
  const operatingRevenue = Math.round(salesRevenueExTax + manualOperatingIncome);
  const salesHppCostRounded = Math.round(salesHppCost);
  const employeeSalaryExpenseRounded = Math.round(employeeSalaryExpense);
  const otherOperatingExpenses = Math.max(
    0,
    Math.round(operationalPurchasesTotal - employeeSalaryExpense)
  );
  const cafeGrossProfit = operatingRevenue - salesHppCostRounded;
  const cafeOperatingExpenses =
    employeeSalaryExpenseRounded +
    otherOperatingExpenses +
    Math.round(pettyCashExpense.total) +
    employeeAllowanceHpp;
  const cafeProfit = cafeGrossProfit - cafeOperatingExpenses;

  // Net Cash Flow (Arus Kas Bersih): Total Kas Masuk - Total Kas Keluar
  const netCashFlow = Math.round(totalCashInflow - totalCashOutflow);

  // Finance-grounded Aset & Stok Valuation (all-time cumulative Data Keuangan)
  const valuation = calculateFinanceGroundedValuation(params.purchases, params.inventory);

  const expenseBreakdown = Array.from(breakdownMap.values()).sort((a, b) => b.total - a.total);

  return {
    posSalesCount: completedOrders.length,
    posSalesGross: Math.round(posSalesGross),
    posSalesDiscount: Math.round(posSalesDiscount),
    posSalesTax: Math.round(posSalesTax),
    posSalesNetIncome: Math.round(posSalesNetIncome),
    manualOperatingIncome: Math.round(manualOperatingIncome),
    manualCapitalIncome: Math.round(manualCapitalIncome),
    manualTotalIncome: Math.round(manualTotalIncome),
    manualIncomeCount: periodIncomes.length,
    totalCashInflow: Math.round(totalCashInflow),
    salesHppCost: Math.round(salesHppCost),
    grossSalesProfit,
    grossMarginPercent,
    purchaseCount: periodPurchases.length,
    rawMaterialPurchases: Math.round(rawMaterialPurchases),
    packagingPurchases: Math.round(packagingPurchases),
    assetPurchases: Math.round(assetPurchases),
    stockAndAssetPurchases: Math.round(stockAndAssetPurchases),
    operatingExpenses: Math.round(operatingExpenses),
    pettyCashExpenseTotal: Math.round(pettyCashExpense.total),
    pettyCashExpenseCount: pettyCashExpense.count,
    totalPurchaseDiscountSaved: Math.round(totalPurchaseDiscountSaved),
    totalPurchaseAccrual: Math.round(stockAndAssetPurchases + operatingExpenses),
    unpaidPurchaseTotal: Math.round(unpaidPurchaseTotal),
    outstandingPayableTotal: outstandingPayables.total,
    outstandingPayableCount: outstandingPayables.count,
    totalCashOutflow: Math.round(totalCashOutflow),
    employeeAllowanceCount: periodAllowances.length,
    employeeAllowanceHpp,
    operatingRevenue,
    cafeGrossProfit,
    employeeSalaryExpense: employeeSalaryExpenseRounded,
    otherOperatingExpenses,
    cafeOperatingExpenses,
    cafeProfit,
    expenseByPaymentMethod,
    expenseByPaymentMethodTotal,
    unpaidOwnerAdvanceTotal: unpaidOwnerAdvances.total,
    unpaidOwnerAdvanceCount: unpaidOwnerAdvances.count,
    unpaidOwnerAdvancesByPayer: unpaidOwnerAdvances.byPayer,
    cashMethodBalances,
    operatingNetProfit,
    netCashFlow,
    valuationSource: valuation.valuationSource,
    totalAssetValue: valuation.totalAssetValue,
    assetSkuCount: valuation.assetSkuCount,
    totalRawMaterialValue: valuation.totalRawMaterialValue,
    rawMaterialSkuCount: valuation.rawMaterialSkuCount,
    totalPackagingValue: valuation.totalPackagingValue,
    packagingSkuCount: valuation.packagingSkuCount,
    totalOperationalStockValue: valuation.totalOperationalStockValue,
    operationalSkuCount: valuation.operationalSkuCount,
    totalInventoryValuation: valuation.totalInventoryValuation,
    lowStockSkuCount: valuation.lowStockSkuCount,
    expenseBreakdown,
    incomeByPaymentMethod,
  };
}

export function buildUnifiedIncomeLedger(params: {
  orders: OrderRecord[];
  financeIncomes: FinanceIncomeRecord[];
  periodFilter?: FinancePeriodFilter;
}): UnifiedIncomeRow[] {
  const filter = params.periodFilter ?? { preset: 'all' };
  const rows: UnifiedIncomeRow[] = [];

  const cancelledOrderNumbers = new Set(
    params.orders
      .filter((o) => isOrderCancelled(o))
      .map((o) => o.order_number.trim().toUpperCase())
      .filter(Boolean)
  );

  for (const order of params.orders) {
    if (!isOrderRevenueEligible(order)) continue;
    if (!isTimestampInFinancePeriod(order.created_at, filter)) continue;
    const orderTotal = Math.max(0, Number(order.total_amount) || 0);
    if (orderTotal <= 0) continue;
    const methodLabel =
      order.payment_method === 'cash'
        ? 'Tunai'
        : order.payment_method === 'qris'
          ? 'QRIS'
          : 'Kartu Debit';
    rows.push({
      id: `pos-${order.id}`,
      sourceType: 'pos_auto',
      date: order.created_at,
      reference: order.order_number,
      categoryLabel: 'Penjualan Coffee Shop (Otomatis)',
      categoryId: 'pos_sales',
      sourceName: order.customer_name
        ? `Kasir POS · ${order.customer_name}`
        : `Kasir POS · ${order.table_number || order.order_type}`,
      paymentMethod: methodLabel,
      amount: orderTotal,
      recordedBy: order.cashier_name,
      notes: `${order.items.length} menu terjual${order.voucher_code ? ` · Voucher ${order.voucher_code}` : ''}`,
    });
  }

  for (const inc of params.financeIncomes) {
    if (!isTimestampInFinancePeriod(inc.income_date, filter)) continue;
    const refKey = (inc.reference_number ?? '').trim().toUpperCase();
    if (refKey && cancelledOrderNumbers.has(refKey)) continue;
    const methodLabel =
      inc.payment_method === 'cash'
        ? 'Tunai'
        : inc.payment_method === 'qris'
          ? 'QRIS'
          : inc.payment_method === 'debit'
            ? 'Kartu Debit'
            : 'Transfer Bank';
    rows.push({
      id: `inc-${inc.id}`,
      sourceType: 'manual',
      date: inc.income_date,
      reference: inc.reference_number,
      categoryLabel: getFinanceIncomeCategoryLabel(inc.category),
      categoryId: inc.category,
      sourceName: inc.source_name,
      paymentMethod: methodLabel,
      amount: Math.max(0, Number(inc.amount) || 0),
      recordedBy: inc.recorded_by_name,
      notes: inc.notes,
      manualRecordId: inc.id,
    });
  }

  return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}
