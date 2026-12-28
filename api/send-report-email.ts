import type { IncomingMessage, ServerResponse } from 'http';
import nodemailer from 'nodemailer';
// Vercel menjalankan api/ sebagai Node ESM, jadi import relatif wajib ber-ekstensi .js.
import { isSameOriginRequest, parseSessionCookieHeader } from './auth-session.js';
import {
  escapeHtml,
  normalizeGmailAppPassword,
  parseValidEmailList,
  resolveTargetOwnerEmails,
} from './send-login-alert.js';

const APP_SESSION_TOKEN_REGEX = /^[a-f0-9]{64}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const YEAR_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_BODY_BYTES = 32768;
const MAX_BREAKDOWN_ITEMS = 12;
const MAX_OWNER_ADVANCE_GROUPS = 6;
const MAX_OWNER_ADVANCE_ITEMS = 5;

export interface ReportExpenseBreakdownItem {
  label: string;
  total: number;
  count: number;
}

export interface ReportPettyCashCategoryItem {
  label: string;
  total: number;
  sharePercent: number;
}

export interface ReportCashMethodBalance {
  label: string;
  periodInflow: number;
  periodOutflow: number;
  periodNetFlow: number;
  endingBalance: number;
}

export interface ReportOwnerAdvanceItem {
  invoiceNumber: string;
  supplierName: string;
  purchaseDate: string;
  totalCost: number;
}

export interface ReportOwnerAdvanceGroup {
  payerName: string;
  total: number;
  count: number;
  items: ReportOwnerAdvanceItem[];
}

const REPORT_EXPENSE_PAYMENT_METHOD_LABELS = [
  'QRIS',
  'Tunai',
  'Transfer Bank',
  'Kartu Debit',
] as const;

