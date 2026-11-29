import { NextResponse } from 'next/server';
import { getCheckoutConfig } from '@/lib/ops/checkout-config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const config = await getCheckoutConfig();
  return NextResponse.json(config);
}
