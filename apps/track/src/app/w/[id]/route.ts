/**
 * The button on Wasly's WhatsApp messages: Meta allows one value at the very end of a button's
 * address, so the pin link's token and key arrive joined by a dot.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const m = /^([\w-]{8,64})\.([\w-]{8,64})$/.exec((await params).id);
  if (!m) return new Response('Not found', { status: 404 });
  // A relative address: behind the proxy, this server does not know its own public name.
  return new Response(null, { status: 302, headers: { Location: `/p/${m[1]}?k=${m[2]}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
