import type { Metadata } from 'next';
import { ControlTower } from './control-tower';

export const metadata: Metadata = { title: 'برج المراقبة · وصّلي' };

/** Step 2 prototype of the control tower, with sample data. Open without login: nothing here is real. */
export default function Page() {
  return <ControlTower />;
}
