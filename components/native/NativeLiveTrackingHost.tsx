'use client';

import { useNativeLiveTracking } from '@/hooks/useNativeLiveTracking';

const NativeLiveTrackingHost: React.FC = () => {
  useNativeLiveTracking();
  return null;
};

export default NativeLiveTrackingHost;
