import { apiRequest } from '@/lib/api/browser';
import { generateDeliveryOtp } from './helpers';
import { requestOrderAlert } from './alerts';
import {
  normalizeOrderStatus,
  SELLER_CANCELLABLE_STATUSES,
  type OrderRecord,
  type OrderStatus,
} from './types';

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function mapOrderRow(row: Record<string, any>): OrderRecord {
  return {
    id: String(row.id),
    orderNumber: String(row.order_number || row.id),
    orderGroupId: String(row.order_group_id || row.id),
    pickupCode: String(row.pickup_code || ''),
    pickupOtp: row.pickup_otp ? String(row.pickup_otp) : null,
    pickupVerified: Boolean(row.pickup_verified),
    deliveryOtp: row.delivery_otp ? String(row.delivery_otp) : null,
    deliveryPartnerId: row.delivery_partner_id ? String(row.delivery_partner_id) : null,
    deliveryPartnerName: row.delivery_partner_name ? String(row.delivery_partner_name) : null,
    userId: String(row.user_id || ''),
    customerName: String(row.customer_name || ''),
    customerEmail: String(row.customer_email || ''),
    customerPhone: String(row.customer_phone || ''),
    customerAddress: row.customer_address ? String(row.customer_address) : undefined,
    sellerId: String(row.seller_id || ''),
    sellerName: String(row.seller_name || ''),
    storeLocation: row.store_location || null,
    storeAddress: row.store_address ? String(row.store_address) : undefined,
    storePhone: row.store_phone ? String(row.store_phone) : undefined,
    items: Array.isArray(row.items) ? row.items : [],
    status: normalizeOrderStatus(row.status),
    paymentStatus: row.payment_status || 'paid',
    paymentMethod: String(row.payment_method || 'razorpay'),
    paymentId: row.payment_id ? String(row.payment_id) : undefined,
    razorpayOrderId: row.razorpay_order_id ? String(row.razorpay_order_id) : undefined,
    paymentAttemptId: row.payment_attempt_id ? String(row.payment_attempt_id) : undefined,
    refundId: row.refund_id ? String(row.refund_id) : undefined,
    refundAmount: row.refund_amount != null ? Number(row.refund_amount) : undefined,
    codCollected: Boolean(row.cod_collected),
    cancelReason: row.cancel_reason ? String(row.cancel_reason) : undefined,
    tax: Number(row.tax || 0),
    fees: Number(row.fees || 0),
    paymentFee: Number(row.payment_fee ?? row.tax ?? 0),
    couponCode: row.coupon_code ? String(row.coupon_code) : undefined,
    subtotal: Number(row.subtotal || 0),
    discount: Number(row.discount || 0),
    shipping: Number(row.shipping || 0),
    total: Number(row.total || 0),
    distanceKm: row.distance_km != null ? Number(row.distance_km) : null,
    etaMinutes: row.eta_minutes != null ? Number(row.eta_minutes) : null,
    customerLocation: row.customer_location || null,
    packByDeadline: toDate(row.pack_by_deadline),
    placedAt: toDate(row.placed_at || row.created_at),
    acceptedAt: toDate(row.accepted_at),
    packedAt: toDate(row.packed_at),
    outForDeliveryAt: toDate(row.out_for_delivery_at),
    deliveredAt: toDate(row.delivered_at),
    cancelledAt: toDate(row.cancelled_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

function toOrderInsert(order: Omit<OrderRecord, 'id'>) {
  return {
    order_number: order.orderNumber,
    order_group_id: order.orderGroupId,
    pickup_code: order.pickupCode,
    pickup_otp: order.pickupOtp || null,
    pickup_verified: Boolean(order.pickupVerified),
    delivery_otp: order.deliveryOtp || null,
    delivery_partner_id: order.deliveryPartnerId || null,
    delivery_partner_name: order.deliveryPartnerName || null,
    user_id: order.userId,
    customer_name: order.customerName,
    customer_email: order.customerEmail,
    customer_phone: order.customerPhone,
    customer_address: order.customerAddress || null,
    customer_location: order.customerLocation || null,
    seller_id: order.sellerId,
    seller_name: order.sellerName,
    store_address: order.storeAddress || null,
    store_phone: order.storePhone || null,
    store_location: order.storeLocation || null,
    items: order.items,
    status: order.status,
    payment_status: order.paymentStatus,
    payment_method: order.paymentMethod,
    payment_id: order.paymentId || null,
    razorpay_order_id: order.razorpayOrderId || null,
    payment_attempt_id: order.paymentAttemptId || null,
    subtotal: order.subtotal,
    discount: order.discount,
    shipping: order.shipping,
    tax: order.tax || 0,
    fees: order.fees || 0,
    coupon_code: order.couponCode || null,
    total: order.total,
    distance_km: order.distanceKm ?? null,
    eta_minutes: order.etaMinutes ?? null,
    pack_by_deadline: order.packByDeadline?.toISOString() || null,
    placed_at: order.placedAt?.toISOString() || new Date().toISOString(),
  };
}

const EXTRA_COLUMN: Record<string, string> = {
  deliveryOtp: 'delivery_otp',
  deliveryOtpVerified: 'delivery_otp_verified',
  pickupOtp: 'pickup_otp',
  pickupVerified: 'pickup_verified',
  pickupVerifiedAt: 'pickup_verified_at',
  deliveryPartnerId: 'delivery_partner_id',
  deliveryPartnerName: 'delivery_partner_name',
};

export async function createOrder(order: Omit<OrderRecord, 'id'>): Promise<string> {
  const { id } = await apiRequest<{ id: string }>('/api/orders', {
    method: 'POST',
    body: JSON.stringify({ order: toOrderInsert(order) }),
  });
  return id;
}

export async function fetchCustomerOrders(_userId?: string): Promise<OrderRecord[]> {
  const { orders } = await apiRequest<{ orders: Record<string, any>[] }>('/api/orders?scope=mine');
  return (orders || []).map(mapOrderRow);
}

export async function fetchSellerOrders(_sellerId?: string): Promise<OrderRecord[]> {
  const { orders } = await apiRequest<{ orders: Record<string, any>[] }>('/api/orders?scope=seller');
  return (orders || []).map(mapOrderRow);
}

export async function fetchAllOrders(): Promise<OrderRecord[]> {
  const { orders } = await apiRequest<{ orders: Record<string, any>[] }>('/api/orders?scope=all');
  return (orders || []).map(mapOrderRow);
}

export async function fetchOrderById(orderId: string): Promise<OrderRecord | null> {
  const { order } = await apiRequest<{ order: Record<string, any> | null }>(`/api/orders/${orderId}`);
  return order ? mapOrderRow(order) : null;
}

export async function updateOrderFields(
  orderId: string,
  fields: Record<string, unknown>
): Promise<void> {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    const column = EXTRA_COLUMN[key] || key;
    payload[column] = value instanceof Date ? value.toISOString() : value;
  }
  await apiRequest(`/api/orders/${orderId}`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: payload }),
  });
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  extra: Record<string, unknown> = {}
): Promise<void> {
  const now = new Date().toISOString();
  const timestamps: Record<string, unknown> = {};
  if (status === 'accepted') timestamps.accepted_at = now;
  if (status === 'packed' || status === 'ready_for_pickup') timestamps.packed_at = now;
  if (status === 'out_for_delivery') timestamps.out_for_delivery_at = now;
  if (status === 'delivered') timestamps.delivered_at = now;
  if (status === 'cancelled') timestamps.cancelled_at = now;

  await updateOrderFields(orderId, { status, ...timestamps, ...extra });
}

