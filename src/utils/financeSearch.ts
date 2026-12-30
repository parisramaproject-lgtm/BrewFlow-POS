import type {
  FinanceActivityLogEntry,
  PettyCashTransaction,
  PurchaseRecord,
} from '../types';
import { getExpenseCategoryLabel } from './expenseCategories';
import {
  formatDueDateShort,
  getFundingSourceLabel,
  getPayeeTypeLabel,
  getPaymentStatusLabel,
  getPaymentTermLabel,
  resolvePurchasePayeeType,
  resolvePurchasePaymentSource,
  resolvePurchasePaymentStatus,
  resolvePurchasePaymentTerm,
} from './expenseTempo';
import type { UnifiedIncomeRow } from './financeAnalytics';
import { formatDateTime, formatRupiah, formatShortDate } from './format';
import { getPettyCashCategoryLabel, resolvePettyCashApprovalStatus } from './pettyCash';
import { getRoleDisplayLabel } from './rbac';

const PAYMENT_METHOD_SEARCH_LABELS: Record<string, string> = {
  transfer: 'Transfer Bank',
  cash: 'Tunai / Kas Kedai Tunai Kas Kedai',
  qris: 'QRIS',
  debit: 'Kartu Debit EDC',
};

function pushText(parts: string[], value: unknown): void {
  if (value === null || value === undefined) return;
  const text = String(value).trim();
  if (text) parts.push(text);
}

function pushNumber(parts: string[], value: unknown): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) return;
  parts.push(String(value));
  parts.push(value.toLocaleString('id-ID'));
  parts.push(value.toLocaleString('id-ID', { maximumFractionDigits: 2 }));
}

function pushMoney(parts: string[], value: unknown): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) return;
  pushNumber(parts, value);
  const formatted = formatRupiah(value);
  parts.push(formatted);
  parts.push(formatted.replace(/\s+/g, ''));
}

/**
 * Converts an ISO timestamp or YYYY-MM-DD string into a local calendar date key (YYYY-MM-DD).
 * Returns an empty string when the value cannot be parsed.
 */
export function toFinanceLocalDateKey(isoOrYmd?: string | null): string {
  if (!isoOrYmd) return '';
  const trimmed = isoOrYmd.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    const prefixed = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    return prefixed ? prefixed[1] : '';
  }
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function pushDate(parts: string[], raw?: string | null): void {
  if (!raw) return;
  const trimmed = raw.trim();
  if (!trimmed) return;
  parts.push(trimmed);
  const ymd = toFinanceLocalDateKey(trimmed);
  if (ymd) {
    const [year, month, day] = ymd.split('-');
    parts.push(ymd, ymd.replace(/-/g, '/'), ymd.replace(/-/g, ''));
    parts.push(`${day}/${month}/${year}`, `${day}-${month}-${year}`, `${day} ${month} ${year}`);
    parts.push(`${day}/${month}/${year.slice(2)}`, `${day}-${month}-${year.slice(2)}`);
  }
  parts.push(formatDateTime(trimmed), formatShortDate(trimmed), formatDueDateShort(trimmed));
}

/**
 * Normalizes search input: case-insensitive, trims, and strips diacritics.
 */
export function normalizeFinanceSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function compactFinanceSearchText(value: string): string {
  return normalizeFinanceSearchText(value).replace(/[^a-z0-9]+/g, '');
}

/**
 * Matches a query against a prebuilt haystack. Every whitespace-separated token must match,
 * either verbatim (case/diacritic-insensitive) or as a compact alphanumeric string so
 * formatted numbers, dates, and punctuation like "Rp 92.000", "92.000", "92000",
 * "80S-20261106-010", or "80s20261106010" all find the same record.
 */
export function matchesFinanceSearch(searchText: string, query: string): boolean {
  const normalizedQuery = normalizeFinanceSearchText(query).trim();
  if (!normalizedQuery) return true;
  const haystack = normalizeFinanceSearchText(searchText);
  const compactHaystack = compactFinanceSearchText(searchText);
  return normalizedQuery.split(/\s+/).every((token) => {
    if (haystack.includes(token)) return true;
    const compactToken = compactFinanceSearchText(token);
    return compactToken.length > 0 && compactHaystack.includes(compactToken);
  });
}

/**
 * Checks whether a record date (ISO timestamp or YYYY-MM-DD) falls inside an inclusive
 * local-date range. Missing/invalid dates are excluded only when a range bound is active.
 */
export function matchesFinanceDateRange(
  isoOrYmd: string | null | undefined,
  from?: string,
  to?: string
): boolean {
  const fromYmd = (from ?? '').trim();
  const toYmd = (to ?? '').trim();
  if (!fromYmd && !toYmd) return true;
  const ymd = toFinanceLocalDateKey(isoOrYmd);
  if (!ymd) return false;
  if (fromYmd && ymd < fromYmd) return false;
  if (toYmd && ymd > toYmd) return false;
  return true;
}

