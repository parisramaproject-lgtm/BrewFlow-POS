import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReportEmailContent,
  formatReportPercent,
  formatReportRupiah,
  parseOwnerReportEmailPayload,
} from './send-report-email';

test('parseOwnerReportEmailPayload rejects invalid period and sanitizes payload', () => {
  assert.equal(parseOwnerReportEmailPayload(null), null);
  assert.equal(parseOwnerReportEmailPayload({}), null);
  assert.equal(parseOwnerReportEmailPayload({ yearMonth: '2026-13' }), null);
  assert.equal(parseOwnerReportEmailPayload({ yearMonth: '2026-1' }), null);

  const parsed = parseOwnerReportEmailPayload({
    yearMonth: '2026-11',
    shopName: '  BrewFlow <Script>  ',
    metrics: {
      totalOperatingRevenue: '12500000',
      operatingNetProfit: 3456789.4,
      netProfitMarginPercent: 27.654,
      grossSales: Infinity,
      completedOrderCount: -5,
      operationalExpenseBreakdown: Array.from({ length: 20 }, (_, i) => ({
        label: `Kategori ${i + 1}`,
        total: 1000 * (i + 1),
        count: 1,
      })),
      pettyCashCategoryBreakdown: [{ shortLabel: 'Bahan', total: 50000, sharePercent: 12.34 }],
      employeeSalaryExpense: 700000,
      otherOperatingExpenses: 2300000,
      cafeGrossProfit: 6000000,
      cafeOperatingExpenses: 3000000,
      cafeProfit: 4200000,
      expenseByPaymentMethod: {
        QRIS: 100000,
        Tunai: 250000,
        'Transfer Bank': 500000,
        'Kartu Debit': 50000,
        Lainnya: 999999,
      },
      expenseByPaymentMethodTotal: 900000,
      outstandingPayableTotal: 125000,
      outstandingPayableCount: 2,
      cashMethodBalances: {
        qris: {
          label: 'QRIS',
          periodInflow: 500000,
          periodOutflow: 100000,
          periodNetFlow: 400000,
          endingBalance: 500000,
          // Field kumulatif lama harus diabaikan oleh parser baru.
          openingBalance: 999999,
          cumulativeInflow: 9999999,
        },
        cash: {
          label: 'Tunai',
          periodInflow: 100000,
          periodOutflow: 250000,
          periodNetFlow: -150000,
          endingBalance: -100000,
        },
      },
      unpaidOwnerAdvanceTotal: 175000,
      unpaidOwnerAdvanceCount: 2,
      unpaidOwnerAdvancesByPayer: [
        {
          payerName: '  Owner <Ipan>  ',
          total: 175000,
          count: 2,
          items: Array.from({ length: 10 }, (_, i) => ({
            invoiceNumber: ` INV-${i + 1} `,
            supplierName: ` Supplier <${i + 1}> `,
            purchaseDate: '2026-11-10T03:00:00.000Z',
            totalCost: i === 0 ? 100000 : 83000,
          })),
        },
      ],
    },
  });

  assert.ok(parsed);
  assert.equal(parsed?.yearMonth, '2026-11');
  assert.equal(parsed?.monthLabel, 'November 2026');
  assert.equal(parsed?.shopName, 'BrewFlow <Script>');
  assert.equal(parsed?.totalOperatingRevenue, 12500000);
  assert.equal(parsed?.operatingNetProfit, 3456789);
  assert.equal(parsed?.netProfitMarginPercent, 27.7);
  assert.equal(parsed?.grossSales, 0);
  assert.equal(parsed?.completedOrderCount, 0);
  assert.equal(parsed?.operationalExpenseBreakdown.length, 12);
  assert.deepEqual(parsed?.pettyCashCategoryBreakdown, [
    { label: 'Bahan', total: 50000, sharePercent: 12.3 },
  ]);
  assert.equal(parsed?.employeeSalaryExpense, 700000);
  assert.equal(parsed?.otherOperatingExpenses, 2300000);
  assert.equal(parsed?.cafeGrossProfit, 6000000);
  assert.equal(parsed?.cafeOperatingExpenses, 3000000);
  assert.equal(parsed?.cafeProfit, 4200000);
  assert.deepEqual(parsed?.expenseByPaymentMethod, {
    QRIS: 100000,
    Tunai: 250000,
    'Transfer Bank': 500000,
    'Kartu Debit': 50000,
  });
  assert.equal(parsed?.expenseByPaymentMethodTotal, 900000);
  assert.equal(parsed?.outstandingPayableTotal, 125000);
  assert.equal(parsed?.outstandingPayableCount, 2);
  assert.equal(parsed?.cashMethodBalances.qris.endingBalance, 500000);
  assert.equal(parsed?.cashMethodBalances.qris.periodInflow, 500000);
  assert.equal(parsed?.cashMethodBalances.qris.periodOutflow, 100000);
  assert.equal('openingBalance' in (parsed?.cashMethodBalances.qris ?? {}), false);
  assert.equal(parsed?.cashMethodBalances.cash.endingBalance, -100000);
  assert.equal(parsed?.unpaidOwnerAdvanceTotal, 175000);
  assert.equal(parsed?.unpaidOwnerAdvanceCount, 2);
  assert.equal(parsed?.unpaidOwnerAdvancesByPayer.length, 1);
  assert.equal(parsed?.unpaidOwnerAdvancesByPayer[0].payerName, 'Owner <Ipan>');
  assert.equal(parsed?.unpaidOwnerAdvancesByPayer[0].items.length, 5);
  assert.deepEqual(parsed?.unpaidOwnerAdvancesByPayer[0].items[0], {
    invoiceNumber: 'INV-1',
    supplierName: 'Supplier <1>',
    purchaseDate: '2026-11-10T03:00:00.000Z',
    totalCost: 100000,
  });
});

