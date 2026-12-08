import { redirect } from 'next/navigation';
import { SetupList } from '@/components/setup-list';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { setupStatus } from '@/lib/setup';
import { makeL } from '@/lib/text';
import '../studio.css';

export default async function SetupPage() {
  const me = (await currentUser())!;
  if (me.role !== 'super_admin') redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const items = await setupStatus();
  return (
    <div className="studio">
      <header>
        <h1>{L('قائمة التجهيز', 'Setup list')}</h1>
        <p className="muted">{L('كل ما يحتاج يدك قبل التجربة وقبل الإطلاق الرسمي. بعضها يُعلَّم تلقائيًا حين يكتمل، والباقي تعلّمه أنت.', 'Everything that needs you before the pilot and before the official launch. Some tick themselves when they are complete; you tick the rest.')}</p>
      </header>
      {items ? <SetupList lang={lang} initial={items} /> : <p className="error">{L('تعذّر تحميل القائمة.', 'Could not load the list.')}</p>}
    </div>
  );
}
