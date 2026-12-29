import type {
  CartItem,
  InventoryItem,
  MemberTier,
  MembershipTierRule,
  MenuItem,
  MenuRecipeItem,
  OrderItemRecord,
} from '../types';

export const TAX_RATE = 0.1;

export function getMemberDiscountRate(
  tier: MemberTier | null,
  tierRules?: MembershipTierRule[]
): number {
  if (!tier) return 0;
  if (tierRules && tierRules.length > 0) {
    const matched = tierRules.find((r) => r.tier === tier);
    if (matched) return Math.max(0, Math.min(1, matched.discount_percent / 100));
  }
  switch (tier) {
    case 'Platinum':
      return 0.15;
    case 'Gold':
      return 0.1;
    case 'Silver':
      return 0.05;
  }
}

export interface TaxConfig {
  taxEnabled: boolean;
  taxPercent: number;
  tierRules?: MembershipTierRule[];
  pointEarningStepRupiah?: number;
  voucherDiscountAmount?: number;
  voucherCode?: string | null;
  voucherStackableWithMember?: boolean;
}

export interface CartSummary {
  itemCount: number;
  subtotal: number;
  discountRate: number;
  memberDiscountAmount: number;
  voucherDiscountAmount: number;
  voucherCode: string | null;
  discountAmount: number;
  taxableAmount: number;
  taxEnabled: boolean;
  taxPercent: number;
  taxAmount: number;
  totalAmount: number;
  pointsEarned: number;
}

export function calculateCartSummary(
  items: CartItem[],
  memberTier: MemberTier | null,
  taxConfig: TaxConfig = { taxEnabled: true, taxPercent: TAX_RATE * 100 }
): CartSummary {
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.menu.selling_price * item.quantity, 0);
  const discountRate = getMemberDiscountRate(memberTier, taxConfig.tierRules);
  const rawMemberDiscount = Math.round(subtotal * discountRate);
  const rawVoucherDiscount = Math.max(0, Math.round(taxConfig.voucherDiscountAmount ?? 0));
  const hasVoucher = rawVoucherDiscount > 0;
  const allowStacking = taxConfig.voucherStackableWithMember !== false;

  const memberDiscountAmount = hasVoucher && !allowStacking ? 0 : rawMemberDiscount;
  const voucherDiscountAmount = Math.min(Math.max(0, subtotal - memberDiscountAmount), rawVoucherDiscount);
  const discountAmount = Math.min(subtotal, memberDiscountAmount + voucherDiscountAmount);
  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const effectiveTaxPercent = taxConfig.taxEnabled ? Math.max(0, taxConfig.taxPercent) : 0;
  const taxAmount = Math.round(taxableAmount * (effectiveTaxPercent / 100));
  const totalAmount = taxableAmount + taxAmount;

  const stepRupiah = Math.max(1000, taxConfig.pointEarningStepRupiah ?? 10000);
  const tierMultiplier =
    memberTier && taxConfig.tierRules
      ? Math.max(0.5, taxConfig.tierRules.find((r) => r.tier === memberTier)?.points_multiplier ?? 1)
      : 1;
  const pointsEarned = memberTier ? Math.floor((totalAmount / stepRupiah) * tierMultiplier) : 0;

  return {
    itemCount,
    subtotal,
    discountRate: memberDiscountAmount > 0 ? discountRate : 0,
    memberDiscountAmount,
    voucherDiscountAmount,
    voucherCode: hasVoucher ? (taxConfig.voucherCode ?? null) : null,
    discountAmount,
    taxableAmount,
    taxEnabled: taxConfig.taxEnabled,
    taxPercent: effectiveTaxPercent,
    taxAmount,
    totalAmount,
    pointsEarned,
  };
}

export interface MenuHppResult {
  totalHpp: number;
  grossProfit: number;
  foodCostPercent: number;
  marginPercent: number;
}

export function calculateMenuHpp(
  sellingPrice: number,
  recipes: MenuRecipeItem[],
  inventoryItems: InventoryItem[]
): MenuHppResult {
  const inventoryById = new Map(inventoryItems.map((item) => [item.id, item]));
  const totalHpp = recipes.reduce((sum, recipe) => {
    const inv = inventoryById.get(recipe.inventory_item_id);
    if (!inv) return sum;
    return sum + inv.last_purchase_price * recipe.quantity_needed;
  }, 0);

  const roundedHpp = Math.round(totalHpp);
  const grossProfit = sellingPrice - roundedHpp;
  const foodCostPercent = sellingPrice > 0 ? (roundedHpp / sellingPrice) * 100 : 0;
  const marginPercent = sellingPrice > 0 ? (grossProfit / sellingPrice) * 100 : 0;

  return {
    totalHpp: roundedHpp,
    grossProfit,
    foodCostPercent,
    marginPercent,
  };
}

