'use client';

import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { fetchDeliveryJobs, getDeliveryPartner } from '@/lib/delivery';
import {
  clearNativeTracking,
  isEnabledDeliveryPartner,
  isNativeApp,
  resolveAndSetNativeRole,
  syncNativeCustomerTracking,
  syncNativePartnerTracking,
} from '@/lib/native/live-tracking';
import { fetchCustomerOrders, type OrderRecord } from '@/lib/orders';
import { subscribeTable } from '@/lib/realtime/subscribe';

const TICK_MS = 45000;

export function useNativeLiveTracking() {
  const { currentUser, userData } = useAuth();
  const roleRef = useRef<string>('user');
  const ordersRef = useRef<OrderRecord[]>([]);

  useEffect(() => {
    if (!isNativeApp()) return;
    if (!currentUser?.uid) {
      clearNativeTracking();
      return;
    }

    let cancelled = false;

    const sync = async () => {
      try {
        const role = await resolveAndSetNativeRole(userData?.role);
        if (cancelled) return;
        roleRef.current = role;

        if (role === 'partner') {
          const partner = await getDeliveryPartner(currentUser.uid);
          if (cancelled) return;
          const ids = [currentUser.uid, partner?.id, partner?.authUserId].filter(Boolean) as string[];
          if (!isEnabledDeliveryPartner(partner)) {
            const orders = await fetchCustomerOrders(currentUser.uid);
            if (cancelled) return;
            ordersRef.current = orders;
            syncNativeCustomerTracking(orders);
            return;
          }
          const jobs = await fetchDeliveryJobs();
          if (cancelled) return;
          await syncNativePartnerTracking(jobs, ids);
          return;
        }

        if (role === 'shop' || role === 'admin') {
          clearNativeTracking();
          return;
        }

        const orders = await fetchCustomerOrders(currentUser.uid);
        if (cancelled) return;
        ordersRef.current = orders;
        syncNativeCustomerTracking(orders);
      } catch {
        // Live tracking is best-effort in the Android WebView.
      }
    };

    void sync();

    const unsubOrders = subscribeTable({
      channel: `native-live-orders-${currentUser.uid}`,
      table: 'orders',
      filter: `user_id=eq.${currentUser.uid}`,
      onChange: () => {
        void sync();
      },
    });
    const unsubJobs = subscribeTable({
      channel: `native-live-jobs-${currentUser.uid}`,
      table: 'delivery_jobs',
      onChange: () => {
        void sync();
      },
    });
    const tick = window.setInterval(() => {
      if (roleRef.current === 'user') {
        syncNativeCustomerTracking(ordersRef.current);
      }
      void sync();
    }, TICK_MS);

    return () => {
      cancelled = true;
      unsubOrders();
      unsubJobs();
      window.clearInterval(tick);
    };
  }, [currentUser?.uid, userData?.role]);
}
