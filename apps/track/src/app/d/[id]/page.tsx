import { CardPage, cardMetadata } from '@/lib/share-card';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };

export const generateMetadata = async ({ params }: Props) => cardMetadata((await params).id, 'd');

export default async function Page({ params }: Props) {
  return <CardPage id={(await params).id} letter="d" />;
}
