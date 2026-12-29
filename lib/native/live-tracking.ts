import {
  ACTIVE_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  type OrderRecord,
  type OrderStatus,
} from '@/lib/orders/types';

export type NativeStage =
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'packed'
  | 'ready_for_pickup'
  | 'rider_assigned'
  | 'picked_up'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface NativeTrackingPayload {
  role: 'user';
  orderId?: string;
  orderNumber?: string;
  title?: string;
  subtitle?: string;
  etaMinutes?: number;
  progress?: number;
  stage?: NativeStage;
}

type NativeBridge = {
  setRole?: (role: string) => void;
  updateTracking?: (payload: NativeTrackingPayload | string) => void;
  clearTracking?: () => void;
};

const TERMINAL_STATUSES = new Set<string>([
  'delivered',
  'cancelled',
  'rejected',
  'failed_delivery',
  'refunded',
  'payment_failed',
  'returned',
  'exchanged',
]);

const STAGE_PROGRESS: Record<string, number> = {
  placed: 0.08,
  payment_confirmed: 0.08,
  accepted: 0.2,
  preparing: 0.35,
  packed: 0.5,
  ready_for_pickup: 0.5,
  rider_assigned: 0.62,
  picked_up: 0.75,
  out_for_delivery: 0.88,
  delivered: 1,
};

const CUSTOMER_TITLES: Record<string, string> = {
  placed: 'Order placed',
  payment_confirmed: 'Payment confirmed',
  accepted: 'Order accepted',
  preparing: 'Preparing',
  packed: 'Ready for pickup',
  ready_for_pickup: 'Ready for pickup',
  rider_assigned: 'Rider assigned',
  picked_up: 'Picked up',
  out_for_delivery: 'Out for delivery',
};

function nativeBridge(): NativeBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    ShowMyFitNative?: NativeBridge;
    ShowMyFitApp?: NativeBridge;
  };
  return win.ShowMyFitApp || win.ShowMyFitNative || null;
}

export function isNativeApp(): boolean {
  return Boolean(nativeBridge());
}

export function setNativeCustomerRole() {
  if (!isNativeApp()) return;
  try {
    nativeBridge()?.setRole?.('user');
  } catch {
    // Native bridge is optional outside Android WebView.
  }
}

export function clearNativeTracking() {
  if (!isNativeApp()) return;
  try {
    nativeBridge()?.clearTracking?.();
  } catch {
    // Native bridge is optional outside Android WebView.
  }
}

function updateNativeTracking(payload: NativeTrackingPayload) {
  if (!isNativeApp()) return;
  try {
    nativeBridge()?.updateTracking?.(payload);
  } catch {
    // Native bridge is optional outside Android WebView.
  }
}

export function remainingEtaMinutes(order: Pick<OrderRecord, 'etaMinutes' | 'outForDeliveryAt'> | null | undefined) {
  const eta = Number(order?.etaMinutes);
  if (!Number.isFinite(eta) || eta <= 0) return 0;
  const start = order?.outForDeliveryAt;
  if (start instanceof Date && !Number.isNaN(start.getTime())) {
    const elapsed = (Date.now() - start.getTime()) / 60000;
    return Math.max(0, Math.round(eta - elapsed));
  }
  return Math.round(eta);
}

function trackingProgress(status: string, remaining: number, originalEta: number | null | undefined) {
  const base = STAGE_PROGRESS[status] ?? 0.08;
  if (status === 'delivered') return 1;
  if (status === 'out_for_delivery' && originalEta && originalEta > 0) {
    const moved = 1 - remaining / originalEta;
    return Math.min(0.99, Math.max(base, base + 0.12 * Math.min(1, Math.max(0, moved))));
  }
  return base;
}

function toStage(status: string): NativeStage {
  if (status === 'payment_confirmed') return 'placed';
  if (status === 'cancelled' || status === 'rejected' || status === 'failed_delivery') return 'cancelled';
  if (status in STAGE_PROGRESS) return status as NativeStage;
  return 'placed';
}

export function isLiveCustomerOrder(order: Pick<OrderRecord, 'status'>) {
  return ACTIVE_ORDER_STATUSES.includes(order.status as OrderStatus) && !TERMINAL_STATUSES.has(order.status);
}

export function pickLiveCustomerOrder(orders: OrderRecord[]): OrderRecord | null {
  const live = orders.filter(isLiveCustomerOrder);
  if (!live.length) return null;
  return [...live].sort((a, b) => {
    const etaA = remainingEtaMinutes(a) || Number.MAX_SAFE_INTEGER;
    const etaB = remainingEtaMinutes(b) || Number.MAX_SAFE_INTEGER;
    if (etaA !== etaB) return etaA - etaB;
    const updatedA = a.updatedAt?.getTime() || a.placedAt?.getTime() || 0;
    const updatedB = b.updatedAt?.getTime() || b.placedAt?.getTime() || 0;
    return updatedB - updatedA;
  })[0];
}

function customerCopy(order: OrderRecord, eta: number) {
  const status = ORDER_STATUS_LABELS[order.status] || order.status.replaceAll('_', ' ');
  const title = eta > 0 ? `Arriving in ${eta} mins` : CUSTOMER_TITLES[order.status] || status;
  return {
    title,
    subtitle: `${status} · Order #${order.orderNumber || order.id || ''}`,
  };
}

export function syncCustomerOrderTracking(order: OrderRecord | null | undefined) {
  if (!isNativeApp()) return;
  if (!order || TERMINAL_STATUSES.has(order.status) || !isLiveCustomerOrder(order)) {
    clearNativeTracking();
    return;
  }

  const eta = remainingEtaMinutes(order);
  const copy = customerCopy(order, eta);
  const stage = toStage(order.status);
  updateNativeTracking({
    role: 'user',
    orderId: order.id,
    orderNumber: order.orderNumber,
    title: copy.title,
    subtitle: copy.subtitle,
    etaMinutes: eta,
    progress: trackingProgress(stage, eta, order.etaMinutes ?? null),
    stage,
  });
}

export function syncCustomerOrdersTracking(orders: OrderRecord[]) {
  if (!isNativeApp()) return;
  const live = pickLiveCustomerOrder(orders);
  if (!live) {
    clearNativeTracking();
    return;
  }
  syncCustomerOrderTracking(live);
}
