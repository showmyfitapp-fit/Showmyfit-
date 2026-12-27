import { getDeliveryPartner, type DeliveryJob } from '@/lib/delivery';
import { fetchOrderById } from '@/lib/orders/store';
import {
  ACTIVE_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  type OrderRecord,
  type OrderStatus,
} from '@/lib/orders/types';

export type NativeRole = 'user' | 'partner' | 'shop' | 'admin';
export type NativeTrackingRole = 'user' | 'partner';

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
  role?: NativeTrackingRole;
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

let lastNativeRole: NativeRole | null = null;

const STAGE_PROGRESS: Record<string, number> = {
  placed: 0.08,
  payment_confirmed: 0.12,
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

export function profileToNativeRole(role?: string | null): NativeRole {
  if (role === 'shop' || role === 'seller') return 'shop';
  if (role === 'admin') return 'admin';
  return 'user';
}

export function isEnabledDeliveryPartner(partner: { availabilityStatus?: string | null } | null | undefined) {
  return Boolean(partner) && partner?.availabilityStatus !== 'suspended';
}

export function setNativeRole(role: string) {
  lastNativeRole = role === 'partner' ? 'partner' : profileToNativeRole(role);
  if (!isNativeApp()) return;
  try {
    nativeBridge()?.setRole?.(role);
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

export function trackingProgress(status: string, remaining: number, originalEta: number | null | undefined) {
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
  if (status in STAGE_PROGRESS && status !== 'payment_confirmed') {
    return status as NativeStage;
  }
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

function orderLabel(order: Pick<OrderRecord, 'orderNumber' | 'id'>) {
  return order.orderNumber || order.id || '';
}

function customerCopy(order: OrderRecord, eta: number) {
  const status = ORDER_STATUS_LABELS[order.status] || order.status.replaceAll('_', ' ');
  const title = eta > 0 ? `Arriving in ${eta} mins` : CUSTOMER_TITLES[order.status] || status;
  return {
    title,
    subtitle: `${status} · Order #${orderLabel(order)}`,
  };
}

function partnerCopy(order: OrderRecord | null, job: DeliveryJob | null, eta: number) {
  const status = job?.status || order?.status || 'assigned';
  const picked = status === 'picked_up' || order?.status === 'picked_up' || order?.status === 'out_for_delivery';
  const number = orderLabel(order || job || { orderNumber: '', id: '' });
  const title = eta > 0 ? `Deliver in ${eta} mins` : picked ? 'On a delivery' : 'Pickup order';
  const subtitle = picked
    ? `Drop off · Order #${number}`
    : `Pickup at store · Order #${number}`;
  return { title, subtitle };
}

function partnerStage(job: DeliveryJob | null, order: OrderRecord | null): NativeStage {
  if (order?.status === 'out_for_delivery') return 'out_for_delivery';
  if (job?.status === 'picked_up' || order?.status === 'picked_up') return 'picked_up';
  if (job?.status === 'assigned' || order?.status === 'rider_assigned') return 'rider_assigned';
  return toStage(order?.status || 'rider_assigned');
}

export function syncNativeOrderTracking(
  order: OrderRecord | null | undefined,
  role: NativeTrackingRole
) {
  if (!isNativeApp()) return;
  if (role === 'user' && lastNativeRole === 'partner') return;
  if (!order || TERMINAL_STATUSES.has(order.status) || (role === 'user' && !isLiveCustomerOrder(order))) {
    clearNativeTracking();
    return;
  }

  const eta = remainingEtaMinutes(order);
  const copy = role === 'partner' ? partnerCopy(order, null, eta) : customerCopy(order, eta);
  const stage = role === 'partner' ? partnerStage(null, order) : toStage(order.status);
  updateNativeTracking({
    role,
    orderId: order.id,
    orderNumber: order.orderNumber,
    title: copy.title,
    subtitle: copy.subtitle,
    etaMinutes: eta,
    progress: trackingProgress(stage, eta, order.etaMinutes ?? null),
    stage,
  });
}

export function syncNativePartnerJob(job: DeliveryJob | null | undefined, order: OrderRecord | null | undefined) {
  if (!isNativeApp()) return;
  if (!job || job.status === 'delivered' || job.status === 'cancelled' || job.status === 'available') {
    clearNativeTracking();
    return;
  }
  if (order && TERMINAL_STATUSES.has(order.status)) {
    clearNativeTracking();
    return;
  }

  const eta = remainingEtaMinutes(order);
  const copy = partnerCopy(order || null, job, eta);
  const stage = partnerStage(job, order || null);
  updateNativeTracking({
    role: 'partner',
    orderId: job.orderId || order?.id,
    orderNumber: job.orderNumber || order?.orderNumber,
    title: copy.title,
    subtitle: copy.subtitle,
    etaMinutes: eta,
    progress: trackingProgress(stage, eta, order?.etaMinutes ?? null),
    stage,
  });
}

export function syncNativeCustomerTracking(orders: OrderRecord[]) {
  if (!isNativeApp()) return;
  if (lastNativeRole === 'partner') return;
  const live = pickLiveCustomerOrder(orders);
  if (!live) {
    clearNativeTracking();
    return;
  }
  syncNativeOrderTracking(live, 'user');
}

function isActiveAssignedJob(job: DeliveryJob, partnerIds: string[]) {
  if (job.status !== 'assigned' && job.status !== 'picked_up') return false;
  if (!job.deliveryPartnerId) return false;
  return partnerIds.includes(job.deliveryPartnerId);
}

export function pickActiveAssignedJob(jobs: DeliveryJob[], partnerIds: string[] = []) {
  const active = jobs.filter((job) => isActiveAssignedJob(job, partnerIds));
  if (!active.length) return null;
  return [...active].sort((a, b) => (b.updatedAt?.getTime() || 0) - (a.updatedAt?.getTime() || 0))[0];
}

export async function syncNativePartnerTracking(jobs: DeliveryJob[], partnerIds: string[] = []) {
  if (!isNativeApp()) return;
  const job = pickActiveAssignedJob(jobs, partnerIds);
  if (!job) {
    clearNativeTracking();
    return;
  }
  let order: OrderRecord | null = null;
  try {
    if (job.orderId) order = await fetchOrderById(job.orderId);
  } catch {
    order = null;
  }
  syncNativePartnerJob(job, order);
}

export async function resolveAndSetNativeRole(profileRole?: string | null) {
  if (!isNativeApp()) return profileToNativeRole(profileRole);
  try {
    const partner = await getDeliveryPartner();
    if (isEnabledDeliveryPartner(partner)) {
      setNativeRole('partner');
      return 'partner' as NativeRole;
    }
  } catch {
    // Fall through to profile role.
  }
  const role = profileToNativeRole(profileRole);
  setNativeRole(role);
  return role;
}
