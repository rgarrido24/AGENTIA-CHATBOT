import { NextRequest, NextResponse } from 'next/server';
import { isDashboardAuthenticated } from '@/lib/dashboard-auth';
import { buildSocialOauthUrl } from '@/lib/social-connect';
import { getFbAppId } from '@/lib/facebook-lead-connect';

export const dynamic = 'force-dynamic';

/** Inicia el login de Facebook (solo admin; el revisor no puede reconectar). */
export async function GET(req: NextRequest) {
  if (!isDashboardAuthenticated(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  if (!getFbAppId()) {
    return NextResponse.json({ error: 'Falta FB_APP_ID' }, { status: 500 });
  }
  return NextResponse.redirect(buildSocialOauthUrl());
}
