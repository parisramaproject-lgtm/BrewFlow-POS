import assert from 'node:assert/strict';
import test from 'node:test';
import type { MonthlyOwnerReportMetrics } from '../utils/excelExport';
import { buildOwnerReportEmailPayload } from './ownerReportEmailService';

function buildMetrics(overrides: Partial<MonthlyOwnerReportMetrics> = {}): MonthlyOwnerReportMetrics {
  return {
    yearMonth: '2026-11',
    monthLabel: 'November 2026',
    completedOrderCount: 10,
    cancelledOrderCount: 1,
    grossSales: 1000000,
    memberDiscounts: 0,
    voucherDiscounts: 0,
    taxCollected: 0,
    netSalesRevenue: 1000000,
    posSalesExTax: 1000000,
    nonSalesOperatingIncome: 0,
    capitalInjectionIncome: 0,
    nonSalesIncomeCount: 0,
    totalOperatingRevenue: 1000000,
    totalCashInflow: 1000000,
    soldHppCost: 300000,
    foodCostPercent: 30,
    grossProfit: 700000,
    grossMarginPercent: 70,
    cashRevenue: 1000000,
    qrisRevenue: 0,
    debitRevenue: 0,
    purchaseCount: 0,
    totalPurchaseNet: 0,
    rawMaterialPurchaseNet: 0,
    packagingPurchaseNet: 0,
    assetPurchaseNet: 0,
    stockPurchaseNet: 0,
    operationalExpenseNet: 100000,
    operationalExpenseBreakdown: [],
    stockExpenseBreakdown: [],
    fundingSourceBreakdown: [],
    unpaidExpenseTotal: 0,
    unpaidExpenseCount: 0,
    totalMarketplaceDiscounts: 0,
    totalShippingAndFees: 0,
    pettyCashOpeningBalance: 0,
    pettyCashTopUp: 0,
    pettyCashShiftOpening: 0,
    pettyCashExpenseTotal: 50000,
    pettyCashExpenseCount: 2,
    pettyCashRemainingBalance: 0,
    pettyCashUsagePercent: 0,
    pettyCashWeeklyBreakdown: [],
    pettyCashCategoryBreakdown: [],
    employeeAllowanceCount: 0,
    employeeAllowanceHppCost: 0,
    totalOperatingExpensesAll: 150000,
    operatingNetProfit: 550000,
    netProfitMarginPercent: 55,
    employeeSalaryExpense: 60000,
    otherOperatingExpenses: 40000,
    cafeGrossProfit: 700000,
    cafeOperatingExpenses: 150000,
    cafeProfit: 550000,
    expenseByPaymentMethod: {
      QRIS: 0,
      Tunai: 50000,
      'Transfer Bank': 100000,
      'Kartu Debit': 0,
    },
    expenseByPaymentMethodTotal: 150000,
    outstandingPayableTotal: 0,
    outstandingPayableCount: 0,
    unpaidOwnerAdvanceTotal: 0,
    unpaidOwnerAdvanceCount: 0,
    unpaidOwnerAdvancesByPayer: [],
    cashMethodBalances: {
      qris: {
        method: 'qris',
        label: 'QRIS',
        periodInflow: 0,
        periodOutflow: 0,
        periodNetFlow: 0,
        endingBalance: 0,
      },
      cash: {
        method: 'cash',
        label: 'Tunai',
        periodInflow: 1000000,
        periodOutflow: 150000,
        periodNetFlow: 850000,
        endingBalance: 850000,
      },
    },
    totalCashOutflow: 150000,
    estimatedNetCashFlow: 850000,
    totalInventoryItems: 10,
    lowStockCount: 1,
    totalStockValuation: 500000,
    opnameSessionCount: 1,
    opnameDiscrepancyCount: 0,
    opnameVarianceValue: 0,
    ...overrides,
  };
}

