import type { AdminCoupon } from '@/lib/ops/checkout-config';
import { getSupabaseAdminClient } from '@/lib/supabase/admin-server';

export async function couponUsageError(coupon: AdminCoupon, userId?: string | null) {
  try {
    const admin = getSupabaseAdminClient();
    if (coupon.maxUses) {
      const { count } = await admin
        .from('coupon_redemptions')
        .select('id', { count: 'exact', head: true })
        .eq('code', coupon.code);
      if ((count || 0) >= coupon.maxUses) return 'This coupon has been exhausted.';
    }
    if (coupon.perCustomerLimit && userId) {
      const { count } = await admin
        .from('coupon_redemptions')
        .select('id', { count: 'exact', head: true })
        .eq('code', coupon.code)
        .eq('user_id', userId);
      if ((count || 0) >= coupon.perCustomerLimit) return 'You have already used this coupon.';
    }
  } catch {
    return null;
  }
  return null;
}

export async function recordCouponRedemption(params: {
  code?: string | null;
  userId?: string | null;
  orderId?: string | null;
  orderGroupId?: string | null;
}) {
  const code = (params.code || '').trim().toUpperCase();
  if (!code) return;
  try {
    const admin = getSupabaseAdminClient();
    if (params.orderGroupId) {
      const { data: existing } = await admin
        .from('coupon_redemptions')
        .select('id')
        .eq('code', code)
        .eq('order_group_id', params.orderGroupId)
        .maybeSingle();
      if (existing?.id) return;
    }
    await admin.from('coupon_redemptions').insert({
      code,
      user_id: params.userId || null,
      order_id: params.orderId || null,
      order_group_id: params.orderGroupId || null,
    });
  } catch (error) {
    console.warn('coupon redemption skipped:', error);
  }
}
