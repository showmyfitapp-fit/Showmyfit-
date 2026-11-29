import {
  COUPONS,
  DELIVERY_FEE,
  PAYMENT_FEE_RATE,
  applyCouponDefinition,
  type CouponConfig,
  type CouponResult,
} from '@/lib/ops/rules';

export type AdminCoupon = CouponConfig & {
  code: string;
  maxUses?: number;
  perCustomerLimit?: number;
  productIds?: string[];
  categories?: string[];
  sellerIds?: string[];
  fundedBy?: 'platform' | 'seller';
};

export type CheckoutConfig = {
  deliveryFee: number;
  paymentFeeRate: number;
  freeShippingEnabled: boolean;
  freeShippingThreshold: number;
  returnWindowDays: number;
  returnExcludedCategories: string[];
  refundSlaHours: number;
  restockOnlyIfPassed: boolean;
  pickupOwner: string;
  inspectionOwner: string;
  restockOwner: string;
  coupons: AdminCoupon[];
};

export type QuoteLine = {
  productId?: string;
  category?: string;
  sellerId?: string;
  price: number;
  originalPrice?: number;
  quantity: number;
};

const DEFAULT_COUPONS: AdminCoupon[] = Object.entries(COUPONS).map(([code, coupon]) => ({
  ...coupon,
  code,
  fundedBy: 'platform',
}));

export const DEFAULT_CHECKOUT_CONFIG: CheckoutConfig = {
  deliveryFee: DELIVERY_FEE,
  paymentFeeRate: PAYMENT_FEE_RATE,
  freeShippingEnabled: false,
  freeShippingThreshold: 0,
  returnWindowDays: 7,
  returnExcludedCategories: [],
  refundSlaHours: 72,
  restockOnlyIfPassed: true,
  pickupOwner: 'delivery',
  inspectionOwner: 'admin',
  restockOwner: 'seller',
  coupons: DEFAULT_COUPONS,
};

function num(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function configFromSettings(data?: Record<string, unknown> | null): CheckoutConfig {
  const row = data || {};
  const paymentPercent = row.paymentFeeRate != null ? num(row.paymentFeeRate, 2.5) : PAYMENT_FEE_RATE * 100;
  const savedCoupons = Array.isArray(row.coupons) ? (row.coupons as AdminCoupon[]) : [];
  const coupons = (savedCoupons.length ? savedCoupons : DEFAULT_COUPONS)
    .map((coupon) => ({
      ...coupon,
      code: String(coupon.code || '').trim().toUpperCase(),
    }))
    .filter((coupon) => coupon.code);

  return {
    deliveryFee: num(row.shippingCost, DELIVERY_FEE),
    paymentFeeRate: paymentPercent > 1 ? paymentPercent / 100 : paymentPercent,
    freeShippingEnabled: Boolean(row.freeShippingEnabled),
    freeShippingThreshold: num(row.freeShippingThreshold, 0),
    returnWindowDays: num(row.returnWindowDays, 7),
    returnExcludedCategories: list(row.returnExcludedCategories),
    refundSlaHours: num(row.refundSlaHours, 72),
    restockOnlyIfPassed: row.restockOnlyIfPassed !== false,
    pickupOwner: String(row.pickupOwner || 'delivery'),
    inspectionOwner: String(row.inspectionOwner || 'admin'),
    restockOwner: String(row.restockOwner || 'seller'),
    coupons,
  };
}

let cache: { at: number; value: CheckoutConfig } | null = null;

export async function getCheckoutConfig(): Promise<CheckoutConfig> {
  if (cache && Date.now() - cache.at < 15000) return cache.value;
  try {
    const { getSupabaseAdminClient } = await import('@/lib/supabase/admin-server');
    const { data } = await getSupabaseAdminClient()
      .from('settings')
      .select('data')
      .eq('id', 'adminSettings')
      .maybeSingle();
    const value = configFromSettings((data?.data || {}) as Record<string, unknown>);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return DEFAULT_CHECKOUT_CONFIG;
  }
}

export function findCoupon(config: CheckoutConfig, code?: string | null) {
  const normalized = (code || '').trim().toUpperCase();
  if (!normalized) return null;
  return config.coupons.find((coupon) => coupon.code === normalized) || null;
}

export function eligibleMerchandise(lines: QuoteLine[], coupon: AdminCoupon) {
  const restricted = Boolean(
    coupon.productIds?.length || coupon.categories?.length || coupon.sellerIds?.length
  );
  const eligible = lines.filter((line) => {
    if (!restricted) return true;
    if (coupon.productIds?.length && coupon.productIds.includes(String(line.productId || ''))) return true;
    if (coupon.categories?.length && coupon.categories.includes(String(line.category || ''))) return true;
    if (coupon.sellerIds?.length && coupon.sellerIds.includes(String(line.sellerId || ''))) return true;
    return false;
  });
  const amount = eligible.reduce((sum, line) => sum + Number(line.price || 0) * Number(line.quantity || 0), 0);
  return { restricted, amount, eligible };
}

export function applyConfiguredCoupon(
  config: CheckoutConfig,
  lines: QuoteLine[],
  code?: string | null
): CouponResult & { fundedBy?: string } {
  const merchandise = lines.reduce((sum, line) => sum + Number(line.price || 0) * Number(line.quantity || 0), 0);
  const coupon = findCoupon(config, code);
  if (!code || !String(code).trim()) return { amount: merchandise, discount: 0, code: '' };
  if (!coupon) return { amount: merchandise, discount: 0, code: '', error: 'This coupon code is invalid.' };
  const { restricted, amount } = eligibleMerchandise(lines, coupon);
  if (restricted && amount <= 0) {
    return { amount: merchandise, discount: 0, code: '', error: 'This coupon is not eligible for the items in your cart.' };
  }
  const result = applyCouponDefinition(amount || merchandise, coupon);
  if (result.error) return { ...result, amount: merchandise };
  return {
    amount: Math.max(0, merchandise - result.discount),
    discount: result.discount,
    code: result.code,
    fundedBy: coupon.fundedBy || 'platform',
  };
}
