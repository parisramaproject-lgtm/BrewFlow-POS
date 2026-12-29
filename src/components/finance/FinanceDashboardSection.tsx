import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  Calendar,
  Coffee,
  CreditCard,
  Layers,
  Package,
  Plus,
  TrendingDown,
  TrendingUp,
  Wallet,
  Wrench,
} from 'lucide-react';
import {
  EXPENSE_PAYMENT_METHOD_ORDER,
  type FinanceDashboardMetrics,
  type FinancePeriodPreset,
} from '../../utils/financeAnalytics';
import { formatRupiah, formatShortDate } from '../../utils/format';

interface FinanceDashboardSectionProps {
  metrics: FinanceDashboardMetrics;
  periodPreset: FinancePeriodPreset;
  customMonth: string;
  onChangePeriodPreset: (preset: FinancePeriodPreset) => void;
  onChangeCustomMonth: (month: string) => void;
  isOwner: boolean;
  onJumpToIncome: () => void;
  onJumpToPurchasing: () => void;
}

const PERIOD_OPTIONS: Array<{ id: Exclude<FinancePeriodPreset, 'custom_month'>; label: string }> = [
  { id: 'month', label: 'Bulan Ini' },
  { id: 'today', label: 'Hari Ini' },
  { id: '7d', label: '7 Hari' },
  { id: 'all', label: 'Semua' },
];

