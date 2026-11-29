import { NextRequest, NextResponse } from 'next/server';
import { isAgentiaPanelAuthenticated, isDashboardAuthenticated } from '@/lib/dashboard-auth';
import { getSocialStatus } from '@/lib/social-connect';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAgentiaPanelAuthenticated(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  const s = await getSocialStatus();
  return NextResponse.json({ ...s, canConnect: isDashboardAuthenticated(req) });
}
