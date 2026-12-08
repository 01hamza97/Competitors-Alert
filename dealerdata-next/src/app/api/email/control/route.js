import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { getAutoEmailState, setAutoEmailState } from '@/lib/emailControl';

/**
 * GET /api/email/control
 * Returns whether global automated emails are enabled or paused.
 */
export async function GET(request) {
  try {
    const token =
      request.cookies.get('dealerdata_session')?.value ||
      request.cookies.get('session_token')?.value ||
      request.headers.get('authorization')?.replace('Bearer ', '');
    const user = await getSessionUser(token);

    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const state = await getAutoEmailState();
    return NextResponse.json({ success: true, ...state });
  } catch (err) {
    console.error('[API /api/email/control] GET error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/email/control
 * Admin-only toggle to pause or resume all automated email reports without affecting scraping.
 */
export async function POST(request) {
  try {
    const token =
      request.cookies.get('dealerdata_session')?.value ||
      request.cookies.get('session_token')?.value ||
      request.headers.get('authorization')?.replace('Bearer ', '');
    const user = await getSessionUser(token);

    if (!user || user.role !== 'admin') {
      return NextResponse.json(
        { success: false, error: 'Only administrators can change global email settings.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { enabled, reason } = body;
    const adminIdentifier = user.email || user.full_name || 'admin';

    const state = await setAutoEmailState(Boolean(enabled), {
      reason: reason || (enabled ? '' : 'Automated emails paused by admin'),
      updatedBy: adminIdentifier,
    });

    return NextResponse.json({
      success: true,
      message: state.enabled
        ? 'Automated email reports resumed.'
        : 'Automated email reports paused. Scraping will continue normally.',
      ...state,
    });
  } catch (err) {
    console.error('[API /api/email/control] POST error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
