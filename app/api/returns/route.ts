import { NextRequest, NextResponse } from 'next/server';
import { getRequestUser, isAdminEmail, resolveAccountKeys } from '@/lib/server/request-user';
import { getCheckoutConfig } from '@/lib/ops/checkout-config';
import { availableStockFor } from '@/lib/products/variants';
import { getSupabaseAdminClient } from '@/lib/supabase/admin-server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
    const admin = await isAdminEmail(user.email);
    const scope = request.nextUrl.searchParams.get('scope') || 'mine';
    let query = getSupabaseAdminClient()
      .from('return_requests')
      .select('*')
      .order('created_at', { ascending: false });

    if (scope === 'all') {
      if (!admin) return NextResponse.json({ error: 'Admin only' }, { status: 403 });
    } else if (scope === 'seller') {
      const keys = await resolveAccountKeys(user);
      query = query.in('seller_id', keys.length ? keys : [user.id]);
    } else {
      query = query.eq('user_id', user.id);
    }

    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ returns: data || [] });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not load returns' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
    const body = (await request.json()) as {
      orderId?: string;
      productId?: string;
      productName?: string;
      quantity?: number;
      answers?: Record<string, string>;
      images?: string[];
    };
    if (!body.orderId || !body.answers?.reason) {
      return NextResponse.json({ error: 'Order and return reason are required' }, { status: 400 });
    }
    if (body.answers.exchangeSize && body.productId) {
      const { data: product } = await getSupabaseAdminClient()
        .from('products')
        .select('id, stock, category_specific_data')
        .eq('id', body.productId)
        .maybeSingle();
      const mapped = {
        stock: Number(product?.stock || 0),
        categorySpecificData: (product?.category_specific_data || {}) as Record<string, unknown>,
      };
      if (!product || availableStockFor(mapped, body.answers.exchangeSize) < 1) {
        return NextResponse.json({ error: 'Exchange size/variant is out of stock' }, { status: 409 });
      }
    }

    const admin = getSupabaseAdminClient();
    const policy = await getCheckoutConfig();
    const { data: order } = await admin.from('orders').select('*').eq('id', body.orderId).maybeSingle();
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    if (order.status !== 'delivered') {
      return NextResponse.json({ error: 'Only delivered items can be returned' }, { status: 400 });
    }
    const { data: openReturns } = await admin
      .from('return_requests')
      .select('id')
      .eq('order_id', body.orderId)
      .in('status', ['requested', 'under_review', 'more_info', 'approved', 'pickup_scheduled', 'item_received', 'processing']);
    if (openReturns?.length) {
      return NextResponse.json({ error: 'A return is already in progress for this order' }, { status: 409 });
    }
    if (body.productId) {
      const { data: product } = await admin
        .from('products')
        .select('id, category, category_specific_data')
        .eq('id', body.productId)
        .maybeSingle();
      const flags = (product?.category_specific_data || {}) as Record<string, unknown>;
      if (flags.returnable === false || flags.nonReturnable === true) {
        return NextResponse.json({ error: 'This product cannot be returned' }, { status: 400 });
      }
      const category = String(product?.category || '');
      if (category && policy.returnExcludedCategories.includes(category)) {
        return NextResponse.json({ error: 'This product category cannot be returned' }, { status: 400 });
      }
    }

    const deliveredAt = order.delivered_at ? new Date(order.delivered_at) : null;
    if (deliveredAt) {
      const elapsed = Date.now() - deliveredAt.getTime();
      if (elapsed > policy.returnWindowDays * 24 * 60 * 60 * 1000) {
        return NextResponse.json({ error: `Return window is ${policy.returnWindowDays} days` }, { status: 400 });
      }
    }

    const payload = {
      order_id: body.orderId,
      order_number: order.order_number,
      product_id: body.productId || null,
      product_name: body.productName || null,
      user_id: user.id,
      seller_id: order.seller_id,
      status: 'requested',
      answers: { ...body.answers, quantity: Math.max(1, Number(body.quantity || 1)) },
      images: body.images || [],
      quantity: Math.max(1, Number(body.quantity || 1)),
    };
    let { data, error } = await admin.from('return_requests').insert(payload).select('id, status').single();
    if (error) {
      const { quantity: _quantity, ...withoutQuantity } = payload;
      ({ data, error } = await admin
        .from('return_requests')
        .insert(withoutQuantity)
        .select('id, status')
        .single());
    }
    if (error) throw error;

    await admin
      .from('orders')
      .update({ status: 'return_requested', updated_at: new Date().toISOString() })
      .eq('id', body.orderId)
      .eq('status', 'delivered');

    await admin.from('notifications').insert({
      user_id: order.seller_id,
      type: 'return_requested',
      title: 'Return requested',
      message: `Return requested for ${order.order_number}`,
      order_id: body.orderId,
      order_number: order.order_number,
    });

    return NextResponse.json({ returnRequest: data });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not create return' },
      { status: 500 }
    );
  }
}
