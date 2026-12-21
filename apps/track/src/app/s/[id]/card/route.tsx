import { cardImage } from '@/lib/share-card';

export const dynamic = 'force-dynamic';

/** `?size=post` is square, `?size=story` tall; without it, the link preview's shape. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return cardImage(req, (await params).id, 's');
}
