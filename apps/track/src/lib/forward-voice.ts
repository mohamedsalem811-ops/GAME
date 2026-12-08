import { NextRequest, NextResponse } from 'next/server';
import { MAX_VOICE_BYTES } from '@wasly/shared';
import { API_URL } from './api';

/** Passes a voice-note upload through to the API as it came, multipart and all. */
export async function forwardVoice(req: NextRequest, path: string) {
  const type = req.headers.get('content-type') ?? '';
  if (!type.startsWith('multipart/form-data')) return NextResponse.json({ error: 'invalid_voice' }, { status: 422 });
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX_VOICE_BYTES + 64 * 1024) return NextResponse.json({ error: 'invalid_voice' }, { status: 422 });
  const res = await fetch(`${API_URL}/api/${path}`, { method: 'POST', headers: { 'content-type': type }, body }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
}