export interface NormalizedReportEmailData {
  yearMonth: string;
  monthLabel: string;
  shopName: string;
  senderName: string;
  completedOrderCount: number;
  cancelledOrderCount: number;
  grossSales: number;
  memberDiscounts: number;
  voucherDiscounts: number;
  taxCollected: number;
  netSalesRevenue: number;
  posSalesExTax: number;
  nonSalesOperatingIncome: number;
  capitalInjectionIncome: number;
  totalOperatingRevenue: number;
  soldHppCost: number;
  foodCostPercent: number;
  grossProfit: number;
  grossMarginPercent: number;
  operationalExpenseNet: number;
  pettyCashExpenseTotal: number;
  pettyCashExpenseCount: number;
  pettyCashOpeningBalance: number;
  pettyCashTopUp: number;
  pettyCashShiftOpening: number;
  pettyCashRemainingBalance: number;
  pettyCashUsagePercent: number;
  employeeAllowanceHppCost: number;
  employeeAllowanceCount: number;
  totalOperatingExpensesAll: number;
  operatingNetProfit: number;
  netProfitMarginPercent: number;
  employeeSalaryExpense: number;
  otherOperatingExpenses: number;
  cafeGrossProfit: number;
  cafeOperatingExpenses: number;
  cafeProfit: number;
  expenseByPaymentMethod: Record<string, number>;
  expenseByPaymentMethodTotal: number;
  outstandingPayableTotal: number;
  outstandingPayableCount: number;
  unpaidOwnerAdvanceTotal: number;
  unpaidOwnerAdvanceCount: number;
  unpaidOwnerAdvancesByPayer: ReportOwnerAdvanceGroup[];
  cashMethodBalances: {
    qris: ReportCashMethodBalance;
    cash: ReportCashMethodBalance;
  };
  totalCashInflow: number;
  totalCashOutflow: number;
  estimatedNetCashFlow: number;
  cashRevenue: number;
  qrisRevenue: number;
  debitRevenue: number;
  totalPurchaseNet: number;
  unpaidExpenseTotal: number;
  unpaidExpenseCount: number;
  totalStockValuation: number;
  lowStockCount: number;
  totalInventoryItems: number;
  opnameSessionCount: number;
  opnameDiscrepancyCount: number;
  operationalExpenseBreakdown: ReportExpenseBreakdownItem[];
  pettyCashCategoryBreakdown: ReportPettyCashCategoryItem[];
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function roundRupiah(value: unknown): number {
  return Math.round(toFiniteNumber(value));
}

function roundPercent(value: unknown): number {
  return Number(toFiniteNumber(value).toFixed(1));
}

function cleanText(value: unknown, maxLength: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().slice(0, maxLength);
  return cleaned || fallback;
}

function formatFallbackMonthLabel(yearMonth: string): string {
  const [year, month] = yearMonth.split('-').map(Number);
  const date = new Date(Date.UTC(year, Math.max(0, month - 1), 1));
  try {
    return new Intl.DateTimeFormat('id-ID', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return yearMonth;
  }
}

/**
 * Validasi + normalisasi payload dari frontend. Menolak bulan yang formatnya
 * salah, membatasi panjang string, dan mengubah semua angka menjadi finite.
 */
function hasProvidedNumber(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function parseCashMethodBalanceRow(
  raw: unknown,
  fallbackLabel: 'QRIS' | 'Tunai'
): ReportCashMethodBalance {
  const row =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const periodInflow = roundRupiah(row.periodInflow);
  const periodOutflow = roundRupiah(row.periodOutflow);
  const periodNetFlow = hasProvidedNumber(row.periodNetFlow)
    ? roundRupiah(row.periodNetFlow)
    : periodInflow - periodOutflow;
  const endingBalance = hasProvidedNumber(row.endingBalance)
    ? roundRupiah(row.endingBalance)
    : periodNetFlow;
  return {
    label: cleanText(row.label, 20, fallbackLabel) || fallbackLabel,
    periodInflow,
    periodOutflow,
    periodNetFlow,
    endingBalance,
  };
}

export function parseOwnerReportEmailPayload(
  raw: unknown
): NormalizedReportEmailData | null {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw as Record<string, unknown>;
  const yearMonth = cleanText(root.yearMonth, 7);
  if (!YEAR_MONTH_REGEX.test(yearMonth)) return null;

  const metrics =
    root.metrics && typeof root.metrics === 'object'
      ? (root.metrics as Record<string, unknown>)
      : root;

  const expenseItemsRaw = Array.isArray(metrics.operationalExpenseBreakdown)
    ? metrics.operationalExpenseBreakdown
    : [];
  const operationalExpenseBreakdown: ReportExpenseBreakdownItem[] = expenseItemsRaw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, MAX_BREAKDOWN_ITEMS)
    .map((item) => ({
      label: cleanText(item.label, 80, 'Lainnya'),
      total: roundRupiah(item.total),
      count: Math.max(0, Math.round(toFiniteNumber(item.count))),
    }));

  const pettyItemsRaw = Array.isArray(metrics.pettyCashCategoryBreakdown)
    ? metrics.pettyCashCategoryBreakdown
    : [];
  const pettyCashCategoryBreakdown: ReportPettyCashCategoryItem[] = pettyItemsRaw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, MAX_BREAKDOWN_ITEMS)
    .map((item) => ({
      label: cleanText(item.shortLabel ?? item.label, 60, 'Lainnya'),
      total: roundRupiah(item.total),
      sharePercent: roundPercent(item.sharePercent),
    }));

  const grossProfit = roundRupiah(metrics.grossProfit);
  const totalOperatingExpensesAll = roundRupiah(metrics.totalOperatingExpensesAll);
  const operationalExpenseNet = roundRupiah(metrics.operationalExpenseNet);
  const operatingNetProfit = roundRupiah(metrics.operatingNetProfit);
  const employeeSalaryExpense = roundRupiah(metrics.employeeSalaryExpense);
  const otherOperatingExpenses = hasProvidedNumber(metrics.otherOperatingExpenses)
    ? roundRupiah(metrics.otherOperatingExpenses)
    : operationalExpenseNet;
  const cafeGrossProfit = hasProvidedNumber(metrics.cafeGrossProfit)
    ? roundRupiah(metrics.cafeGrossProfit)
    : grossProfit;
  const cafeOperatingExpenses = hasProvidedNumber(metrics.cafeOperatingExpenses)
    ? roundRupiah(metrics.cafeOperatingExpenses)
    : totalOperatingExpensesAll;
  const cafeProfit = hasProvidedNumber(metrics.cafeProfit)
    ? roundRupiah(metrics.cafeProfit)
    : operatingNetProfit;

  const expenseMethodRaw =
    metrics.expenseByPaymentMethod && typeof metrics.expenseByPaymentMethod === 'object'
      ? (metrics.expenseByPaymentMethod as Record<string, unknown>)
      : {};
  const expenseByPaymentMethod: Record<string, number> = {};
  for (const label of REPORT_EXPENSE_PAYMENT_METHOD_LABELS) {
    expenseByPaymentMethod[label] = roundRupiah(expenseMethodRaw[label]);
  }
  const expenseByPaymentMethodTotal = hasProvidedNumber(metrics.expenseByPaymentMethodTotal)
    ? roundRupiah(metrics.expenseByPaymentMethodTotal)
    : REPORT_EXPENSE_PAYMENT_METHOD_LABELS.reduce(
        (sum, label) => sum + expenseByPaymentMethod[label],
        0
      );

  const cashBalancesRaw =
    metrics.cashMethodBalances && typeof metrics.cashMethodBalances === 'object'
      ? (metrics.cashMethodBalances as Record<string, unknown>)
      : {};
  const cashMethodBalances = {
    qris: parseCashMethodBalanceRow(cashBalancesRaw.qris, 'QRIS'),
    cash: parseCashMethodBalanceRow(cashBalancesRaw.cash, 'Tunai'),
  };

  const ownerAdvanceGroupsRaw = Array.isArray(metrics.unpaidOwnerAdvancesByPayer)
    ? metrics.unpaidOwnerAdvancesByPayer
    : [];
  const unpaidOwnerAdvancesByPayer: ReportOwnerAdvanceGroup[] = ownerAdvanceGroupsRaw
    .filter((group): group is Record<string, unknown> => Boolean(group) && typeof group === 'object')
    .slice(0, MAX_OWNER_ADVANCE_GROUPS)
    .map((group) => {
      const itemsRaw = Array.isArray(group.items) ? group.items : [];
      const items: ReportOwnerAdvanceItem[] = itemsRaw
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .slice(0, MAX_OWNER_ADVANCE_ITEMS)
        .map((item) => ({
          invoiceNumber: cleanText(item.invoiceNumber, 60, '-'),
          supplierName: cleanText(item.supplierName, 80, '-'),
          purchaseDate: cleanText(item.purchaseDate, 40, ''),
          totalCost: roundRupiah(item.totalCost),
        }));
      return {
        payerName: cleanText(group.payerName, 80, 'Tanpa Nama'),
        total: roundRupiah(group.total),
        count: Math.max(0, Math.round(toFiniteNumber(group.count))),
        items,
      };
    });
  const unpaidOwnerAdvanceTotal = hasProvidedNumber(metrics.unpaidOwnerAdvanceTotal)
    ? roundRupiah(metrics.unpaidOwnerAdvanceTotal)
    : unpaidOwnerAdvancesByPayer.reduce((sum, group) => sum + group.total, 0);
  const unpaidOwnerAdvanceCount = hasProvidedNumber(metrics.unpaidOwnerAdvanceCount)
    ? Math.max(0, Math.round(toFiniteNumber(metrics.unpaidOwnerAdvanceCount)))
    : unpaidOwnerAdvancesByPayer.reduce((sum, group) => sum + group.count, 0);

  return {
    yearMonth,
    monthLabel: cleanText(root.monthLabel, 60, formatFallbackMonthLabel(yearMonth)),
    shopName: cleanText(root.shopName, 120, 'BrewFlow POS'),
    senderName: cleanText(root.senderName, 120, 'Owner'),
    completedOrderCount: Math.max(0, Math.round(toFiniteNumber(metrics.completedOrderCount))),
    cancelledOrderCount: Math.max(0, Math.round(toFiniteNumber(metrics.cancelledOrderCount))),
    grossSales: roundRupiah(metrics.grossSales),
    memberDiscounts: roundRupiah(metrics.memberDiscounts),
    voucherDiscounts: roundRupiah(metrics.voucherDiscounts),
    taxCollected: roundRupiah(metrics.taxCollected),
    netSalesRevenue: roundRupiah(metrics.netSalesRevenue),
    posSalesExTax: roundRupiah(metrics.posSalesExTax),
    nonSalesOperatingIncome: roundRupiah(metrics.nonSalesOperatingIncome),
    capitalInjectionIncome: roundRupiah(metrics.capitalInjectionIncome),
    totalOperatingRevenue: roundRupiah(metrics.totalOperatingRevenue),
    soldHppCost: roundRupiah(metrics.soldHppCost),
    foodCostPercent: roundPercent(metrics.foodCostPercent),
    grossProfit,
    grossMarginPercent: roundPercent(metrics.grossMarginPercent),
    operationalExpenseNet,
    pettyCashExpenseTotal: roundRupiah(metrics.pettyCashExpenseTotal),
    pettyCashExpenseCount: Math.max(0, Math.round(toFiniteNumber(metrics.pettyCashExpenseCount))),
    pettyCashOpeningBalance: roundRupiah(metrics.pettyCashOpeningBalance),
    pettyCashTopUp: roundRupiah(metrics.pettyCashTopUp),
    pettyCashShiftOpening: roundRupiah(metrics.pettyCashShiftOpening),
    pettyCashRemainingBalance: roundRupiah(metrics.pettyCashRemainingBalance),
    pettyCashUsagePercent: roundPercent(metrics.pettyCashUsagePercent),
    employeeAllowanceHppCost: roundRupiah(metrics.employeeAllowanceHppCost),
    employeeAllowanceCount: Math.max(0, Math.round(toFiniteNumber(metrics.employeeAllowanceCount))),
    totalOperatingExpensesAll,
    operatingNetProfit,
    netProfitMarginPercent: roundPercent(metrics.netProfitMarginPercent),
    employeeSalaryExpense,
    otherOperatingExpenses,
    cafeGrossProfit,
    cafeOperatingExpenses,
    cafeProfit,
    expenseByPaymentMethod,
    expenseByPaymentMethodTotal,
    outstandingPayableTotal: roundRupiah(metrics.outstandingPayableTotal),
    outstandingPayableCount: Math.max(
      0,
      Math.round(toFiniteNumber(metrics.outstandingPayableCount))
    ),
    unpaidOwnerAdvanceTotal,
    unpaidOwnerAdvanceCount,
    unpaidOwnerAdvancesByPayer,
    cashMethodBalances,
    totalCashInflow: roundRupiah(metrics.totalCashInflow),
    totalCashOutflow: roundRupiah(metrics.totalCashOutflow),
    estimatedNetCashFlow: roundRupiah(metrics.estimatedNetCashFlow),
    cashRevenue: roundRupiah(metrics.cashRevenue),
    qrisRevenue: roundRupiah(metrics.qrisRevenue),
    debitRevenue: roundRupiah(metrics.debitRevenue),
    totalPurchaseNet: roundRupiah(metrics.totalPurchaseNet),
    unpaidExpenseTotal: roundRupiah(metrics.unpaidExpenseTotal),
    unpaidExpenseCount: Math.max(0, Math.round(toFiniteNumber(metrics.unpaidExpenseCount))),
    totalStockValuation: roundRupiah(metrics.totalStockValuation),
    lowStockCount: Math.max(0, Math.round(toFiniteNumber(metrics.lowStockCount))),
    totalInventoryItems: Math.max(0, Math.round(toFiniteNumber(metrics.totalInventoryItems))),
    opnameSessionCount: Math.max(0, Math.round(toFiniteNumber(metrics.opnameSessionCount))),
    opnameDiscrepancyCount: Math.max(
      0,
      Math.round(toFiniteNumber(metrics.opnameDiscrepancyCount))
    ),
    operationalExpenseBreakdown,
    pettyCashCategoryBreakdown,
  };
}

export function formatReportRupiah(value: number): string {
  const rounded = Math.round(toFiniteNumber(value));
  const sign = rounded < 0 ? '-' : '';
  return `${sign}Rp ${new Intl.NumberFormat('id-ID').format(Math.abs(rounded))}`;
}

export function formatReportPercent(value: number): string {
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
    toFiniteNumber(value)
  )}%`;
}

export function buildReportEmailContent(
  data: NormalizedReportEmailData,
  options?: { generatedAt?: Date }
): {
  subject: string;
  text: string;
  html: string;
} {
  const generatedAt = options?.generatedAt ?? new Date();
  const generatedAtLabel = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(generatedAt);
  const subject = `[${data.shopName}] Analisa Laporan Bulanan ${data.monthLabel} (${data.yearMonth})`;

  const pnlRows: Array<[string, string]> = [
    ['Penjualan Kotor (Subtotal POS)', formatReportRupiah(data.grossSales)],
    [
      'Diskon Member & Voucher',
      `-${formatReportRupiah(data.memberDiscounts + data.voucherDiscounts)}`,
    ],
    ['Pajak Terkumpul', formatReportRupiah(data.taxCollected)],
    ['Penjualan Bersih (Ex-Pajak)', formatReportRupiah(data.posSalesExTax)],
    ['Pemasukan Non-Penjualan', `+${formatReportRupiah(data.nonSalesOperatingIncome)}`],
    ['Total Pendapatan Operasional', formatReportRupiah(data.totalOperatingRevenue)],
    [
      `HPP Penjualan (${formatReportPercent(data.foodCostPercent)})`,
      `-${formatReportRupiah(data.soldHppCost)}`,
    ],
    [
      `Laba Kotor Kafe (${formatReportPercent(data.grossMarginPercent)})`,
      formatReportRupiah(data.cafeGrossProfit),
    ],
    ['Beban Gaji Karyawan', `-${formatReportRupiah(data.employeeSalaryExpense)}`],
    ['Beban Operasional Lainnya', `-${formatReportRupiah(data.otherOperatingExpenses)}`],
    [
      `Petty Cash (${data.pettyCashExpenseCount} trx)`,
      `-${formatReportRupiah(data.pettyCashExpenseTotal)}`,
    ],
    [
      `Jatah Karyawan (${data.employeeAllowanceCount} klaim)`,
      `-${formatReportRupiah(data.employeeAllowanceHppCost)}`,
    ],
    ['Total Beban Operasional Kafe', `-${formatReportRupiah(data.cafeOperatingExpenses)}`],
    [
      `KEUNTUNGAN KAFE (Margin ${formatReportPercent(data.netProfitMarginPercent)})`,
      formatReportRupiah(data.cafeProfit),
    ],
  ];

  const textLines: string[] = [
    `Halo Owner ${data.shopName},`,
    '',
    `Berikut analisa Laporan Bulanan Store periode ${data.monthLabel} (${data.yearMonth}):`,
    '',
    `- Order selesai: ${data.completedOrderCount} (dibatalkan: ${data.cancelledOrderCount})`,
    `- Total Pendapatan Operasional: ${formatReportRupiah(data.totalOperatingRevenue)}`,
    `- HPP Penjualan: ${formatReportRupiah(data.soldHppCost)} (${formatReportPercent(data.foodCostPercent)})`,
    `- Laba Kotor Kafe: ${formatReportRupiah(data.cafeGrossProfit)} (margin ${formatReportPercent(data.grossMarginPercent)})`,
    `- Total Beban Operasional Kafe (Non-HPP): ${formatReportRupiah(data.cafeOperatingExpenses)}`,
    `- Keuntungan Kafe: ${formatReportRupiah(data.cafeProfit)} (margin ${formatReportPercent(data.netProfitMarginPercent)})`,
    `- Laba Bersih Store: ${formatReportRupiah(data.operatingNetProfit)} (margin ${formatReportPercent(data.netProfitMarginPercent)})`,
    `- Arus Kas Bersih Bulanan: ${formatReportRupiah(data.estimatedNetCashFlow)}`,
    '',
    'RINCIAN LABA RUGI:',
    ...pnlRows.map(([label, value]) => `- ${label}: ${value}`),
    '',
    'PETTY CASH (SALDO BERJALAN):',
    `- Saldo Awal: ${formatReportRupiah(data.pettyCashOpeningBalance)}`,
    `- Penambahan (Top-Up ${formatReportRupiah(data.pettyCashTopUp)} + Modal Shift ${formatReportRupiah(data.pettyCashShiftOpening)})`,
    `- Terpakai: ${formatReportRupiah(data.pettyCashExpenseTotal)} (${formatReportPercent(data.pettyCashUsagePercent)})`,
    `- Sisa Saldo: ${formatReportRupiah(data.pettyCashRemainingBalance)}`,
    ...(data.pettyCashCategoryBreakdown.length
      ? [
          '- Kategori terbanyak: ' +
            data.pettyCashCategoryBreakdown
              .map(
                (item) =>
                  `${item.label} ${formatReportRupiah(item.total)} (${formatReportPercent(item.sharePercent)})`
              )
              .join('; '),
        ]
      : []),
    '',
    'METODE BAYAR, STOK & OPNAME:',
    `- Tunai: ${formatReportRupiah(data.cashRevenue)} · QRIS: ${formatReportRupiah(data.qrisRevenue)} · Kartu Debit: ${formatReportRupiah(data.debitRevenue)}`,
    `- Total Belanja (Netto): ${formatReportRupiah(data.totalPurchaseNet)} · Belum Dibayar: ${formatReportRupiah(data.unpaidExpenseTotal)} (${data.unpaidExpenseCount}x)`,
    `- Valuasi Stok & Aset: ${formatReportRupiah(data.totalStockValuation)} · Stok Menipis: ${data.lowStockCount} dari ${data.totalInventoryItems} item`,
    `- Stock Opname: ${data.opnameSessionCount} sesi (${data.opnameDiscrepancyCount} selisih)`,
    ...(data.operationalExpenseBreakdown.length
      ? [
          '- Pengeluaran operasional: ' +
            data.operationalExpenseBreakdown
              .map((item) => `${item.label} ${formatReportRupiah(item.total)} (${item.count}x)`)
              .join('; '),
        ]
      : []),
    '',
    'PENGELUARAN KAFE PER METODE BAYAR (SUDAH DIBAYAR):',
    ...REPORT_EXPENSE_PAYMENT_METHOD_LABELS.map((label) => {
      const amount = data.expenseByPaymentMethod[label] ?? 0;
      const pct =
        data.expenseByPaymentMethodTotal > 0
          ? Math.round((amount / data.expenseByPaymentMethodTotal) * 1000) / 10
          : 0;
      return `- ${label}: ${formatReportRupiah(amount)} (${formatReportPercent(pct)})`;
    }),
    `- Total Sudah Dibayar: ${formatReportRupiah(data.expenseByPaymentMethodTotal)}`,
    '',
    'TUNGGAKAN BELUM DIBAYAR:',
    `- Tunggakan s/d Akhir Periode: ${formatReportRupiah(data.outstandingPayableTotal)} (${data.outstandingPayableCount} invoice, termasuk bulan sebelumnya)`,
    '- Tunggakan tidak dijumlahkan ke total sudah dibayar per metode.',
    '',
    'TALANGAN OWNER BELUM DIGANTI:',
    `- Total Talangan Belum Diganti: ${formatReportRupiah(data.unpaidOwnerAdvanceTotal)} (${data.unpaidOwnerAdvanceCount} invoice)`,
    ...(data.unpaidOwnerAdvancesByPayer.length === 0
      ? ['- Tidak ada talangan Owner yang belum diganti.']
      : data.unpaidOwnerAdvancesByPayer.flatMap((group) => [
          `- ${group.payerName}: ${formatReportRupiah(group.total)} (${group.count} invoice)`,
          ...group.items.map(
            (item) =>
              `  • ${item.invoiceNumber} · ${item.supplierName}${item.purchaseDate ? ` · ${item.purchaseDate.slice(0, 10)}` : ''} · ${formatReportRupiah(item.totalCost)}`
          ),
        ])),
    '- Talangan juga tercatat dalam Tunggakan sampai statusnya diubah menjadi Sudah Dibayar; tidak dijumlahkan ke total sudah dibayar per metode.',
    '',
    'SALDO AKHIR QRIS & TUNAI (PER PERIODE/BULAN):',
    ...([data.cashMethodBalances.qris, data.cashMethodBalances.cash] as const).flatMap((row) => [
      `- ${row.label}: Masuk ${formatReportRupiah(row.periodInflow)} - Keluar ${formatReportRupiah(row.periodOutflow)} = SALDO AKHIR ${formatReportRupiah(row.endingBalance)}`,
    ]),
    '- Saldo dihitung dari transaksi periode/bulan ini saja (bukan akumulasi bulan sebelumnya).',
    '',
    `Dikirim oleh: ${data.senderName} melalui BrewFlow POS pada ${generatedAtLabel} WIB.`,
    'Detail lengkap (Excel/CSV) dapat diunduh dari menu Laporan Bulanan Store di aplikasi.',
  ];

  const pnlHtmlRows = pnlRows
    .map(([label, value], index) => {
      const isNetProfit = index === pnlRows.length - 1;
      const isGrossProfit = index === 7;
      const style = isNetProfit
        ? 'background:#109A58;color:#FFFFFF;font-weight:700;'
        : isGrossProfit
          ? 'background:#E6F5EE;color:#0E7A45;font-weight:700;'
          : 'color:#1A2E26;';
      const border = isNetProfit ? 'none' : 'border-bottom:1px solid #E5E7EB;';
      return `<tr>
        <td style="padding:8px 12px;${border}${style}">${escapeHtml(label)}</td>
        <td style="padding:8px 12px;text-align:right;${border}${style}">${escapeHtml(value)}</td>
      </tr>`;
    })
    .join('');

  const pettyCategoryHtml = data.pettyCashCategoryBreakdown.length
    ? `<p style="margin:10px 0 0;font-size:12px;color:#4B5563;">
        Kategori petty cash terbanyak:
        ${data.pettyCashCategoryBreakdown
          .map(
            (item) =>
              `<strong>${escapeHtml(item.label)}</strong> ${escapeHtml(
                formatReportRupiah(item.total)
              )} (${escapeHtml(formatReportPercent(item.sharePercent))})`
          )
          .join(' · ')}
      </p>`
    : '';

  const expenseBreakdownHtml = data.operationalExpenseBreakdown.length
    ? `<div style="margin-top:14px;">
        <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#1A2E26;">Rincian Pengeluaran Operasional Lainnya</p>
        <table style="width:100%;border-collapse:collapse;font-size:12px;background:#F9FAFB;border-radius:8px;overflow:hidden;">
          ${data.operationalExpenseBreakdown
            .map(
              (item) => `<tr>
                <td style="padding:6px 12px;border-bottom:1px solid #E5E7EB;color:#4B5563;">${escapeHtml(item.label)} (${item.count}x)</td>
                <td style="padding:6px 12px;border-bottom:1px solid #E5E7EB;text-align:right;font-weight:600;color:#1A2E26;">${escapeHtml(formatReportRupiah(item.total))}</td>
              </tr>`
            )
            .join('')}
        </table>
      </div>`
    : '';

  const ownerAdvanceHtml = data.unpaidOwnerAdvancesByPayer.length
    ? data.unpaidOwnerAdvancesByPayer
        .map(
          (group) => `<div style="margin-top:8px;padding:10px 12px;background:#FFFFFF;border:1px solid #FDE68A;border-radius:8px;">
            <div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;color:#1A2E26;">
              <span>${escapeHtml(group.payerName)} (${group.count} invoice)</span>
              <span style="color:#B45309;">${escapeHtml(formatReportRupiah(group.total))}</span>
            </div>
            ${
              group.items.length
                ? `<ul style="margin:6px 0 0;padding-left:16px;font-size:11px;color:#4B5563;line-height:1.6;">${group.items
                    .map(
                      (item) =>
                        `<li>${escapeHtml(item.invoiceNumber)} · ${escapeHtml(item.supplierName)}${
                          item.purchaseDate ? ` · ${escapeHtml(item.purchaseDate.slice(0, 10))}` : ''
                        } · <strong>${escapeHtml(formatReportRupiah(item.totalCost))}</strong></li>`
                    )
                    .join('')}</ul>`
                : ''
            }
          </div>`
        )
        .join('')
    : `<p style="margin:8px 0 0;font-size:12px;color:#6B7280;">Tidak ada talangan Owner yang belum diganti sampai akhir periode.</p>`;

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#F4F6F5;padding:24px;color:#1A2E26;">
      <div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:16px;padding:26px;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
          <span style="display:inline-block;background:#109A58;color:#FFFFFF;font-weight:700;font-size:13px;padding:6px 12px;border-radius:8px;">${escapeHtml(data.shopName)}</span>
          <span style="font-size:12px;color:#6B7280;">Analisa Laporan Bulanan Store</span>
        </div>
        <h2 style="margin:0 0 6px;font-size:19px;color:#1A2E26;">Analisa Laporan Bulanan — ${escapeHtml(data.monthLabel)}</h2>
        <p style="margin:0 0 16px;font-size:13px;color:#4B5563;line-height:1.5;">
          Periode <strong>${escapeHtml(data.yearMonth)}</strong> · ${data.completedOrderCount} order selesai · ${data.cancelledOrderCount} order dibatalkan.
        </p>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">
          <div style="flex:1 1 180px;background:#F4F6F5;border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;color:#6B7280;">Pendapatan Operasional</div>
            <div style="font-size:15px;font-weight:700;margin-top:2px;">${escapeHtml(formatReportRupiah(data.totalOperatingRevenue))}</div>
          </div>
          <div style="flex:1 1 180px;background:#E6F5EE;border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;color:#065F46;">Laba Kotor Kafe (${escapeHtml(formatReportPercent(data.grossMarginPercent))})</div>
            <div style="font-size:15px;font-weight:700;margin-top:2px;color:#0E7A45;">${escapeHtml(formatReportRupiah(data.cafeGrossProfit))}</div>
          </div>
          <div style="flex:1 1 180px;background:${data.cafeProfit >= 0 ? '#E6F5EE' : '#FEF2F2'};border-radius:10px;padding:10px 12px;">
            <div style="font-size:11px;color:${data.cafeProfit >= 0 ? '#065F46' : '#991B1B'};">Keuntungan Kafe (${escapeHtml(formatReportPercent(data.netProfitMarginPercent))})</div>
            <div style="font-size:15px;font-weight:700;margin-top:2px;color:${data.cafeProfit >= 0 ? '#109A58' : '#DC2626'};">${escapeHtml(formatReportRupiah(data.cafeProfit))}</div>
          </div>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #E5E7EB;border-radius:10px;overflow:hidden;">
          <thead>
            <tr style="background:#F9FAFB;">
              <th style="padding:9px 12px;text-align:left;font-size:11px;color:#6B7280;border-bottom:1px solid #E5E7EB;">Komponen Laba Rugi</th>
              <th style="padding:9px 12px;text-align:right;font-size:11px;color:#6B7280;border-bottom:1px solid #E5E7EB;">Nilai</th>
            </tr>
          </thead>
          <tbody>${pnlHtmlRows}</tbody>
        </table>

        <div style="margin-top:16px;padding:12px 14px;border:1px solid #FDE68A;background:#FFFBEB;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#1A2E26;">Ringkasan Petty Cash (Saldo Berjalan)</p>
          <p style="margin:0;font-size:12px;color:#4B5563;line-height:1.7;">
            Saldo Awal <strong>${escapeHtml(formatReportRupiah(data.pettyCashOpeningBalance))}</strong> ·
            Penambahan <strong>${escapeHtml(formatReportRupiah(data.pettyCashTopUp))}</strong> (Modal Shift ${escapeHtml(formatReportRupiah(data.pettyCashShiftOpening))}) ·
            Terpakai <strong>${escapeHtml(formatReportRupiah(data.pettyCashExpenseTotal))}</strong> (${escapeHtml(formatReportPercent(data.pettyCashUsagePercent))}) ·
            Sisa <strong>${escapeHtml(formatReportRupiah(data.pettyCashRemainingBalance))}</strong>
          </p>
          ${pettyCategoryHtml}
        </div>

        <div style="margin-top:14px;padding:12px 14px;border:1px solid #E5E7EB;background:#F9FAFB;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#1A2E26;">Arus Kas, Metode Bayar &amp; Operasional</p>
          <p style="margin:0;font-size:12px;color:#4B5563;line-height:1.7;">
            Kas Masuk <strong>${escapeHtml(formatReportRupiah(data.totalCashInflow))}</strong> ·
            Kas Keluar <strong>${escapeHtml(formatReportRupiah(data.totalCashOutflow))}</strong> ·
            Arus Kas Bersih <strong>${escapeHtml(formatReportRupiah(data.estimatedNetCashFlow))}</strong><br/>
            Tunai <strong>${escapeHtml(formatReportRupiah(data.cashRevenue))}</strong> ·
            QRIS <strong>${escapeHtml(formatReportRupiah(data.qrisRevenue))}</strong> ·
            Kartu Debit <strong>${escapeHtml(formatReportRupiah(data.debitRevenue))}</strong><br/>
            Total Belanja <strong>${escapeHtml(formatReportRupiah(data.totalPurchaseNet))}</strong> ·
            Belum Dibayar <strong>${escapeHtml(formatReportRupiah(data.unpaidExpenseTotal))}</strong> (${data.unpaidExpenseCount}x)
          </p>
        </div>

        <div style="margin-top:14px;padding:12px 14px;border:1px solid #E5E7EB;background:#F9FAFB;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#1A2E26;">Pengeluaran Kafe per Metode Bayar (Sudah Dibayar)</p>
          <p style="margin:0;font-size:12px;color:#4B5563;line-height:1.7;">
            ${REPORT_EXPENSE_PAYMENT_METHOD_LABELS.map((label) => {
              const amount = data.expenseByPaymentMethod[label] ?? 0;
              const pct =
                data.expenseByPaymentMethodTotal > 0
                  ? Math.round((amount / data.expenseByPaymentMethodTotal) * 1000) / 10
                  : 0;
              return `<strong>${escapeHtml(label)}</strong> ${escapeHtml(formatReportRupiah(amount))} (${escapeHtml(formatReportPercent(pct))})`;
            }).join(' · ')}<br/>
            Total Sudah Dibayar <strong>${escapeHtml(formatReportRupiah(data.expenseByPaymentMethodTotal))}</strong> ·
            Tunggakan Belum Dibayar <strong>${escapeHtml(formatReportRupiah(data.outstandingPayableTotal))}</strong> (${data.outstandingPayableCount} invoice s/d akhir periode, termasuk bulan sebelumnya)
          </p>
        </div>

        <div style="margin-top:14px;padding:12px 14px;border:1px solid #FDE68A;background:#FFFBEB;border-radius:10px;">
          <p style="margin:0;font-size:13px;font-weight:700;color:#1A2E26;">Talangan Owner Belum Diganti</p>
          <p style="margin:4px 0 0;font-size:12px;color:#4B5563;line-height:1.6;">
            Total <strong>${escapeHtml(formatReportRupiah(data.unpaidOwnerAdvanceTotal))}</strong> (${data.unpaidOwnerAdvanceCount} invoice) — pengeluaran &quot;Belum Dibayar&quot; yang ditandai dibayarkan oleh seseorang dan belum diganti.
          </p>
          ${ownerAdvanceHtml}
          <p style="margin:8px 0 0;font-size:11px;color:#92400E;">
            Talangan juga tercatat dalam Tunggakan sampai statusnya diubah menjadi Sudah Dibayar; tidak dijumlahkan ke total sudah dibayar per metode.
          </p>
        </div>

        <div style="margin-top:14px;padding:12px 14px;border:1px solid #E5E7EB;background:#F9FAFB;border-radius:10px;">
          <p style="margin:0 0 2px;font-size:13px;font-weight:700;color:#1A2E26;">Saldo Akhir QRIS &amp; Tunai (Per Periode/Bulan)</p>
          <p style="margin:0 0 8px;font-size:11px;color:#6B7280;">
            Dihitung dari transaksi periode/bulan ini saja (bukan akumulasi bulan sebelumnya). Tunai termasuk petty cash.
          </p>
          <table style="width:100%;border-collapse:collapse;font-size:12px;">
            <thead>
              <tr style="color:#6B7280;font-size:11px;">
                <th style="padding:4px 8px 4px 0;text-align:left;">Metode</th>
                <th style="padding:4px 8px;text-align:right;">Kas Masuk</th>
                <th style="padding:4px 8px;text-align:right;">Kas Keluar</th>
                <th style="padding:4px 0 4px 8px;text-align:right;">Saldo Akhir</th>
              </tr>
            </thead>
            <tbody>
              ${[data.cashMethodBalances.qris, data.cashMethodBalances.cash]
                .map(
                  (row) => `<tr>
                    <td style="padding:4px 8px 4px 0;font-weight:600;color:#1A2E26;">${escapeHtml(row.label)}</td>
                    <td style="padding:4px 8px;text-align:right;color:#109A58;">+${escapeHtml(formatReportRupiah(row.periodInflow))}</td>
                    <td style="padding:4px 8px;text-align:right;color:#DC2626;">-${escapeHtml(formatReportRupiah(row.periodOutflow))}</td>
                    <td style="padding:4px 0 4px 8px;text-align:right;font-weight:700;color:${row.endingBalance < 0 ? '#DC2626' : '#109A58'};">${escapeHtml(formatReportRupiah(row.endingBalance))}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <div style="margin-top:14px;padding:12px 14px;border:1px solid #E5E7EB;background:#F9FAFB;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#1A2E26;">Stok &amp; Stock Opname</p>
          <p style="margin:0;font-size:12px;color:#4B5563;line-height:1.7;">
            Valuasi Stok &amp; Aset <strong>${escapeHtml(formatReportRupiah(data.totalStockValuation))}</strong> ·
            Stok Menipis <strong>${data.lowStockCount}</strong> dari ${data.totalInventoryItems} item<br/>
            Stock Opname <strong>${data.opnameSessionCount} sesi</strong> (${data.opnameDiscrepancyCount} selisih)
          </p>
        </div>

        ${expenseBreakdownHtml}

        <p style="margin:18px 0 0;font-size:11px;color:#6B7280;line-height:1.6;">
          Dikirim oleh <strong>${escapeHtml(data.senderName)}</strong> melalui BrewFlow POS pada ${escapeHtml(generatedAtLabel)} WIB.
          File Excel/CSV lengkap dapat diunduh dari menu Laporan Bulanan Store di aplikasi.
        </p>
      </div>
    </div>
  `;

  return { subject, text: textLines.join('\n'), html };
}

function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0];
  return direct;
}

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed && typeof preParsed === 'object' && !Buffer.isBuffer(preParsed)) {
    return preParsed;
  }
  if (typeof preParsed === 'string') {
    if (Buffer.byteLength(preParsed, 'utf8') > MAX_BODY_BYTES) return null;
    try {
      return JSON.parse(preParsed);
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer | string) => {
      if (aborted) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        resolve(null);
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (aborted) return;
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });

    req.on('error', () => {
      if (!aborted) {
        aborted = true;
        resolve(null);
      }
    });
  });
}

function resolveServerSupabaseConfig(env: Record<string, string | undefined>): {
  url: string;
  anonKey: string;
} | null {
  const url = (
    env.SUPABASE_URL ??
    env.VITE_SUPABASE_URL ??
    env.NEXT_PUBLIC_SUPABASE_URL ??
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    env.SUPABASE_ANON_KEY ??
    env.VITE_SUPABASE_ANON_KEY ??
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    ''
  ).trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

interface OwnerVerificationResult {
  ok: boolean;
  isOwner: boolean;
  employeeName?: string;
  error?: string;
}

async function verifyOwnerSessionWithSupabase(params: {
  sessionToken?: string | null;
  bearerToken?: string | null;
  env: Record<string, string | undefined>;
}): Promise<OwnerVerificationResult> {
  const sbConfig = resolveServerSupabaseConfig(params.env);
  if (!sbConfig) {
    return {
      ok: false,
      isOwner: false,
      error: 'Konfigurasi Supabase server belum lengkap.',
    };
  }

  const candidateAppToken =
    params.sessionToken && APP_SESSION_TOKEN_REGEX.test(params.sessionToken)
      ? params.sessionToken
      : params.bearerToken && APP_SESSION_TOKEN_REGEX.test(params.bearerToken)
        ? params.bearerToken
        : null;

  try {
    if (candidateAppToken) {
      const res = await fetch(`${sbConfig.url}/rest/v1/rpc/get_app_session_profile`, {
        method: 'POST',
        headers: {
          apikey: sbConfig.anonKey,
          Authorization: `Bearer ${sbConfig.anonKey}`,
          'Content-Type': 'application/json',
          'x-client-info': `brewflow-server bf-sess=${candidateAppToken.toLowerCase()}`,
        },
        body: '{}',
      });
      if (!res.ok) return { ok: false, isOwner: false };
      const data = (await res.json().catch(() => null)) as {
        status?: string;
        employee?: { role?: string; full_name?: string };
      } | null;
      if (data?.status !== 'ok' || !data.employee) {
        return { ok: false, isOwner: false };
      }
      const role = String(data.employee.role ?? '').trim().toLowerCase();
      return {
        ok: true,
        isOwner: role === 'owner',
        employeeName: data.employee.full_name,
      };
    }

    if (params.bearerToken && !APP_SESSION_TOKEN_REGEX.test(params.bearerToken)) {
      const res = await fetch(`${sbConfig.url}/rest/v1/rpc/get_my_employee_profile`, {
        method: 'POST',
        headers: {
          apikey: sbConfig.anonKey,
          Authorization: `Bearer ${params.bearerToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      if (!res.ok) return { ok: false, isOwner: false };
      const data = (await res.json().catch(() => null)) as {
        role?: string;
        full_name?: string;
      } | null;
      if (!data) return { ok: false, isOwner: false };
      const role = String(data.role ?? '').trim().toLowerCase();
      return { ok: true, isOwner: role === 'owner', employeeName: data.full_name };
    }
  } catch {
    return { ok: false, isOwner: false };
  }

  return { ok: false, isOwner: false };
}