/**
 * Builds a searchable text index covering every field shown in the purchase/expense
 * detail modal and history table: invoice, supplier, category, channel, all item fields
 * & conversions, totals/discounts/fees, payment metadata, dates, notes, and actors.
 */
export function buildPurchaseSearchText(po: PurchaseRecord): string {
  const parts: string[] = [];

  pushText(parts, po.id);
  pushText(parts, po.invoice_number);
  pushText(parts, po.supplier_name);
  pushText(parts, 'No. Nota');
  pushText(parts, po.expense_category);
  pushText(parts, getExpenseCategoryLabel(po.expense_category));
  pushText(parts, 'Kategori');

  const payeeType = resolvePurchasePayeeType(po);
  pushText(parts, po.payee_type);
  pushText(parts, payeeType);
  pushText(parts, getPayeeTypeLabel(payeeType));
  pushText(parts, 'Penerima');

  pushText(parts, po.purchase_channel);
  pushText(parts, 'Supplier / Offline Offline');
  pushText(parts, 'Marketplace Online');
  pushText(parts, po.marketplace_name);
  pushText(parts, 'Kanal');

  pushMoney(parts, po.total_cost);
  pushText(parts, 'Total Biaya Total');

  pushText(parts, po.payment_method);
  pushText(parts, PAYMENT_METHOD_SEARCH_LABELS[po.payment_method ?? '']);
  pushText(parts, po.settlement_payment_method);
  pushText(parts, PAYMENT_METHOD_SEARCH_LABELS[po.settlement_payment_method ?? '']);
  pushText(parts, 'Metode Pembayaran');

  const source = resolvePurchasePaymentSource(po);
  pushText(parts, po.payment_source);
  pushText(parts, source);
  pushText(parts, getFundingSourceLabel(source));
  pushText(parts, 'Sumber Dana Sumber');

  const term = resolvePurchasePaymentTerm(po);
  pushText(parts, po.payment_term);
  pushText(parts, term);
  pushText(parts, getPaymentTermLabel(term));
  pushText(parts, term === 'tempo' ? 'Tempo Kredit' : 'Langsung Lunas Cash');

  const status = resolvePurchasePaymentStatus(po);
  pushText(parts, po.payment_status);
  pushText(parts, status);
  pushText(parts, getPaymentStatusLabel(status));
  pushText(parts, status === 'paid' ? 'Lunas Sudah Dibayar' : 'Belum Dibayar Utang');

  pushText(parts, po.paid_by_name);
  pushText(parts, 'Dibayarkan oleh Pembayar');
  pushText(parts, po.purchased_by_name);
  pushText(parts, 'Dicatat oleh Pencatat');

  pushText(parts, po.notes);
  pushText(parts, 'Catatan');
  pushText(parts, po.settlement_notes);

  pushDate(parts, po.purchase_date);
  pushText(parts, 'Tanggal Pembelian');
  pushDate(parts, po.paid_at);
  pushText(parts, 'Tanggal Bayar');
  pushDate(parts, po.due_date);
  pushText(parts, 'Jatuh Tempo');

  pushMoney(parts, po.subtotal_before_discount);
  pushText(parts, 'Subtotal Harga Bruto');
  pushMoney(parts, po.total_item_discount);
  pushText(parts, 'Diskon Produk');
  pushMoney(parts, po.marketplace_voucher_discount);
  pushText(parts, 'Voucher Diskon Marketplace');
  pushMoney(parts, po.shipping_cost);
  pushText(parts, 'Ongkos Kirim');
  pushMoney(parts, po.service_fee);
  pushText(parts, 'Biaya Layanan Admin');

  for (const item of po.items ?? []) {
    pushText(parts, item.id);
    pushText(parts, item.inventory_item_id);
    pushText(parts, item.item_name);
    pushText(parts, item.unit);
    pushNumber(parts, item.quantity);
    pushMoney(parts, item.unit_price);
    pushNumber(parts, item.package_count);
    pushNumber(parts, item.package_size);
    pushText(parts, item.package_label);
    pushMoney(parts, item.invoice_line_price);
    pushMoney(parts, item.item_discount);
    pushMoney(parts, item.net_line_total);
    pushMoney(parts, item.net_line_total ?? Math.round(item.quantity * item.unit_price));

    const stockUnit = item.stock_unit;
    const conversionFactor = item.stock_conversion_factor;
    const stockQuantity = item.stock_quantity;
    const stockUnitPrice = item.stock_unit_price;
    pushText(parts, stockUnit);
    pushNumber(parts, conversionFactor);
    pushNumber(parts, stockQuantity);
    pushMoney(parts, stockUnitPrice);
    if (
      stockUnit ||
      conversionFactor !== undefined ||
      stockQuantity !== undefined ||
      stockUnitPrice !== undefined
    ) {
      parts.push(
        'Konversi Stok HPP kemasan',
        `${item.quantity} × ${conversionFactor ?? 1} ${stockUnit ?? item.unit} = ${stockQuantity ?? item.quantity} ${stockUnit ?? item.unit}`
      );
    }
    if (item.skip_inventory_sync) {
      parts.push('Tanpa sinkron inventori Input Bebas');
    }
    parts.push('HPP Rincian Item');
  }

  return parts.filter(Boolean).join(' ');
}