test('buildOwnerReportEmailPayload maps metrics and caps breakdown lists', () => {
  const metrics = buildMetrics({
    operationalExpenseBreakdown: Array.from({ length: 15 }, (_, i) => ({
      categoryId: 'biaya_lain_lain',
      label: `Operasional ${i + 1}`,
      group: 'operational',
      total: 1000 * (i + 1),
      count: 1,
      sharePercent: 10,
    })),
    pettyCashCategoryBreakdown: Array.from({ length: 15 }, (_, i) => ({
      categoryId: 'lainnya',
      label: `Petty ${i + 1}`,
      shortLabel: `P${i + 1}`,
      total: 1000,
      count: 1,
      sharePercent: 5,
    })),
    unpaidOwnerAdvanceTotal: 99000,
    unpaidOwnerAdvanceCount: 8,
    unpaidOwnerAdvancesByPayer: Array.from({ length: 8 }, (_, gi) => ({
      payerName: `  Pembayar ${gi + 1}  `,
      total: 12345,
      count: 1,
      items: Array.from({ length: 8 }, (_, ii) => ({
        id: `adv-${gi}-${ii}`,
        invoiceNumber: ` INV-${gi + 1}-${ii + 1} `,
        supplierName: ` Supplier ${gi + 1}-${ii + 1} `,
        categoryLabel: 'Bahan Baku',
        purchaseDate: '2026-11-10T03:00:00.000Z',
        totalCost: 1500,
        fundingSource: 'dana_talang' as const,
        fundingSourceLabel: 'Dana Talang',
      })),
    })),
  });

  const payload = buildOwnerReportEmailPayload({
    metrics,
    shopName: '  BrewFlow Test  ',
    senderName: '  Owner Satu  ',
  });

  assert.equal(payload.yearMonth, '2026-11');
  assert.equal(payload.monthLabel, 'November 2026');
  assert.equal(payload.shopName, 'BrewFlow Test');
  assert.equal(payload.senderName, 'Owner Satu');
  assert.equal(payload.metrics.totalOperatingRevenue, 1000000);
  assert.equal(payload.metrics.operatingNetProfit, 550000);
  assert.equal(payload.metrics.employeeSalaryExpense, 60000);
  assert.equal(payload.metrics.otherOperatingExpenses, 40000);
  assert.equal(payload.metrics.cafeGrossProfit, 700000);
  assert.equal(payload.metrics.cafeOperatingExpenses, 150000);
  assert.equal(payload.metrics.cafeProfit, 550000);
  assert.equal(payload.metrics.expenseByPaymentMethod.Tunai, 50000);
  assert.equal(payload.metrics.expenseByPaymentMethod['Transfer Bank'], 100000);
  assert.equal(payload.metrics.expenseByPaymentMethodTotal, 150000);
  assert.equal(payload.metrics.cashMethodBalances.cash.endingBalance, 850000);
  assert.equal(payload.metrics.cashMethodBalances.qris.endingBalance, 0);
  assert.equal(payload.metrics.operationalExpenseBreakdown.length, 12);
  assert.equal(payload.metrics.pettyCashCategoryBreakdown.length, 12);
  assert.deepEqual(payload.metrics.operationalExpenseBreakdown[0], {
    label: 'Operasional 1',
    total: 1000,
    count: 1,
  });
  assert.deepEqual(payload.metrics.pettyCashCategoryBreakdown[0], {
    shortLabel: 'P1',
    total: 1000,
    sharePercent: 5,
  });
  assert.equal(payload.metrics.unpaidOwnerAdvanceTotal, 99000);
  assert.equal(payload.metrics.unpaidOwnerAdvanceCount, 8);
  assert.equal(payload.metrics.unpaidOwnerAdvancesByPayer.length, 6);
  assert.equal(payload.metrics.unpaidOwnerAdvancesByPayer[0].payerName, 'Pembayar 1');
  assert.equal(payload.metrics.unpaidOwnerAdvancesByPayer[0].items.length, 5);
  assert.deepEqual(payload.metrics.unpaidOwnerAdvancesByPayer[0].items[0], {
    invoiceNumber: 'INV-1-1',
    supplierName: 'Supplier 1-1',
    purchaseDate: '2026-11-10T03:00:00.000Z',
    totalCost: 1500,
  });
});