/**
 * Resolve email Owner aktif langsung dari Supabase memakai RPC
 * `get_owner_alert_emails` (tanpa service_role). Fallback ke env/default
 * dilakukan oleh `resolveTargetOwnerEmails`.
 */
async function fetchRegisteredOwnerEmails(params: {
  sessionToken?: string | null;
  bearerToken?: string | null;
  env: Record<string, string | undefined>;
}): Promise<string[]> {
  const sbConfig = resolveServerSupabaseConfig(params.env);
  if (!sbConfig) return [];

  const candidateAppToken =
    params.sessionToken && APP_SESSION_TOKEN_REGEX.test(params.sessionToken)
      ? params.sessionToken
      : params.bearerToken && APP_SESSION_TOKEN_REGEX.test(params.bearerToken)
        ? params.bearerToken
        : null;

  const headers: Record<string, string> = {
    apikey: sbConfig.anonKey,
    Authorization:
      params.bearerToken && !APP_SESSION_TOKEN_REGEX.test(params.bearerToken)
        ? `Bearer ${params.bearerToken}`
        : `Bearer ${sbConfig.anonKey}`,
    'Content-Type': 'application/json',
  };
  if (candidateAppToken) {
    headers['x-client-info'] = `brewflow-server bf-sess=${candidateAppToken.toLowerCase()}`;
  }

  try {
    const rpcRes = await fetch(`${sbConfig.url}/rest/v1/rpc/get_owner_alert_emails`, {
      method: 'POST',
      headers,
      body: '{}',
    });
    if (!rpcRes.ok) return [];
    const rpcData = (await rpcRes.json().catch(() => null)) as unknown;
    if (!Array.isArray(rpcData)) return [];
    const extracted = rpcData.map((row) =>
      typeof row === 'string'
        ? row
        : row && typeof row === 'object' && 'email' in row
          ? String((row as { email?: unknown }).email ?? '')
          : ''
    );
    return parseValidEmailList(extracted);
  } catch {
    return [];
  }
}