export function FinanceDashboardSection({
  metrics,
  periodPreset,
  customMonth,
  onChangePeriodPreset,
  onChangeCustomMonth,
  isOwner,
  onJumpToIncome,
  onJumpToPurchasing,
}: FinanceDashboardSectionProps) {
  const isProfitPositive = metrics.cafeProfit >= 0;
  const isCashFlowPositive = metrics.netCashFlow >= 0;

  const paymentMethodEntries = Object.entries(metrics.incomeByPaymentMethod)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1]);

  const cashBalanceRows = [metrics.cashMethodBalances.qris, metrics.cashMethodBalances.cash];

  const isFinanceGroundedValuation = metrics.valuationSource === 'finance_purchases';

  const inventorySegments = [
    {
      id: 'asset',
      label: 'Total Aset & Peralatan',
      value: metrics.totalAssetValue,
      count: metrics.assetSkuCount,
      icon: Wrench,
      barColor: 'bg-[#1A2E26]',
      badgeClass: 'bg-[#F3F4F6] text-[#1A2E26]',
    },
    {
      id: 'raw_material',
      label: 'Total Bahan Baku',
      value: metrics.totalRawMaterialValue,
      count: metrics.rawMaterialSkuCount,
      icon: Coffee,
      barColor: 'bg-[#109A58]',
      badgeClass: 'bg-[#E6F5EE] text-[#109A58]',
    },
    {
      id: 'packaging',
      label: 'Kemasan & Perlengkapan',
      value: metrics.totalPackagingValue,
      count: metrics.packagingSkuCount,
      icon: Package,
      barColor: 'bg-[#2563EB]',
      badgeClass: 'bg-[#EFF6FF] text-[#2563EB]',
    },
    ...(!isFinanceGroundedValuation || metrics.totalOperationalStockValue > 0
      ? [
          {
            id: 'operational',
            label: 'Stok Operasional',
            value: metrics.totalOperationalStockValue,
            count: metrics.operationalSkuCount,
            icon: Layers,
            barColor: 'bg-[#D97706]',
            badgeClass: 'bg-[#FFFBEB] text-[#B45309]',
          },
        ]
      : []),
  ];

  const maxExpense = Math.max(
    1,
    ...metrics.expenseBreakdown.map((row) => row.total)
  );

  const posSalesExTax = Math.max(0, metrics.posSalesNetIncome - metrics.posSalesTax);
  const posSharePercent =
    metrics.totalCashInflow > 0
      ? Math.round((metrics.posSalesNetIncome / metrics.totalCashInflow) * 100)
      : 0;

  return (
    <div className="space-y-5" data-testid="finance-dashboard-section">
      {/* Period Filter & Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B7280] mr-1">
            <Calendar className="h-4 w-4 text-[#109A58]" />
            <span>Periode:</span>
          </div>
          <div className="inline-flex flex-wrap rounded-xl border border-[#E5E7EB] bg-[#F4F6F5] p-0.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`finance-period-${opt.id}`}
                onClick={() => onChangePeriodPreset(opt.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  periodPreset === opt.id
                    ? 'bg-white text-[#109A58] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#1A2E26]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="finance-custom-month" className="sr-only">
              Pilih Bulan Spesifik
            </label>
            <input
              id="finance-custom-month"
              data-testid="finance-custom-month"
              type="month"
              value={customMonth}
              onChange={(e) => {
                if (e.target.value) {
                  onChangeCustomMonth(e.target.value);
                  onChangePeriodPreset('custom_month');
                }
              }}
              className={`h-8 rounded-xl border px-2.5 text-xs font-semibold focus:border-[#109A58] focus:outline-none ${
                periodPreset === 'custom_month'
                  ? 'border-[#109A58] bg-[#E6F5EE]/60 text-[#109A58]'
                  : 'border-[#E5E7EB] bg-white text-[#4B5563]'
              }`}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="finance-quick-add-income"
            onClick={onJumpToIncome}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#109A58] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0D8A4E]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Catat Pemasukan</span>
          </button>
          <button
            type="button"
            data-testid="finance-quick-add-purchase"
            onClick={onJumpToPurchasing}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-4 text-xs font-semibold text-[#1A2E26] transition-colors hover:border-[#109A58] hover:text-[#109A58]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Catat Pembelian</span>
          </button>
        </div>
      </div>

      {/* Row 1: 4 Primary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Total Pemasukan */}
        <div
          data-testid="finance-kpi-inflow"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#6B7280]">Total Pemasukan</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F5EE] text-[#109A58]">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-xl font-bold text-[#1A2E26] tabular-nums">
            {formatRupiah(metrics.totalCashInflow)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6B7280] tabular-nums">
            Kasir POS: <strong className="text-[#109A58]">{formatRupiah(metrics.posSalesNetIncome)}</strong> ({metrics.posSalesCount} order)
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums">
            Non-Penjualan &amp; Modal: <strong className="text-[#1A2E26]">{formatRupiah(metrics.manualTotalIncome)}</strong>
          </p>
        </div>

        {/* KPI 2: Total Pengeluaran */}
        <div
          data-testid="finance-kpi-outflow"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#6B7280]">Total Pengeluaran</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#EF4444]">
              <ArrowDownRight className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-xl font-bold text-[#1A2E26] tabular-nums">
            {formatRupiah(metrics.totalPurchaseAccrual)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6B7280] tabular-nums">
            Stok &amp; Aset: <strong className="text-[#1A2E26]">{formatRupiah(metrics.stockAndAssetPurchases)}</strong> · Opex: <strong className="text-[#1A2E26]">{formatRupiah(metrics.operatingExpenses)}</strong>
          </p>
          {metrics.pettyCashExpenseTotal > 0 && (
            <p
              data-testid="finance-kpi-petty-cash"
              className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums"
            >
              Termasuk petty cash kasir: {formatRupiah(metrics.pettyCashExpenseTotal)} ({metrics.pettyCashExpenseCount}x)
            </p>
          )}
          {metrics.unpaidPurchaseTotal > 0 ? (
            <p className="mt-0.5 text-[11px] text-[#D97706] tabular-nums">
              Tempo belum dibayar: {formatRupiah(metrics.unpaidPurchaseTotal)} · Kas keluar riil: {formatRupiah(metrics.totalCashOutflow)}
            </p>
          ) : null}
          {metrics.totalPurchaseDiscountSaved > 0 ? (
            <p className="mt-0.5 text-[11px] font-medium text-[#109A58] tabular-nums">
              Hemat diskon &amp; voucher: {formatRupiah(metrics.totalPurchaseDiscountSaved)}
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums">
              {metrics.purchaseCount} transaksi tercatat
            </p>
          )}
        </div>

        {/* KPI 3: Laba / Rugi Operasional (Owner) or Arus Kas Bersih (Manager) */}
        <div
          data-testid="finance-kpi-profit"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#6B7280]">
              {isOwner ? 'Keuntungan Kafe' : 'Arus Kas Bersih'}
            </span>
            <span
              className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                (isOwner ? isProfitPositive : isCashFlowPositive)
                  ? 'bg-[#E6F5EE] text-[#109A58]'
                  : 'bg-[#FEF2F2] text-[#EF4444]'
              }`}
            >
              {(isOwner ? isProfitPositive : isCashFlowPositive) ? (
                <TrendingUp className="h-4 w-4" />
              ) : (
                <TrendingDown className="h-4 w-4" />
              )}
            </span>
          </div>
          {isOwner ? (
            <>
              <p
                data-testid="finance-kpi-cafe-profit"
                className={`mt-2 text-xl font-bold tabular-nums ${
                  isProfitPositive ? 'text-[#109A58]' : 'text-[#EF4444]'
                }`}
              >
                {metrics.cafeProfit < 0 ? '-' : ''}
                {formatRupiah(Math.abs(metrics.cafeProfit))}
              </p>
              <p className="mt-1.5 text-[11px] text-[#6B7280] tabular-nums">
                Laba Kotor Kafe: <strong className="text-[#1A2E26]">{formatRupiah(metrics.cafeGrossProfit)}</strong>
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums">
                Beban Operasional Kafe:{' '}
                <strong className="text-[#1A2E26]">{formatRupiah(metrics.cafeOperatingExpenses)}</strong>
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums">
                Arus Kas Bersih:{' '}
                <strong className={isCashFlowPositive ? 'text-[#109A58]' : 'text-[#EF4444]'}>
                  {metrics.netCashFlow < 0 ? '-' : ''}
                  {formatRupiah(Math.abs(metrics.netCashFlow))}
                </strong>
              </p>
            </>
          ) : (
            <>
              <p
                className={`mt-2 text-xl font-bold tabular-nums ${
                  isCashFlowPositive ? 'text-[#109A58]' : 'text-[#EF4444]'
                }`}
              >
                {metrics.netCashFlow < 0 ? '-' : ''}
                {formatRupiah(Math.abs(metrics.netCashFlow))}
              </p>
              <p className="mt-1.5 text-[11px] text-[#6B7280]">
                Selisih kas masuk &amp; kas keluar periode terpilih
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7280]">
                Detail margin &amp; HPP khusus akses Owner
              </p>
            </>
          )}
        </div>

        {/* KPI 4: Total Aset & Bahan Baku (Real-Time) */}
        <div
          data-testid="finance-kpi-assets"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#6B7280]">Total Aset &amp; Stok</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4F6F5] text-[#1A2E26]">
              <Boxes className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-xl font-bold text-[#1A2E26] tabular-nums">
            {formatRupiah(metrics.totalInventoryValuation)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#6B7280] tabular-nums">
            Aset: <strong className="text-[#1A2E26]">{formatRupiah(metrics.totalAssetValue)}</strong>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B7280] tabular-nums">
            Bahan Baku: <strong className="text-[#109A58]">{formatRupiah(metrics.totalRawMaterialValue)}</strong>
          </p>
        </div>
      </div>

      {/* Row 2: 2-Column Integrated Analytical Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Laporan Laba Rugi & Arus Kas */}
        <section
          data-testid="finance-pnl-card"
          aria-label="Laporan Laba Rugi dan Arus Kas"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#1A2E26]">
                  {isOwner ? 'Laporan Laba Rugi & Arus Kas Terpadu' : 'Ringkasan Arus Kas Terpadu'}
                </h2>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  Tarik otomatis dari penjualan kasir selesai, pemasukan lain, pembelian &amp; jatah karyawan.
                </p>
              </div>
              <Wallet className="h-5 w-5 shrink-0 text-[#109A58]" />
            </div>

            <div className="mt-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5563]">
                  Penjualan Kasir Selesai (Otomatis POS{isOwner ? ', ex-pajak' : ''})
                </span>
                <span className="font-semibold text-[#1A2E26] tabular-nums">
                  {formatRupiah(isOwner ? posSalesExTax : metrics.posSalesNetIncome)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5563]">Pemasukan Non-Penjualan Operasional</span>
                <span className="font-semibold text-[#109A58] tabular-nums">
                  +{formatRupiah(metrics.manualOperatingIncome)}
                </span>
              </div>

              {isOwner && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">
                      Pendapatan Operasional (Penjualan ex-pajak + Non-Penjualan)
                    </span>
                    <span className="font-semibold text-[#1A2E26] tabular-nums">
                      {formatRupiah(metrics.operatingRevenue)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">HPP Penjualan Terjual (Resep Menu)</span>
                    <span className="font-semibold text-[#EF4444] tabular-nums">
                      -{formatRupiah(metrics.salesHppCost)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F9FAFB] px-3 py-2 font-semibold">
                    <span className="text-[#1A2E26]">Laba Kotor Kafe</span>
                    <span className="text-[#109A58] tabular-nums">
                      {formatRupiah(metrics.cafeGrossProfit)}
                    </span>
                  </div>

                  <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                    Beban Operasional Kafe (Non-HPP)
                  </p>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">Beban Gaji Karyawan</span>
                    <span className="font-semibold text-[#EF4444] tabular-nums">
                      -{formatRupiah(metrics.employeeSalaryExpense)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">
                      Beban Operasional Lain (Sewa, Utilitas, dll.)
                    </span>
                    <span className="font-semibold text-[#EF4444] tabular-nums">
                      -{formatRupiah(metrics.otherOperatingExpenses)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">
                      Petty Cash Kasir ({metrics.pettyCashExpenseCount} transaksi)
                    </span>
                    <span className="font-semibold text-[#EF4444] tabular-nums">
                      -{formatRupiah(metrics.pettyCashExpenseTotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">
                      Beban HPP Jatah Karyawan ({metrics.employeeAllowanceCount} porsi)
                    </span>
                    <span className="font-semibold text-[#EF4444] tabular-nums">
                      -{formatRupiah(metrics.employeeAllowanceHpp)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-dashed border-[#E5E7EB] pt-2 font-semibold">
                    <span className="text-[#1A2E26]">Total Beban Operasional Kafe</span>
                    <span className="text-[#EF4444] tabular-nums">
                      -{formatRupiah(metrics.cafeOperatingExpenses)}
                    </span>
                  </div>

                  <div
                    data-testid="finance-cafe-profit"
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-bold ${
                      isProfitPositive
                        ? 'border-[#109A58]/30 bg-[#E6F5EE]/70 text-[#065F46]'
                        : 'border-[#EF4444]/30 bg-[#FEF2F2] text-[#B91C1C]'
                    }`}
                  >
                    <span>Keuntungan Kafe</span>
                    <span className="tabular-nums">
                      {metrics.cafeProfit < 0 ? '-' : ''}
                      {formatRupiah(Math.abs(metrics.cafeProfit))}
                    </span>
                  </div>
                </>
              )}

              {!isOwner && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">
                      Biaya Operasional (Gaji, Sewa, Utilitas, dll.)
                    </span>
                    <span className="font-semibold text-[#EF4444] tabular-nums">
                      -{formatRupiah(Math.max(0, metrics.operatingExpenses - metrics.pettyCashExpenseTotal))}
                    </span>
                  </div>
                  {metrics.pettyCashExpenseTotal > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#4B5563]">
                        Petty Cash Kasir ({metrics.pettyCashExpenseCount} transaksi)
                      </span>
                      <span className="font-semibold text-[#EF4444] tabular-nums">
                        -{formatRupiah(metrics.pettyCashExpenseTotal)}
                      </span>
                    </div>
                  )}
                </>
              )}

              <div className="border-t border-dashed border-[#E5E7EB] pt-2.5 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  Posisi Kas &amp; Modal
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4B5563]">Dana Investor &amp; Tambahan Modal Owner</span>
                  <span className="font-semibold text-[#109A58] tabular-nums">
                    +{formatRupiah(metrics.manualCapitalIncome)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4B5563]">
                    Belanja Bahan Baku, Kemasan &amp; Aset
                  </span>
                  <span className="font-semibold text-[#EF4444] tabular-nums">
                    -{formatRupiah(metrics.stockAndAssetPurchases)}
                  </span>
                </div>
                {metrics.posSalesTax > 0 && isOwner && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4B5563]">Pajak Terkumpul dari Penjualan</span>
                    <span className="font-semibold text-[#1A2E26] tabular-nums">
                      +{formatRupiah(metrics.posSalesTax)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-[#1A2E26] px-4 py-3 text-white">
            <div>
              <p className="text-xs font-semibold">Arus Kas Bersih (Kas Masuk − Kas Keluar)</p>
              <p className="text-[11px] text-white/70">
                Termasuk modal/investor dan penjualan kasir; pengeluaran kas kafe/keuntungan kafe
                (tanpa Owner Lain &amp; Dana Talang)
              </p>
            </div>
            <span
              className={`text-base font-bold tabular-nums whitespace-nowrap ${
                isCashFlowPositive ? 'text-[#6EE7B7]' : 'text-[#FCA5A5]'
              }`}
            >
              {metrics.netCashFlow < 0 ? '-' : '+'}
              {formatRupiah(Math.abs(metrics.netCashFlow))}
            </span>
          </div>
        </section>

        {/* Right: Total Aset, Bahan Baku & Valuasi Inventori Real-Time */}
        <section
          data-testid="finance-assets-card"
          aria-label="Valuasi Aset dan Bahan Baku Real-Time"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3.5">
              <div>
                <h2 className="text-sm font-semibold text-[#1A2E26]">
                  Total Aset, Bahan Baku &amp; Valuasi Stok
                </h2>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  {isFinanceGroundedValuation
                    ? 'Menyesuaikan realisasi total biaya Aset, Bahan Baku & Kemasan di Data Keuangan.'
                    : 'Estimasi dari data master Inventori & harga beli terakhir.'}
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#E6F5EE] px-2.5 py-1 text-[11px] font-semibold text-[#109A58]">
                {isFinanceGroundedValuation ? 'Data Keuangan' : 'Master Stok'}
              </span>
            </div>

            <div className="mt-4 space-y-3.5">
              {inventorySegments.map((seg) => {
                const Icon = seg.icon;
                const pct =
                  metrics.totalInventoryValuation > 0
                    ? Math.round((seg.value / metrics.totalInventoryValuation) * 100)
                    : 0;
                return (
                  <div key={seg.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${seg.badgeClass}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#1A2E26]">
                            {seg.label}
                          </p>
                          <p className="text-[11px] text-[#6B7280]">
                            {seg.count}{' '}
                            {isFinanceGroundedValuation ? 'transaksi tercatat' : 'item terdaftar'} ·{' '}
                            {pct}% dari total aset &amp; stok
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-sm font-bold text-[#1A2E26] tabular-nums">
                        {formatRupiah(seg.value)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#F4F6F5]">
                      <div
                        className={`h-full rounded-full transition-all ${seg.barColor}`}
                        style={{ width: `${Math.max(seg.value > 0 ? 4 : 0, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            {metrics.lowStockSkuCount > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F59E0B]/35 bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
                <span className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
                  <span>
                    {metrics.lowStockSkuCount} bahan baku / kemasan berada di bawah batas stok aman.
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onJumpToPurchasing}
                  className="shrink-0 font-semibold text-[#B45309] underline hover:text-[#92400E]"
                >
                  Restock
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-[#1A2E26]">
                  Total Valuasi Aset &amp; Inventori Kedai
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  Gabungan Aset, Bahan Baku, Kemasan &amp; Operasional
                </p>
              </div>
              <span className="text-base font-bold text-[#109A58] tabular-nums whitespace-nowrap">
                {formatRupiah(metrics.totalInventoryValuation)}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Row 3: Payment Methods & Expense Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Komposisi Sumber Pemasukan */}
        <section
          aria-label="Komposisi Sumber Pemasukan"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1A2E26]">
                Komposisi Pemasukan &amp; Metode Terima
              </h3>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                {posSharePercent}% dari penjualan kasir otomatis · {100 - posSharePercent}% dari non-penjualan &amp; modal
              </p>
            </div>
            <CreditCard className="h-4 w-4 text-[#109A58]" />
          </div>

          {paymentMethodEntries.length === 0 ? (
            <p className="mt-4 text-xs text-[#6B7280]">
              Belum ada pemasukan pada periode terpilih.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {paymentMethodEntries.map(([method, amount]) => {
                const pct =
                  metrics.totalCashInflow > 0
                    ? Math.round((amount / metrics.totalCashInflow) * 100)
                    : 0;
                return (
                  <div key={method} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#1A2E26]">{method}</span>
                      <span className="font-semibold text-[#1A2E26] tabular-nums">
                        {formatRupiah(amount)}{' '}
                        <span className="font-normal text-[#6B7280]">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#F4F6F5]">
                      <div
                        className="h-full rounded-full bg-[#109A58]"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Rincian Pengeluaran per Kategori */}
        <section
          aria-label="Rincian Pengeluaran per Kategori"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1A2E26]">
                Rincian Pengeluaran per Kategori
              </h3>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Terhubung langsung dengan pencatatan Pembelian &amp; Biaya Operasional.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#6B7280] tabular-nums">
              {metrics.purchaseCount} transaksi
            </span>
          </div>

          {metrics.expenseBreakdown.length === 0 ? (
            <p className="mt-4 text-xs text-[#6B7280]">
              Belum ada pengeluaran tercatat pada periode terpilih.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {metrics.expenseBreakdown.slice(0, 6).map((row) => {
                const widthPct = Math.round((row.total / maxExpense) * 100);
                return (
                  <div key={row.categoryId} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#1A2E26]">
                        {row.label}{' '}
                        <span className="font-normal text-[#6B7280]">({row.count}x)</span>
                      </span>
                      <span className="shrink-0 font-semibold text-[#1A2E26] tabular-nums">
                        {formatRupiah(row.total)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#F4F6F5]">
                      <div
                        className={`h-full rounded-full ${
                          row.group === 'stock_asset' ? 'bg-[#1A2E26]' : 'bg-[#EF4444]/80'
                        }`}
                        style={{ width: `${Math.max(4, widthPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Pengeluaran per Metode Bayar & Tunggakan */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section
          data-testid="finance-expense-payment-methods"
          aria-label="Pengeluaran Kafe per Metode Bayar"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#1A2E26]">
                Pengeluaran Kafe per Metode Bayar
              </h3>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Pembelian stok, aset, operasional dari kas kafe/keuntungan kafe yang sudah dibayar
                + petty cash (masuk Tunai). Owner Lain &amp; Dana Talang tidak mengurangi kas kafe.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#6B7280] tabular-nums whitespace-nowrap">
              Total: {formatRupiah(metrics.expenseByPaymentMethodTotal)}
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            {EXPENSE_PAYMENT_METHOD_ORDER.map((label) => {
              const amount = metrics.expenseByPaymentMethod[label] ?? 0;
              const pct =
                metrics.expenseByPaymentMethodTotal > 0
                  ? Math.round((amount / metrics.expenseByPaymentMethodTotal) * 100)
                  : 0;
              return (
                <div key={label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#1A2E26]">
                      {label}
                      {label === 'Tunai' && metrics.pettyCashExpenseTotal > 0 && (
                        <span className="ml-1 font-normal text-[#6B7280]">
                          (termasuk petty cash {formatRupiah(metrics.pettyCashExpenseTotal)})
                        </span>
                      )}
                    </span>
                    <span className="font-semibold text-[#1A2E26] tabular-nums">
                      {formatRupiah(amount)}{' '}
                      <span className="font-normal text-[#6B7280]">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F4F6F5]">
                    <div
                      className="h-full rounded-full bg-[#1A2E26]"
                      style={{ width: `${amount > 0 ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] text-[#6B7280]">
            HPP Penjualan &amp; Jatah Karyawan tidak termasuk karena bukan transaksi pembayaran.
          </p>
        </section>

        <section
          data-testid="finance-outstanding-payables"
          aria-label="Tunggakan Belum Dibayar"
          className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#1A2E26]">
                  Tunggakan Belum Dibayar
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  Seluruh invoice pembelian belum lunas sampai akhir periode, termasuk bulan sebelumnya.
                </p>
              </div>
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
            </div>
            <p
              data-testid="finance-outstanding-payable-total"
              className="mt-4 text-2xl font-bold text-[#D97706] tabular-nums"
            >
              {formatRupiah(metrics.outstandingPayableTotal)}
            </p>
            <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
              {metrics.outstandingPayableCount} invoice belum lunas
            </p>
          </div>
          <div className="mt-4 rounded-xl border border-[#F59E0B]/35 bg-[#FFFBEB] px-3.5 py-2.5 text-[11px] text-[#92400E]">
            Tunggakan tidak dijumlahkan ke total sudah dibayar. Pembelian tempo yang
            diselesaikan pada periode ini masuk ke metode bayar bulan pembayaran.
          </div>
        </section>
      </div>

      {/* Row 4B: Talangan Owner Belum Diganti */}
      <section
        data-testid="finance-unpaid-owner-advances"
        aria-label="Talangan Owner Belum Diganti"
        className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB]/45 p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#FDE68A] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1A2E26]">Talangan Owner Belum Diganti</h3>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              Pengeluaran berstatus &quot;Belum Dibayar&quot; yang ditandai dibayarkan oleh seseorang
              (kolom Dibayarkan Oleh). Dana pribadi yang ditalangi wajib diganti ke pihak tersebut.
            </p>
          </div>
          <Wallet className="h-4 w-4 shrink-0 text-[#B45309]" />
        </div>

        <div className="mt-4">
          <p
            data-testid="finance-unpaid-owner-advance-total"
            className="text-2xl font-bold text-[#B45309] tabular-nums"
          >
            {formatRupiah(metrics.unpaidOwnerAdvanceTotal)}
          </p>
          <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
            {metrics.unpaidOwnerAdvanceCount} invoice belum diganti ·{' '}
            {metrics.unpaidOwnerAdvancesByPayer.length} pihak
          </p>
        </div>

        {metrics.unpaidOwnerAdvancesByPayer.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-[#FDE68A] bg-white/70 px-3.5 py-3 text-xs text-[#6B7280]">
            Tidak ada talangan Owner yang belum diganti pada periode ini.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {metrics.unpaidOwnerAdvancesByPayer.map((group) => (
              <div
                key={group.payerName}
                data-testid={`finance-owner-advance-${group.payerName}`}
                className="rounded-xl border border-[#FDE68A] bg-white/80 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1A2E26]">{group.payerName}</span>
                  <span className="text-xs font-semibold text-[#B45309] tabular-nums">
                    {formatRupiah(group.total)}{' '}
                    <span className="font-normal text-[#6B7280]">({group.count} invoice)</span>
                  </span>
                </div>
                <ul className="mt-2 divide-y divide-[#FEF3C7] text-[11px] text-[#4B5563]">
                  {group.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1.5"
                    >
                      <span className="min-w-0">
                        <span className="font-mono font-semibold text-[#1A2E26]">
                          {item.invoiceNumber}
                        </span>{' '}
                        · {item.supplierName} · {item.categoryLabel} ·{' '}
                        {formatShortDate(item.purchaseDate)}
                        {item.dueDate ? ` · Tempo ${item.dueDate}` : ''}
                      </span>
                      <span className="shrink-0 font-semibold text-[#1A2E26] tabular-nums">
                        {formatRupiah(item.totalCost)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 rounded-xl border border-[#F59E0B]/35 bg-white/70 px-3.5 py-2.5 text-[11px] text-[#92400E]">
          Talangan ini juga masih tercatat dalam Tunggakan Belum Dibayar sampai statusnya diubah
          menjadi Sudah Dibayar. Tidak dijumlahkan ke total pengeluaran sudah dibayar.
        </div>
      </section>

      {/* Row 5: Saldo Akhir QRIS & Tunai */}
      <section
        data-testid="finance-cash-method-balances"
        aria-label="Saldo Akhir QRIS dan Tunai"
        className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1A2E26]">
              Saldo Akhir QRIS &amp; Tunai (Per Periode)
            </h3>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              Kas masuk (POS selesai + pemasukan manual) dikurangi pengeluaran kas kafe yang sudah
              dibayar per metode pada periode terpilih saja. Dihitung per periode/bulan, bukan
              akumulasi saldo bulan sebelumnya. Tunai termasuk petty cash. Owner Lain &amp; Dana
              Talang dikecualikan.
            </p>
          </div>
          <Wallet className="h-4 w-4 shrink-0 text-[#109A58]" />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {cashBalanceRows.map((row) => (
            <div
              key={row.method}
              data-testid={`finance-ending-${row.method}`}
              className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1A2E26]">{row.label}</span>
                <span
                  className={`text-lg font-bold tabular-nums ${
                    row.endingBalance < 0 ? 'text-[#EF4444]' : 'text-[#109A58]'
                  }`}
                >
                  {row.endingBalance < 0 ? '-' : ''}
                  {formatRupiah(Math.abs(row.endingBalance))}
                </span>
              </div>
              <dl className="mt-3 space-y-1.5 text-[11px] text-[#4B5563]">
                <div className="flex justify-between gap-2">
                  <dt>Kas Masuk Periode</dt>
                  <dd className="font-semibold tabular-nums text-[#109A58]">
                    +{formatRupiah(row.periodInflow)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Kas Keluar Periode</dt>
                  <dd className="font-semibold tabular-nums text-[#EF4444]">
                    -{formatRupiah(row.periodOutflow)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-t border-dashed border-[#E5E7EB] pt-1.5">
                  <dt className="font-semibold text-[#1A2E26]">Saldo Akhir Periode</dt>
                  <dd className="font-bold tabular-nums text-[#1A2E26]">
                    {formatRupiah(row.endingBalance)}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