test('buildReportEmailContent formats analysis, rupiah, and escapes HTML', () => {
  assert.equal(formatReportRupiah(12500000), 'Rp 12.500.000');
  assert.equal(formatReportRupiah(-250000), '-Rp 250.000');
  assert.equal(formatReportPercent(27.65), '27,7%');

  const parsed = parseOwnerReportEmailPayload({
    yearMonth: '2026-11',
    shopName: 'Kopi <Owner> & Co',
    senderName: 'Owner <Admin>',
    metrics: {
      completedOrderCount: 120,
      cancelledOrderCount: 2,
      grossSales: 20000000,
      memberDiscounts: 500000,
      voucherDiscounts: 250000,
      taxCollected: 1000000,
      posSalesExTax: 18250000,
      nonSalesOperatingIncome: 1000000,
      totalOperatingRevenue: 19250000,
      soldHppCost: 6000000,
      foodCostPercent: 32.9,
      grossProfit: 12250000,
      grossMarginPercent: 67.1,
      operationalExpenseNet: 3000000,
      pettyCashExpenseTotal: 750000,
      pettyCashExpenseCount: 5,
      employeeAllowanceHppCost: 200000,
      totalOperatingExpensesAll: 3950000,
      operatingNetProfit: 8300000,
      netProfitMarginPercent: 43.1,
      employeeSalaryExpense: 800000,
      otherOperatingExpenses: 2200000,
      cafeGrossProfit: 12250000,
      cafeOperatingExpenses: 3950000,
      cafeProfit: 8300000,
      expenseByPaymentMethod: {
        QRIS: 3000000,
        Tunai: 2500000,
        'Transfer Bank': 1000000,
        'Kartu Debit': 250000,
      },
      expenseByPaymentMethodTotal: 6750000,
      outstandingPayableTotal: 765000,
      outstandingPayableCount: 3,
      unpaidOwnerAdvanceTotal: 175000,
      unpaidOwnerAdvanceCount: 2,
      unpaidOwnerAdvancesByPayer: [
        {
          payerName: 'Owner <Ipan>',
          total: 175000,
          count: 2,
          items: [
            {
              invoiceNumber: 'INV-ADV-1',
              supplierName: 'Supplier <A>',
              purchaseDate: '2026-11-10T03:00:00.000Z',
              totalCost: 100000,
            },
            {
              invoiceNumber: 'INV-ADV-2',
              supplierName: 'Supplier B',
              purchaseDate: '2026-11-11T03:00:00.000Z',
              totalCost: 75000,
            },
          ],
        },
      ],
      cashMethodBalances: {
        qris: {
          label: 'QRIS',
          periodInflow: 12000000,
          periodOutflow: 3000000,
          periodNetFlow: 9000000,
          endingBalance: 9876000,
        },
        cash: {
          label: 'Tunai',
          periodInflow: 5000000,
          periodOutflow: 3155000,
          periodNetFlow: 1845000,
          endingBalance: 2345000,
        },
      },
      totalCashInflow: 20250000,
      totalCashOutflow: 6750000,
      estimatedNetCashFlow: 13500000,
      cashRevenue: 5000000,
      qrisRevenue: 12000000,
      debitRevenue: 1250000,
      totalStockValuation: 8000000,
      lowStockCount: 3,
      totalInventoryItems: 40,
      opnameSessionCount: 4,
      opnameDiscrepancyCount: 1,
      operationalExpenseBreakdown: [{ label: 'Listrik & Air', total: 450000, count: 2 }],
    },
  });

  assert.ok(parsed);
  const content = buildReportEmailContent(parsed!, {
    generatedAt: new Date('2026-12-01T02:00:00.000Z'),
  });

  assert.match(content.subject, /Kopi <Owner> & Co/);
  assert.match(content.subject, /November 2026/);
  assert.match(content.subject, /2026-11/);
  assert.match(content.text, /Total Pendapatan Operasional: Rp 19\.250\.000/);
  assert.match(content.text, /Laba Bersih Store: Rp 8\.300\.000 \(margin 43,1%\)/);
  assert.match(content.text, /Keuntungan Kafe: Rp 8\.300\.000 \(margin 43,1%\)/);
  assert.match(content.text, /Laba Kotor Kafe: Rp 12\.250\.000/);
  assert.match(content.text, /Beban Gaji Karyawan: -Rp 800\.000/);
  assert.match(content.text, /Beban Operasional Lainnya: -Rp 2\.200\.000/);
  assert.match(content.text, /Listrik & Air Rp 450\.000 \(2x\)/);
  assert.match(content.text, /QRIS: Rp 3\.000\.000/);
  assert.match(content.text, /Total Sudah Dibayar: Rp 6\.750\.000/);
  assert.match(content.text, /Tunggakan s\/d Akhir Periode: Rp 765\.000 \(3 invoice/);
  assert.match(
    content.text,
    /TALANGAN OWNER BELUM DIGANTI:[\s\S]*Total Talangan Belum Diganti: Rp 175\.000 \(2 invoice\)/
  );
  assert.match(content.text, /- Owner <Ipan>: Rp 175\.000 \(2 invoice\)/);
  assert.match(content.text, /INV-ADV-1 · Supplier <A> · 2026-11-10 · Rp 100\.000/);
  assert.match(content.text, /QRIS: Masuk Rp 12\.000\.000 - Keluar Rp 3\.000\.000 = SALDO AKHIR Rp 9\.876\.000/);
  assert.match(content.text, /Tunai: Masuk Rp 5\.000\.000 - Keluar Rp 3\.155\.000 = SALDO AKHIR Rp 2\.345\.000/);
  assert.doesNotMatch(content.text, /Saldo Awal Rp/);
  assert.match(content.html, /Rp 8\.300\.000/);
  assert.match(content.html, /Keuntungan Kafe/);
  assert.match(content.html, /Pengeluaran Kafe per Metode Bayar/);
  assert.match(content.html, /Tunggakan Belum Dibayar/);
  assert.match(content.html, /Talangan Owner Belum Diganti/);
  assert.match(content.html, /Supplier &lt;A&gt;/);
  assert.match(content.html, /Rp 9\.876\.000/);
  assert.match(content.html, /Rp 2\.345\.000/);
  assert.match(content.html, /Listrik &amp; Air/);
  assert.ok(!content.html.includes('<Owner>'));
  assert.ok(!content.html.includes('<Script>'));
  assert.ok(content.html.includes('&lt;Owner&gt;'));
});
