'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errorMessage, formatLyd, INVITE_KINDS, type InviteKind, type InviteReward, type InviteSettings, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Form = { enabled: boolean; endsOn: string; inviter: string; invitee: string; deliveries: string; days: string; monthlyMax: string };
type Forms = Record<InviteKind, Form>;

const toForm = (r: InviteReward): Form => ({
  enabled: r.enabled,
  endsOn: r.endsOn,
  inviter: String(r.inviter / 1000),
  invitee: String(r.invitee / 1000),
  deliveries: String(r.deliveries),
  days: String(r.days),
  monthlyMax: String(r.monthlyMax),
});
const toForms = (s: InviteSettings): Forms => ({ seller: toForm(s.seller), driver: toForm(s.driver) });
const toReward = (f: Form): InviteReward => ({
  enabled: f.enabled,
  endsOn: f.endsOn,
  inviter: Math.round(Number(f.inviter) * 1000),
  invitee: Math.round(Number(f.invitee) * 1000),
  deliveries: Math.round(Number(f.deliveries)),
  days: Math.round(Number(f.days)),
  monthlyMax: Math.round(Number(f.monthlyMax)),
});

/** What an invite pays, apart for new shops and new drivers. Each has its own switch. */
export function InvitesForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [forms, setForms] = useState<Forms | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<InviteSettings>('/admin/settings/invites').then((r) => r.ok && setForms(toForms(r.data)));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!forms) return;
    const res = await api<InviteSettings>('/admin/settings/invites', { method: 'PUT', body: JSON.stringify({ seller: toReward(forms.seller), driver: toReward(forms.driver) }) });
    if (res.ok) setForms(toForms(res.data));
    setMessage(res.ok ? { ok: true, text: L('حُفظ. ينطبق على من ينضم من الآن.', 'Saved. It applies to people who join from now on.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const block = (k: InviteKind) => {
    const f = forms![k];
    const set = (patch: Partial<Form>) => setForms({ ...forms!, [k]: { ...f, ...patch } });
    const num = (key: keyof Form, ar: string, en: string, unit: [string, string], hint: [string, string]) => (
      <label>
        {L(ar, en)}
        <span className="input-unit">
          <input inputMode="decimal" dir="ltr" value={f[key] as string} disabled={!canEdit} onChange={(e) => set({ [key]: e.target.value })} required />
          {L(...unit)}
        </span>
        <span className="hint">{L(...hint)}</span>
      </label>
    );
    const each = Math.round((Number(f.inviter) + Number(f.invitee)) * 1000);
    return (
      <div key={k}>
        <h3>{k === 'seller' ? L('دعوة متجر جديد', 'Inviting a new shop') : L('دعوة سائق جديد', 'Inviting a new driver')}</h3>
        <label className="check">
          <input type="checkbox" checked={f.enabled} disabled={!canEdit} onChange={(e) => set({ enabled: e.target.checked })} /> {L('المكافأة مفعّلة', 'The reward is on')}
        </label>
        <div className="settings-grid" style={{ marginBlockStart: 16 }}>
          {num('inviter', 'لصاحب الدعوة', 'For the person who invites', ['د.ل', 'LYD'], ['متجر: رصيد توصيل. سائق: يُخصم من النقد الذي عليه.', 'A shop gets delivery credit; a driver gets it off the cash they owe.'])}
          {k === 'seller'
            ? num('invitee', 'للمتجر الجديد', 'For the new shop', ['د.ل', 'LYD'], ['رصيد توصيل لا يُسحب نقدًا.', 'Delivery credit; it can’t be withdrawn.'])
            : num('invitee', 'للسائق الجديد', 'For the new driver', ['د.ل', 'LYD'], ['يُخصم من النقد الذي عليه.', 'Off the cash they owe.'])}
          {num('deliveries', 'بعد', 'After', ['توصيلة', 'deliveries'], k === 'seller' ? ['توصيلات تمّت، لثلاثة زبائن مختلفين على الأقل.', 'Completed ones, to at least three different customers.'] : ['توصيلات أتمّها السائق الجديد.', 'Completed by the new driver.'])}
          {num('days', 'خلال', 'Within', ['يوم', 'days'], k === 'seller' ? ['من يوم إدخال الرمز.', 'From the day the code is entered.'] : ['من يوم تسجيله في المكتب.', 'From the day the office registers them.'])}
          {num('monthlyMax', 'أقصى عدد مكافآت لصاحب الدعوة', 'Most rewards for one inviter', ['في الشهر', 'a month'], ['بعدها يأخذ المنضم الجديد نصيبه فقط.', 'After that only the new person is paid.'])}
          <label>
            {L('آخر يوم', 'Last day')}
            <input type="date" value={f.endsOn} disabled={!canEdit} onChange={(e) => set({ endsOn: e.target.value })} />
            <span className="hint">{L('اتركه فارغًا لتبقى حتى تطفئها.', 'Leave empty to keep it until you turn it off.')}</span>
          </label>
        </div>
        {each > 0 && <p className="muted">{L(`كل دعوة ناجحة تكلّف وصّلي ${formatLyd(each)} د.ل.`, `Each invite that works costs Wasly LYD ${formatLyd(each)}.`)}</p>}
      </div>
    );
  };

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('مكافأة الدعوات', 'Invite rewards')}</h2>
      <p className="muted">
        {L(
          'شاشة الدعوة نفسها تُفتح من «الميزات الجديدة». إذا كانت المكافأة مطفأة تعمل الدعوات بلا مال. تغيير المبالغ لا يمس من انضم قبله.',
          'The invite screen itself is switched on under “New features”. With the reward off, invites still work, without money. Changing the amounts never touches people who already joined.',
        )}{' '}
        <Link href="/reports/invites">{L('تقرير الدعوات', 'Invite report')}</Link>
      </p>
      {!forms ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          {INVITE_KINDS.map(block)}
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