export default async function handleSendReportEmailRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { sent: false, error: 'Method tidak diizinkan.' });
    return;
  }

  if (!isSameOriginRequest(req.headers)) {
    sendJson(res, 403, { sent: false, error: 'Permintaan tidak valid.' });
    return;
  }

  const sessionCookie = parseSessionCookieHeader(getHeaderValue(req.headers, 'cookie'));
  const authHeader = (getHeaderValue(req.headers, 'authorization') ?? '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : null;

  if (!sessionCookie && !bearerToken) {
    sendJson(res, 401, {
      sent: false,
      error: 'Sesi aktif diperlukan untuk mengirim analisa ke Owner.',
    });
    return;
  }

  const verification = await verifyOwnerSessionWithSupabase({
    sessionToken: sessionCookie?.token ?? null,
    bearerToken,
    env: process.env,
  });
  if (!verification.ok) {
    sendJson(res, 401, {
      sent: false,
      error: verification.error || 'Token sesi tidak valid atau sudah kedaluwarsa.',
    });
    return;
  }
  if (!verification.isOwner) {
    sendJson(res, 403, {
      sent: false,
      error: 'Hanya Owner (superadmin) yang dapat mengirim analisa laporan ke Owner.',
    });
    return;
  }

  const rawBody = await readJsonBody(req);
  const data = parseOwnerReportEmailPayload(rawBody);
  if (!data) {
    sendJson(res, 400, {
      sent: false,
      error: 'Payload analisa tidak valid. Periode (yearMonth) wajib berformat YYYY-MM.',
    });
    return;
  }
  if (verification.employeeName && data.senderName === 'Owner') {
    data.senderName = verification.employeeName.trim().slice(0, 120) || data.senderName;
  }

  const registeredOwnerEmails = await fetchRegisteredOwnerEmails({
    sessionToken: sessionCookie?.token ?? null,
    bearerToken,
    env: process.env,
  });
  const targetOwnerEmails = resolveTargetOwnerEmails(process.env, registeredOwnerEmails);
  const targetOwnerEmailLabel = targetOwnerEmails.join(', ');
  const { subject, text, html } = buildReportEmailContent(data);

  // Option 1 (Primary): Google Gmail SMTP (Sandi Aplikasi)
  const gmailUser = (process.env.GMAIL_USER ?? '').trim();
  const gmailAppPassword = normalizeGmailAppPassword(process.env.GMAIL_APP_PASSWORD);

  if (gmailUser && gmailAppPassword) {
    if (!EMAIL_PATTERN.test(gmailUser)) {
      sendJson(res, 200, {
        sent: false,
        configured: true,
        provider: 'gmail_smtp',
        to: targetOwnerEmailLabel,
        error: 'Format GMAIL_USER pada Environment Variables tidak valid.',
      });
      return;
    }
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: gmailUser, pass: gmailAppPassword },
      });
      const info = await transporter.sendMail({
        from: `"${data.shopName.replaceAll('"', '')}" <${gmailUser}>`,
        to: targetOwnerEmails.join(', '),
        subject,
        text,
        html,
      });
      sendJson(res, 200, {
        sent: true,
        configured: true,
        provider: 'gmail_smtp',
        to: targetOwnerEmailLabel,
        id: info.messageId ?? null,
      });
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim via Gmail SMTP.';
      sendJson(res, 200, {
        sent: false,
        configured: true,
        provider: 'gmail_smtp',
        to: targetOwnerEmailLabel,
        error: `Gmail SMTP gagal: ${msg}. Pastikan Verifikasi 2 Langkah aktif dan GMAIL_APP_PASSWORD adalah Sandi Aplikasi 16 karakter.`,
      });
      return;
    }
  }

  // Option 2 (Fallback): Resend API
  const resendApiKey = (process.env.RESEND_API_KEY ?? '').trim();
  if (resendApiKey) {
    try {
      const fromEmail =
        (process.env.ALERT_FROM_EMAIL ?? '').trim() || `${data.shopName} <onboarding@resend.dev>`;
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: targetOwnerEmails,
          subject,
          text,
          html,
        }),
      });
      const resendBody = (await resendRes.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
      if (!resendRes.ok) {
        sendJson(res, 200, {
          sent: false,
          configured: true,
          provider: 'resend',
          to: targetOwnerEmailLabel,
          error: resendBody.message || `Resend API HTTP ${resendRes.status}`,
        });
        return;
      }
      sendJson(res, 200, {
        sent: true,
        configured: true,
        provider: 'resend',
        to: targetOwnerEmailLabel,
        id: resendBody.id ?? null,
      });
      return;
    } catch (err) {
      sendJson(res, 200, {
        sent: false,
        configured: true,
        provider: 'resend',
        to: targetOwnerEmailLabel,
        error: err instanceof Error ? err.message : 'Gagal menghubungi Resend API.',
      });
      return;
    }
  }

  sendJson(res, 200, {
    sent: false,
    configured: false,
    to: targetOwnerEmailLabel,
    error:
      'GMAIL_USER & GMAIL_APP_PASSWORD belum dipasang di Vercel Environment Variables. Tambahkan keduanya untuk mengirim email langsung via Sandi Aplikasi Google.',
  });
}
