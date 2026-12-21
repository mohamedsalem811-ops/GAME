import { NextResponse } from 'next/server';
import { apiFetch } from '@/lib/api';

const DOC_TOKEN = /^[A-Za-z0-9_-]{20,40}$/;

/** The statement as Excel, passed on from the API (which this site's visitors never reach directly). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!DOC_TOKEN.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const res = await apiFetch(`public/money/doc/${id}/xlsx`).catch(() => null);
  if (!res?.ok) return NextResponse.json({ error: 'not_found' }, { status: res?.status ?? 502 });
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      'content-type': res.headers.get('content-type') ?? 'application/octet-stream',
      'content-disposition': res.headers.get('content-disposition') ?? 'attachment; filename="wasly-statement.xlsx"',
      'cache-control': 'no-store',
    },
  });
}
