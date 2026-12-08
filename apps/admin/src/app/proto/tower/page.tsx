import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';
import { ControlTower } from './control-tower';

export const metadata: Metadata = { title: 'برج المراقبة · وصّلي' };

/** Step 2 prototype of the control tower, with sample data. Nothing here is real. */
export default function Page() {
  // Sample data only: hidden unless prototypes are switched on (SHOW_PROTOTYPES=1).
  if (process.env.SHOW_PROTOTYPES !== '1') notFound();
  return <ControlTower />;
}