export type MenuHppLookupItem = Pick<MenuItem, 'name' | 'selling_price' | 'recipes'>;

/**
 * Normalisasi nama menu untuk pencocokan item pesanan lama/migrasi:
 * huruf kecil, hanya angka & huruf (spasi, tanda baca, dan apostrof diabaikan).
 * Contoh: "Nasi 80's" -> "nasi80s" = "Nasi 80s"; "Long bLack" -> "longblack" = "Longblack".
 */
export function normalizeMenuNameKey(name?: string | null): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Alias nama menu historis (hasil migrasi) ke nama menu saat ini.
 * Kunci & nilai sudah dalam bentuk `normalizeMenuNameKey`.
 * Nama menu yang cocok persis selalu diprioritaskan sebelum alias.
 */
const MENU_NAME_ALIAS_KEYS: Readonly<Record<string, string>> = {
  '80ssunrice': '80ssunrise',
  espressoshoot: 'espresso',
  kacangmetepanggang: 'kacangmete',
  leachytea: 'lycheetea',
  lechycano: 'lycheecano',
  matchalatte: 'matchalatte80s',
  matchastrawberry: 'matchastrawberry80s',
  mineral: 'airmineral',
  mountblanc: 'montblanc',
};

/** Indeks nama menu -> menu, dibangun sekali per perhitungan laporan. */
export function buildMenuHppLookup(
  menus: MenuHppLookupItem[]
): Map<string, MenuHppLookupItem> {
  const lookup = new Map<string, MenuHppLookupItem>();
  for (const menu of menus) {
    const key = normalizeMenuNameKey(menu.name);
    if (key && !lookup.has(key)) {
      lookup.set(key, menu);
    }
  }
  return lookup;
}

/** Cari menu untuk item pesanan yang `menu_id`-nya kosong/NULL berdasarkan `menu_name`. */
export function findMenuForOrderItemName(
  lookup: ReadonlyMap<string, MenuHppLookupItem>,
  menuName?: string | null
): MenuHppLookupItem | undefined {
  const key = normalizeMenuNameKey(menuName);
  if (!key) return undefined;
  const exact = lookup.get(key);
  if (exact) return exact;
  const aliasKey = MENU_NAME_ALIAS_KEYS[key];
  return aliasKey ? lookup.get(aliasKey) : undefined;
}

const CORRUPT_SNAPSHOT_MULTIPLIER = 25;
const CORRUPT_SNAPSHOT_MIN_OVERAGE = 500_000;

/**
 * Satu-satunya sumber kebenaran HPP per item pesanan untuk semua laporan
 * (Dashboard, Keuangan, Laporan Bulanan):
 * 1. Pakai snapshot `item.unit_hpp` saat checkout BILA nilainya valid (> 0) dan
 *    wajar terhadap resep menu saat ini. Nilai 0 / kosong / negatif, atau snapshot
 *    yang jauh di atas resep (mis. data migrasi rusak ±Rp 2,96 juta/cup), dianggap
 *    tidak valid dan dihitung ulang dari resep.
 * 2. Fallback hitung dari resep menu × harga beli terakhir bahan (`calculateMenuHpp`).
 *    Bila `menu_id` kosong/NULL, menu dicari dari `menu_name` (lihat alias di atas).
 * 3. Bila menu sudah tidak ada dan snapshot valid, snapshot tetap dipakai;
 *    bila snapshot juga tidak valid, HPP dianggap 0.
 */
export function resolveOrderItemUnitHpp(
  item: Pick<OrderItemRecord, 'unit_hpp' | 'menu_id' | 'menu_name'>,
  menu: Pick<MenuItem, 'selling_price' | 'recipes'> | undefined,
  inventoryItems: InventoryItem[],
  fallbackMenuLookup?: ReadonlyMap<string, MenuHppLookupItem>
): number {
  const matchedMenu =
    menu ?? (fallbackMenuLookup ? findMenuForOrderItemName(fallbackMenuLookup, item.menu_name) : undefined);

  const fallbackHpp = matchedMenu
    ? calculateMenuHpp(matchedMenu.selling_price, matchedMenu.recipes, inventoryItems).totalHpp
    : 0;

  if (
    typeof item.unit_hpp === 'number' &&
    Number.isFinite(item.unit_hpp) &&
    item.unit_hpp > 0
  ) {
    const snapshotLooksCorrupt =
      fallbackHpp > 0 &&
      item.unit_hpp >
        Math.max(fallbackHpp * CORRUPT_SNAPSHOT_MULTIPLIER, fallbackHpp + CORRUPT_SNAPSHOT_MIN_OVERAGE);
    if (!snapshotLooksCorrupt) return item.unit_hpp;
  }

  return fallbackHpp;
}

export function calculateOpnameVariance(systemStock: number, actualStock: number): number {
  return Number((actualStock - systemStock).toFixed(2));
}
