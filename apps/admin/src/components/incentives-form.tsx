'use client';

import { useEffect, useState } from 'react';
import { DriverIncentives, errorMessage, formatLyd, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Form = { enabled: boolean; endsOn: string; launchAmount: string; firstDeliveries: string; dailyDeliveries: string; dailyAmount: string };

const toForm = (s: DriverIncentives): Form => ({
  enabled: s.enabled,
  endsOn: s.endsOn,
  launchAmount: String(s.launch.amount / 1000),
  firstDeliveries: String(s.launch.firstDeliveries),
  dailyDeliveries: String(s.daily.deliveries),
  dailyAmount: String(s.daily.amount / 1000),
});

/** Launch bonuses for drivers: extra money on early deliveries, and for a busy day. Wasly pays them. */
export function IncentivesForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [f, setF] = useState<Form | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<DriverIncentives>('/admin/settings/incentives').then((r) => r.ok && setF(toForm(r.data)));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    const body: DriverIncentives = {
      enabled: f.enabled,
      endsOn: f.endsOn,
      launch: { amount: Math.round(Number(f.launchAmount) * 1000), firstDeliveries: Math.round(Number(f.firstDeliveries)) },
      daily: { deliveries: Math.round(Number(f.dailyDeliveries)), amount: Math.round(Number(f.dailyAmount) * 1000) },
    };
    const res = await api<DriverIncentives>('/admin/settings/incentives', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) setF(toForm(res.data));
    setMessage(
      res.ok
        ? { ok: true, text: f.enabled ? L('حُفظ. يرى السائقون المكافآت في التطبيق الآن.', 'Saved. Drivers see the bonuses in the app now.') : L('حُفظ. المكافآت متوقفة.', 'Saved. Bonuses are off.') }
        : { ok: false, text: errorMessage(lang, res.error) },
    );
  }

  const num = (key: keyof Form, ar: string, en: string, unit: [string, string], hint: [string, string]) => (
    <label>
      {L(ar, en)}
      <span className="input-unit">
        <input inputMode="decimal" dir="ltr" value={f![key] as string} disabled={!canEdit} onChange={(e) => setF({ ...f!, [key]: e.target.value })} />
        {L(...unit)}
      </span>
      <span className="hint">{L(...hint)}</span>
    </label>
  );

  const launch = f ? Math.round(Number(f.launchAmount) * 1000) : 0;
  const first = f ? Number(f.firstDeliveries) : 0;

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('مكافآت السائقين في البداية', 'Driver launch bonuses')}</h2>
      <p className="muted">
        {L(
          'مال إضافي يدفعه وصّلي للسائقين فوق حصتهم، لجذبهم في أول الإطلاق. يظهر للسائق في شاشة العمل، ويُضاف إلى أرباحه تلقائيًا عند التسليم.',
          'Extra money Wasly pays drivers on top of their share, to bring them in at launch. Drivers see it on their work screen, and it is added to their earnings by itself on delivery.',
        )}
      </p>
      {!f ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" checked={f.enabled} disabled={!canEdit} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />{' '}
            {L('المكافآت مفعّلة', 'Bonuses are on')}
          </label>
          <div className="settings-grid" style={{ marginBlockStart: 16 }}>
            {num('launchAmount', 'مكافأة كل توصيلة', 'Bonus per delivery', ['د.ل', 'LYD'], ['على أول توصيلات السائق الجديد. صفر = بلا مكافأة.', "On a new driver's first deliveries. 0 = none."])}
            {num('firstDeliveries', 'لأول', 'For the first', ['توصيلة', 'deliveries'], ['لكل سائق، منذ أول يوم عمل له.', 'For each driver, counted from their first day.'])}
            {num('dailyDeliveries', 'هدف اليوم', "Day's target", ['توصيلة', 'deliveries'], ['من يصل إليه في يوم واحد يأخذ المكافأة مرة في ذلك اليوم.', 'Reach it in one day and get the bonus once that day.'])}
            {num('dailyAmount', 'مكافأة الهدف', 'Target bonus', ['د.ل', 'LYD'], ['صفر = بلا هدف يومي.', '0 = no daily target.'])}
            <label>
              {L('آخر يوم', 'Last day')}
              <input type="date" value={f.endsOn} disabled={!canEdit} onChange={(e) => setF({ ...f, endsOn: e.target.value })} />
              <span className="hint">{L('تتوقف المكافآت بعده وحدها. اتركه فارغًا لتبقى حتى تطفئها.', 'Bonuses stop by themselves after it. Leave empty to keep them until you turn them off.')}</span>
            </label>
          </div>
          {launch > 0 && first > 0 && (
            <p className="muted">
              {L(
                `أقصى ما يكلّفه سائق واحد من مكافأة البداية: ${formatLyd(launch * first)} د.ل.`,
                `The most one driver can cost in launch bonuses: ${formatLyd(launch * first)} LYD.`,
              )}
            </p>
          )}
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
