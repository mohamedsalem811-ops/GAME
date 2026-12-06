import { TrackPage } from './track-page';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TrackPage id={id} />;
}