export async function markOutForDelivery(orderId: string): Promise<string> {
  const otp = generateDeliveryOtp();
  await updateOrderStatus(orderId, 'out_for_delivery', { deliveryOtp: otp });
  return otp;
}

export async function verifyDeliveryOtp(orderId: string, enteredOtp: string): Promise<boolean> {
  const order = await fetchOrderById(orderId);
  if (order?.status !== 'out_for_delivery') return false;
  if (!order.deliveryPartnerId) return false;
  if (!order.deliveryOtp || order.deliveryOtp !== enteredOtp.trim()) return false;
  await updateOrderStatus(orderId, 'delivered', { deliveryOtpVerified: true });
  if (/cod|cash/i.test(order.paymentMethod)) {
    try {
      await updateOrderFields(orderId, {
        payment_status: 'paid',
        cod_collected: true,
        cod_collected_at: new Date().toISOString(),
      });
    } catch (error) {
      console.warn('COD collection flag skipped:', error);
    }
  }
  return true;
}

export async function cancelOrder(orderId: string, options?: { force?: boolean }): Promise<void> {
  const order = await fetchOrderById(orderId);
  if (!order) throw new Error('Order not found');
  if (order.status === 'cancelled' || order.status === 'delivered') {
    throw new Error('This order can no longer be cancelled');
  }
  if (!options?.force) {
    if (!SELLER_CANCELLABLE_STATUSES.includes(order.status) || order.pickupVerified) {
      throw new Error('Cancel is only available before Ready for Pickup. Ask admin/support after packing.');
    }
  }

  await updateOrderStatus(orderId, 'cancelled');
  await apiRequest('/api/delivery/jobs', {
    method: 'PATCH',
    body: JSON.stringify({ orderId, fields: { status: 'cancelled' } }),
  });
  await requestOrderAlert('cancelled', orderId);
}

export async function fetchUnreadNotificationCount(_userId?: string): Promise<number> {
  const { count } = await apiRequest<{ count: number }>('/api/notifications?count=1&unread=1');
  return count || 0;
}

export async function markNotificationsRead(_userId?: string, orderId?: string) {
  await apiRequest('/api/notifications/read', {
    method: 'POST',
    body: JSON.stringify({ orderId }),
  });
}
