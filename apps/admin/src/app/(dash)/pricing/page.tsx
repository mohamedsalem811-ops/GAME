import { PriceStudio } from '@/components/pricing/price-studio';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import '../studio.css';

export default async function PricingPage() {
  const { lang } = await getT();
  const me = (await currentUser())!;
  return <PriceStudio lang={lang} role={me.role} />;
}
