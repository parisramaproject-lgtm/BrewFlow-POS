import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMenuHppLookup,
  calculateCartSummary,
  calculateMenuHpp,
  calculateOpnameVariance,
  findMenuForOrderItemName,
  normalizeMenuNameKey,
  resolveOrderItemUnitHpp,
} from './posCalculations';
import type { CartItem, InventoryItem, MenuItem } from '../types';

const sampleMenu: MenuItem = {
  id: 'menu-1',
  category_id: 'cat-coffee',
  name: 'Es Kopi Susu Gula Aren',
  description: 'Espresso blend dengan susu segar dan gula aren organik',
  selling_price: 28000,
  is_available: true,
  visual_tone: 'latte',
  recipes: [
    { id: 'r1', menu_id: 'menu-1', inventory_item_id: 'inv-coffee', quantity_needed: 18 },
    { id: 'r2', menu_id: 'menu-1', inventory_item_id: 'inv-milk', quantity_needed: 120 },
    { id: 'r3', menu_id: 'menu-1', inventory_item_id: 'inv-cup', quantity_needed: 1 },
  ],
};

const sampleInventory: InventoryItem[] = [
  {
    id: 'inv-coffee',
    name: 'Biji Kopi House Blend',
    sku: 'RM-001',
    category_type: 'raw_material',
    unit: 'gr',
    current_stock: 2500,
    min_stock_threshold: 500,
    last_purchase_price: 250,
    updated_at: '2026-11-25T08:00:00Z',
  },
  {
    id: 'inv-milk',
    name: 'Susu Fresh Milk',
    sku: 'RM-002',
    category_type: 'raw_material',
    unit: 'ml',
    current_stock: 8000,
    min_stock_threshold: 2000,
    last_purchase_price: 22,
    updated_at: '2026-11-25T08:00:00Z',
  },
  {
    id: 'inv-cup',
    name: 'Cup Plastik 16oz + Lid',
    sku: 'PK-001',
    category_type: 'packaging',
    unit: 'pcs',
    current_stock: 200,
    min_stock_threshold: 50,
    last_purchase_price: 950,
    updated_at: '2026-11-25T08:00:00Z',
  },
];

test('calculateCartSummary computes subtotal, tax, and total without member', () => {
  const cart: CartItem[] = [{ menu: sampleMenu, quantity: 2 }];
  const summary = calculateCartSummary(cart, null);

  assert.equal(summary.itemCount, 2);
  assert.equal(summary.subtotal, 56000);
  assert.equal(summary.discountAmount, 0);
  assert.equal(summary.taxAmount, 5600);
  assert.equal(summary.totalAmount, 61600);
  assert.equal(summary.pointsEarned, 0);
});

test('calculateCartSummary applies Gold member 10% discount and awards points', () => {
  const cart: CartItem[] = [{ menu: sampleMenu, quantity: 2 }];
  const summary = calculateCartSummary(cart, 'Gold');

  assert.equal(summary.discountRate, 0.1);
  assert.equal(summary.discountAmount, 5600);
  assert.equal(summary.taxableAmount, 50400);
  assert.equal(summary.taxAmount, 5040);
  assert.equal(summary.totalAmount, 55440);
  assert.equal(summary.pointsEarned, 5);
});

test('calculateMenuHpp computes COGS, gross profit, and food cost percentage accurately', () => {
  const result = calculateMenuHpp(sampleMenu.selling_price, sampleMenu.recipes, sampleInventory);
  // 18 * 250 = 4500, 120 * 22 = 2640, 1 * 950 = 950 => 8090
  assert.equal(result.totalHpp, 8090);
  assert.equal(result.grossProfit, 19910);
  assert.equal(Number(result.foodCostPercent.toFixed(1)), 28.9);
});

test('calculateOpnameVariance calculates negative and positive discrepancies', () => {
  assert.equal(calculateOpnameVariance(100, 94.5), -5.5);
  assert.equal(calculateOpnameVariance(50, 52), 2);
  assert.equal(calculateOpnameVariance(25, 25), 0);
});

test('calculateCartSummary sets tax to 0 when taxEnabled is false and supports custom rate', () => {
  const cart: CartItem[] = [{ menu: sampleMenu, quantity: 2 }]; // subtotal 56000
  const noTax = calculateCartSummary(cart, null, { taxEnabled: false, taxPercent: 10 });
  assert.equal(noTax.taxEnabled, false);
  assert.equal(noTax.taxAmount, 0);
  assert.equal(noTax.totalAmount, 56000);

  const customTax = calculateCartSummary(cart, null, { taxEnabled: true, taxPercent: 11 });
  assert.equal(customTax.taxPercent, 11);
  assert.equal(customTax.taxAmount, 6160);
  assert.equal(customTax.totalAmount, 62160);
});

