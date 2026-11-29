import { logOrderEvent, logPaymentEvent, safeUpdateOrder } from '@/lib/server/order-side-effects';
import { getSupabaseAdminClient } from '@/lib/supabase/admin-server';

export async function startOrderRefund(params: {
  orderId: string;
  actorId?: string | null;
  amount?: number;
  reason?: string;
}) {
  const admin = getSupabaseAdminClient();
  const { data: order } = await admin.from('orders').select('*').eq('id', params.orderId).maybeSingle();
  if (!order) throw new Error('Order not found');
  if (order.payment_status === 'refunded' || order.refund_status === 'completed') {
    return { refundId: order.refund_id || 'already_refunded', status: 'completed' };
  }
  if (order.refund_status === 'processing' && order.refund_id) {
    return { refundId: order.refund_id, status: 'processing' };
  }

  const amount = Number(params.amount || order.total || 0);
  let refundId = `cod_${params.orderId}`;
  let status = 'processing';

  if (order.payment_method !== 'cod' && order.payment_id) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) throw new Error('Payment gateway not configured');
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch(`https://api.razorpay.com/v1/payments/${order.payment_id}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(amount * 100),
        notes: { order_id: params.orderId, reason: params.reason || 'return_refund' },
      }),
    });
    const refund = await response.json();
    if (!response.ok) {
      throw new Error(refund?.error?.description || 'Refund failed');
    }
    refundId = refund.id || refundId;
    status = String(refund.status || '') === 'processed' ? 'completed' : 'processing';
  } else {
    status = 'completed';
  }

  await safeUpdateOrder(params.orderId, {
    refund_id: refundId,
    refund_amount: amount,
    refund_reason: params.reason || 'return_refund',
    refund_status: status,
    ...(status === 'completed'
      ? {
          payment_status: 'refunded',
          refunded_at: new Date().toISOString(),
        }
      : {}),
  });
  await logOrderEvent({
    orderId: params.orderId,
    actorId: params.actorId,
    actorRole: 'admin',
    source: 'refund',
    reason: params.reason || 'refund',
  });
  await logPaymentEvent({
    eventType: status === 'completed' ? 'refund.completed' : 'refund.created',
    paymentId: order.payment_id,
    razorpayOrderId: order.razorpay_order_id,
    amount,
    payload: { refundId, status },
  });
  return { refundId, status };
}
