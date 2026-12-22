import type { Metadata } from 'next';
import { INVITE_KINDS, inviteCodeSchema, type PublicInvite } from '@wasly/shared';
import { Mark } from '@/components/brand';
import { LeadForm } from '@/components/site/lead-form';
import { apiFetch } from '@/lib/api';
import '../../site.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'وصّلي | دعوة',
  description: 'توصيل فوري داخل طرابلس: يستلم السائق من متجرك ويوصّل لزبونك ويجمع الفلوس.',
  robots: { index: false },
};

async function getInvite(raw: string): Promise<PublicInvite | null> {
  const code = inviteCodeSchema.safeParse(raw);
  if (!code.success) return null;
  const res = await apiFetch(`public/invite/${code.data}`).catch(() => null);
  return res?.ok ? res.json() : null;
}

/** An invite link: who sent it, what joining earns today, and "call me" with the code kept. */
export default async function InvitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const ar = (await searchParams).lang !== 'en';
  const L = (a: string, e: string) => (ar ? a : e);
  const { id } = await params;
  const v = await getInvite(id);
  const gifts = v
    ? INVITE_KINDS.flatMap((k) => {
        const r = v.rewards[k];
        if (!r || r.invitee === 0) return [];
        const lyd = r.invitee / 1000;
        return k === 'seller'
          ? [L(`متجر جديد: ${lyd} د.ل رصيد توصيل بعد ${r.deliveries} ${r.deliveries >= 3 && r.deliveries <= 10 ? 'توصيلات' : 'توصيلة'} خلال ${r.days} يومًا.`, `New shop: LYD ${lyd} of delivery credit after ${r.deliveries} deliveries within ${r.days} days.`)]
          : [L(`سائق جديد: ${lyd} د.ل بعد ${r.deliveries} ${r.deliveries >= 3 && r.deliveries <= 10 ? 'توصيلات' : 'توصيلة'} خلال ${r.days} يومًا من تسجيلك.`, `New driver: LYD ${lyd} after ${r.deliveries} deliveries within ${r.days} days of registering.`)];
      })
    : [];
  return (
    <main className="site" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'}>
      <header className="site-head">
        <div className="wrap">
          <a className="logo" href={ar ? '/' : '/?lang=en'}><Mark size={34} /> {L('وصّلي', 'Wasly')}</a>
          <div className="head-actions"><a href={ar ? '?lang=en' : '?'}>{L('English', 'العربية')}</a></div>
        </div>
      </header>
      <section className="sec">
        <div className="wrap narrow site-stack gap-lg">
          <div className="intro">
            <h1>{v ? (v.from ? L(`${v.from} يدعوك إلى وصّلي`, `${v.from} invites you to Wasly`) : L('أنت مدعو إلى وصّلي', 'You are invited to Wasly')) : L('هذه الدعوة لا تعمل', 'This invite does not work')}</h1>
            <p>{v ? L('توصيل فوري داخل طرابلس. اترك رقمك ونتصل بك في نفس اليوم.', 'Instant delivery inside Tripoli. Leave your number and we call you the same day.') : L('اطلب من صاحبك الرابط من جديد، أو اترك رقمك ونتصل بك.', 'Ask your friend for the link again, or leave your number and we call you.')}</p>
          </div>
          {v && (
            <div className="site-card">
              <p className="muted">{L('رمز الدعوة', 'Invite code')}</p>
              <p className="h-sm" dir="ltr" style={{ fontWeight: 700, letterSpacing: '.12em', textAlign: ar ? 'right' : 'left' }}>{v.code}</p>
              {gifts.map((g) => <p key={g}>{g}</p>)}
              <p className="hint">{L('عندك التطبيق؟ أدخل الرمز من «عندي رمز دعوة» خلال 7 أيام من انضمامك.', 'Already have the app? Tap “I have an invite code” within 7 days of joining.')}</p>
            </div>
          )}
          <LeadForm ar={ar} inviteCode={v?.code} />
        </div>
      </section>
    </main>
  );
}