/**
 * Builds a searchable text index for a petty cash transaction, covering all values shown
 * in the petty cash table/cards plus approval metadata.
 */
export function buildPettyCashSearchText(tx: PettyCashTransaction): string {
  const parts: string[] = [];

  pushText(parts, tx.id);
  pushText(parts, tx.reference_number);
  pushText(parts, 'Ref Referensi');

  pushText(parts, tx.entry_type);
  if (tx.entry_type === 'topup') {
    parts.push('Penambahan Saldo Top-up Topup Isi Ulang Modal Awal Shift');
  } else {
    parts.push('Pengeluaran Expense');
  }
  pushText(parts, 'Jenis');

  pushText(parts, tx.category);
  pushText(parts, getPettyCashCategoryLabel(tx.category));
  pushText(parts, tx.title);
  pushText(parts, 'Keperluan Judul');
  pushText(parts, tx.recipient);
  pushText(parts, 'Penerima');

  pushMoney(parts, tx.amount);
  pushText(parts, 'Nominal');
  pushDate(parts, tx.transaction_date);
  pushText(parts, 'Tanggal Waktu');

  pushText(parts, tx.recorded_by_id);
  pushText(parts, tx.recorded_by_name);
  pushText(parts, tx.recorded_by_role);
  pushText(parts, getRoleDisplayLabel(tx.recorded_by_role));
  pushText(parts, 'Diinput Oleh Dicatat');

  pushText(parts, tx.receipt_note);
  pushText(parts, tx.notes);
  pushText(parts, 'Nota Catatan');

  const status = resolvePettyCashApprovalStatus(tx);
  pushText(parts, tx.finance_approval_status);
  pushText(parts, status);
  pushText(
    parts,
    status === 'pending'
      ? 'Menunggu Owner Pending'
      : status === 'rejected'
        ? 'Ditolak Rejected'
        : 'Terkonfirmasi Confirmed Disetujui'
  );
  pushText(parts, 'Status');

  pushText(parts, tx.finance_confirmed_by_name);
  pushText(parts, 'Konfirmasi Owner');
  pushDate(parts, tx.finance_confirmed_at);
  pushText(parts, tx.finance_confirmation_note);
  pushText(parts, tx.linked_finance_record_id);

  return parts.filter(Boolean).join(' ');
}

/**
 * Builds a searchable text index for a ledger row in the income tab.
 */
export function buildIncomeRowSearchText(row: UnifiedIncomeRow): string {
  const parts: string[] = [];

  pushText(parts, row.id);
  pushText(parts, row.sourceType);
  pushText(
    parts,
    row.sourceType === 'pos_auto'
      ? 'Otomatis Kasir POS Penjualan'
      : 'Non-Penjualan Manual Pemasukan'
  );
  pushText(parts, row.reference);
  pushText(parts, 'No. Referensi Bukti');
  pushText(parts, row.categoryId);
  pushText(parts, row.categoryLabel);
  pushText(parts, row.sourceName);
  pushText(parts, row.paymentMethod);
  pushText(parts, 'Metode Pembayaran');
  pushText(parts, row.recordedBy);
  pushText(parts, 'Dicatat Oleh');
  pushText(parts, row.notes);
  pushText(parts, 'Catatan');
  pushMoney(parts, row.amount);
  pushDate(parts, row.date);

  return parts.filter(Boolean).join(' ');
}

/**
 * Builds a searchable text index for a finance activity log entry.
 */
export function buildActivityLogSearchText(log: FinanceActivityLogEntry): string {
  const parts: string[] = [];

  pushText(parts, log.id);
  pushText(parts, log.action);
  pushText(parts, log.action === 'delete' ? 'Dihapus Delete' : 'Diedit Edit');
  pushText(parts, log.target_type);
  pushText(parts, log.target_type === 'income' ? 'Pemasukan Income' : 'Pengeluaran Expense');
  pushText(parts, log.record_id);
  pushText(parts, log.reference_number);
  pushText(parts, log.record_title);
  pushMoney(parts, log.amount_before);
  pushText(parts, 'Nominal sebelum');
  pushMoney(parts, log.amount_after);
  pushText(parts, 'Nominal sesudah');
  pushText(parts, log.summary);
  pushText(parts, log.actor_id);
  pushText(parts, log.actor_name);
  pushText(parts, log.actor_role);
  pushText(parts, getRoleDisplayLabel(log.actor_role));
  pushText(parts, 'Pelaku Oleh');
  pushDate(parts, log.created_at);

  return parts.filter(Boolean).join(' ');
}
