import { PinPage } from './pin-page';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PinPage id={id} />;
}