test('calculateCartSummary handles stackable and non-stackable voucher discounts with member tier', () => {
  const cart: CartItem[] = [{ menu: sampleMenu, quantity: 2 }]; // subtotal 56000

  // Stackable with Gold (10% = 5600) + Voucher 10000 => total discount 15600
  const stackable = calculateCartSummary(cart, 'Gold', {
    taxEnabled: true,
    taxPercent: 10,
    voucherDiscountAmount: 10000,
    voucherCode: 'RUSHPAGI20',
    voucherStackableWithMember: true,
  });
  assert.equal(stackable.memberDiscountAmount, 5600);
  assert.equal(stackable.voucherDiscountAmount, 10000);
  assert.equal(stackable.voucherCode, 'RUSHPAGI20');
  assert.equal(stackable.discountAmount, 15600);
  assert.equal(stackable.taxableAmount, 40400);
  assert.equal(stackable.taxAmount, 4040);
  assert.equal(stackable.totalAmount, 44440);

  // Non-stackable voucher replaces member discount
  const nonStackable = calculateCartSummary(cart, 'Gold', {
    taxEnabled: true,
    taxPercent: 10,
    voucherDiscountAmount: 12000,
    voucherCode: 'B1G1SORE',
    voucherStackableWithMember: false,
  });
  assert.equal(nonStackable.memberDiscountAmount, 0);
  assert.equal(nonStackable.voucherDiscountAmount, 12000);
  assert.equal(nonStackable.discountRate, 0);
  assert.equal(nonStackable.discountAmount, 12000);
  assert.equal(nonStackable.taxableAmount, 44000);
  assert.equal(nonStackable.totalAmount, 48400);
});

test('resolveOrderItemUnitHpp falls back to menu_name (and historical aliases) when menu_id is missing', () => {
  const matchaMenu: MenuItem = {
    id: 'menu-matcha',
    category_id: 'cat-coffee',
    name: "Matcha Latte 80's",
    description: 'Matcha',
    selling_price: 32000,
    is_available: true,
    visual_tone: 'latte',
    recipes: [
      { id: 'rm1', menu_id: 'menu-matcha', inventory_item_id: 'inv-milk', quantity_needed: 150 },
    ],
  };
  const menus = [sampleMenu, matchaMenu];
  const lookup = buildMenuHppLookup(menus);

  // Normalisasi mengabaikan spasi, tanda baca, dan apostrof.
  assert.equal(normalizeMenuNameKey("Nasi 80's"), normalizeMenuNameKey('Nasi 80s'));
  assert.equal(normalizeMenuNameKey('Long bLack'), 'longblack');

  // Alias historis "Matcha Latte" -> "Matcha Latte 80's".
  assert.equal(findMenuForOrderItemName(lookup, 'Matcha Latte')?.name, "Matcha Latte 80's");

  // Snapshot 0 + menu_id NULL pada order lama tetap dihitung dari resep lewat nama.
  const legacyZero = resolveOrderItemUnitHpp(
    { menu_id: null as unknown as string, menu_name: 'Es Kopi Susu Gula Aren', unit_hpp: 0 },
    undefined,
    sampleInventory,
    lookup
  );
  assert.equal(legacyZero, 8090);

  const legacyAlias = resolveOrderItemUnitHpp(
    { menu_id: null as unknown as string, menu_name: 'Matcha Latte', unit_hpp: 0 },
    undefined,
    sampleInventory,
    lookup
  );
  assert.equal(legacyAlias, 3300); // 150 gr x Rp 22

  // Snapshot rusak (jauh di atas resep) dihitung ulang dari resep.
  const corruptSnapshot = resolveOrderItemUnitHpp(
    { menu_id: 'menu-1', menu_name: 'Es Kopi Susu Gula Aren', unit_hpp: 2_964_275 },
    { selling_price: sampleMenu.selling_price, recipes: sampleMenu.recipes },
    sampleInventory,
    lookup
  );
  assert.equal(corruptSnapshot, 8090);

  // Snapshot valid tetap dipertahankan (termasuk menu yang tidak ditemukan).
  const validSnapshot = resolveOrderItemUnitHpp(
    { menu_id: 'menu-1', menu_name: 'Es Kopi Susu Gula Aren', unit_hpp: 7500 },
    { selling_price: sampleMenu.selling_price, recipes: sampleMenu.recipes },
    sampleInventory,
    lookup
  );
  assert.equal(validSnapshot, 7500);

  const unmatchedValid = resolveOrderItemUnitHpp(
    { menu_id: null as unknown as string, menu_name: "80's Widow", unit_hpp: 11880 },
    undefined,
    sampleInventory,
    lookup
  );
  assert.equal(unmatchedValid, 11880);

  const unmatchedZero = resolveOrderItemUnitHpp(
    { menu_id: null as unknown as string, menu_name: 'Cheese Roll', unit_hpp: 0 },
    undefined,
    sampleInventory,
    lookup
  );
  assert.equal(unmatchedZero, 0);
});


