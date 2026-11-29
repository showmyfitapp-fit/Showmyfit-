import { NextRequest, NextResponse } from 'next/server';
import { startOrderRefund } from '@/lib/server/refunds';
import { getRequestUser, isAdminEmail } from '@/lib/server/request-user';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getRequestUser(request);
    if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
    if (!(await isAdminEmail(user.email))) {
      return NextResponse.json({ error: 'Admin only' }, { status: 403 });
    }

    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { amount?: number; reason?: string };
    const result = await startOrderRefund({
      orderId: id,
      actorId: user.id,
      amount: body.amount,
      reason: body.reason || 'admin_refund',
    });
    return NextResponse.json({ id, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Refund failed' },
      { status: 500 }
    );
  }
}
