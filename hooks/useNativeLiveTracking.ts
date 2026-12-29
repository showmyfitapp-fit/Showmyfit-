'use client';

import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  clearNativeTracking,
  isNativeApp,
  setNativeCustomerRole,
  syncCustomerOrdersTracking,
} from '@/lib/native/live-tracking';
import { fetchCustomerOrders, type OrderRecord } from '@/lib/orders';
import { subscribeTable } from '@/lib/realtime/subscribe';

const TICK_MS = 45000;

export function useNativeLiveTracking() {
  const { currentUser } = useAuth();
  const ordersRef = useRef<OrderRecord[]>([]);

  useEffect(() => {
    if (!isNativeApp()) return;
    if (!currentUser?.uid) {
      clearNativeTracking();
      return;
    }

    setNativeCustomerRole();
    let cancelled = false;

    const sync = async () => {
      try {
        const orders = await fetchCustomerOrders(currentUser.uid);
        if (cancelled) return;
        ordersRef.current = orders;
        syncCustomerOrdersTracking(orders);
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
    const tick = window.setInterval(() => {
      syncCustomerOrdersTracking(ordersRef.current);
      void sync();
    }, TICK_MS);

    return () => {
      cancelled = true;
      unsubOrders();
      window.clearInterval(tick);
    };
  }, [currentUser?.uid]);
}
