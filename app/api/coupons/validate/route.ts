import { NextRequest, NextResponse } from 'next/server';
import { applyConfiguredCoupon, getCheckoutConfig } from '@/lib/ops/checkout-config';
import { couponUsageError } from '@/lib/server/coupon-usage';
import { getRequestUser } from '@/lib/server/request-user';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      code?: string;
      amount?: number;
      items?: Array<{
        productId?: string;
        category?: string;
        sellerId?: string;
        price?: number;
        quantity?: number;
      }>;
    };
    const config = await getCheckoutConfig();
    const lines =
      Array.isArray(body.items) && body.items.length
        ? body.items.map((item) => ({
            productId: item.productId,
            category: item.category,
            sellerId: item.sellerId,
            price: Number(item.price || 0),
            quantity: Number(item.quantity || 1),
          }))
        : [{ price: Number(body.amount || 0), quantity: 1 }];
    const coupon = config.coupons.find((row) => row.code === String(body.code || '').trim().toUpperCase());
    if (coupon) {
      const user = await getRequestUser(request);
      const usage = await couponUsageError(coupon, user?.id);
      if (usage) {
        return NextResponse.json({ ok: false, discount: 0, code: '', error: usage }, { status: 400 });
      }
    }
    const result = applyConfiguredCoupon(config, lines, body.code);
    if (result.error || !result.code) {
      return NextResponse.json(
        { ok: false, discount: 0, code: '', error: result.error || 'This coupon code is invalid.' },
        { status: 400 }
      );
    }
    return NextResponse.json({
      ok: true,
      code: result.code,
      discount: result.discount,
      amount: result.amount,
      fundedBy: result.fundedBy || 'platform',
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Could not validate coupon' },
      { status: 400 }
    );
  }
}
