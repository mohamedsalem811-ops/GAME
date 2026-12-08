import { NextRequest, NextResponse } from 'next/server';
import { TOKEN_RE } from '@/lib/api';
import { forwardVoice } from '@/lib/forward-voice';

/** A voice message to the driver, from the tracking page. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return forwardVoice(req, `public/track/${token}/chat/voice`);
}
