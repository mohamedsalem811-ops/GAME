'use client';

import { useState } from 'react';
import { errorMessage, formatLyd, Language, lyd, PILOT_DIRECTION, PILOT_METRICS, PilotMetric, PilotSettings, PilotStatus, PilotView, PilotWeek, toLyd } from '@wasly/shared';
import { api, makeL, type L as LType } from '@/lib/text';

export const METRIC_LABEL: Record<PilotMetric, [string, string, string, string]> = {
  acceptMinutes: ['وقت قبول السائق', 'Time for a driver to accept', 'من بدء البحث، الوسيط', 'From the search starting, median'],
  foundDriver: ['طلبات وجدت سائقًا', 'Orders that found a driver', 'لا يُحسب ما ألغاه التاجر خلال 5 دقائق', 'Seller cancels within 5 minutes not counted'],
  deliveryMinutes: ['وقت التوصيل', 'Delivery time', 'من القبول حتى التسليم، الوسيط', 'From accepting to delivery, median'],
  deliverySuccess: ['نجاح التوصيل', 'Delivery success', 'من الطلبات التي أخذها سائق', 'Of orders a driver took'],
  driverRelease: ['طلبات تركها السائق', 'Jobs drivers gave back', 'لا يُحسب ما سحبه المكتب', 'Office reassignments not counted'],
  driverDaily: ['توصيلات السائق في اليوم', 'Deliveries per driver per day', 'متوسط أيام العمل', 'Average over working days'],
  sellerRepeat: ['تجار عادوا للطلب', 'Sellers who came back', 'طلبوا في يومين أو أكثر خلال 30 يومًا', 'Ordered on 2+ days in 30 days'],
  cashOverdue: ['نقد متأخر عند السائقين', 'Cash overdue with drivers', 'تجاوز مهلة التسوية', 'Past the settlement deadline'],
  rating: ['تقييم المستلمين', "Recipients' rating", 'المتوسط', 'Average'],
};

const STATUS: Record<PilotStatus, { icon: string; cls: string; ar: string; en: string }> = {
  met: { icon: '✓', cls: 'done', ar: 'تحقق', en: 'Met' },
  close: { icon: '≈', cls: 'waiting', ar: 'قريب', en: 'Close' },
  missed: { icon: '✕', cls: 'problem', ar: 'لم يتحقق', en: 'Missed' },
  no_data: { icon: '–', cls: 'info', ar: 'لا بيانات', en: 'No data' },
};

/** A number with its unit, as people say it. */
export function formatMetric(m: PilotMetric, v: number | null, L: LType): string {
  if (v === null) return '—';
  switch (m) {
    case 'acceptMinutes':
    case 'deliveryMinutes':
      return L(`${v} د`, `${v} min`);
    case 'foundDriver':
    case 'deliverySuccess':
    case 'driverRelease':
    case 'sellerRepeat':
      return `${v}%`;
    case 'cashOverdue':
      return L(`${formatLyd(v)} د.ل`, `${formatLyd(v)} LYD`);
    case 'rating':
      return `${v} / 5`;
    default:
      return String(v);
  }
}

const bound = (m: PilotMetric, L: LType) => (PILOT_DIRECTION[m] === 'below' ? L('حتى', 'at most') : L('على الأقل', 'at least'));
const targetText = (m: PilotMetric, t: number, L: LType) => `${bound(m, L)} ${formatMetric(m, t, L)}`;

/** The text for WhatsApp or SMS: one week, every target, plain lines. */
export function weekSummary(w: PilotWeek, s: PilotSettings, L: LType): string {
  const lines = [
    L(`وصّلي، أسبوع ${w.start} إلى ${w.end}${w.current ? ' (حتى الآن)' : ''}`, `Wasly, week ${w.start} to ${w.end}${w.current ? ' (so far)' : ''}`),
    L(`${w.met} من ${w.measured} أهداف تحققت`, `${w.met} of ${w.measured} targets met`),
    L(`الطلبات ${w.volume.orders}، المسلّمة ${w.volume.delivered}، التجار ${w.volume.sellers}، السائقون ${w.volume.drivers}`, `Orders ${w.volume.orders}, delivered ${w.volume.delivered}, sellers ${w.volume.sellers}, drivers ${w.volume.drivers}`),
    '',
    ...PILOT_METRICS.map((m) => {
      const v = w.metrics[m];
      const st = STATUS[v.status];
      return `${st.icon} ${L(METRIC_LABEL[m][0], METRIC_LABEL[m][1])}: ${formatMetric(m, v.value, L)} (${L('الهدف', 'target')} ${targetText(m, s.targets[m], L)})`;
    }),
  ];
  return lines.join('\n');
}

export function PilotBoard({ lang, initial, canEdit }: { lang: Language; initial: PilotView; canEdit: boolean }) {
  const L = makeL(lang);
  const [view, setView] = useState(initial);
  const [copied, setCopied] = useState(false);
  const weeks = view.weeks;
  const last = weeks.find((w) => !w.current) ?? weeks[0];

  async function copy() {
    if (!last) return;
    await navigator.clipboard.writeText(weekSummary(last, view.settings, L)).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  async function reload() {
    const r = await api<PilotView>(`/admin/pilot?weeks=${weeks.length || 8}`);
    if (r.ok) setView(r.data);
  }

  return (
    <>
      <section className="card">
        <h1>{L('أهداف التجربة', 'Pilot targets')}</h1>
        <p className="muted">
          {L(
            'الأهداف من صفحة الخطة، تُقاس كل أسبوع من السبت إلى الجمعة بتوقيت طرابلس. الأسبوع الجاري يُحسب حتى الآن، وكل أسبوع منتهٍ يُحفظ صباح السبت كما هو. تغيير الهدف يعيد الحكم على الأسابيع السابقة ولا يغيّر أرقامها. "قريب" تعني ضمن 10% من الهدف.',
            "The targets from the plan, measured each week from Saturday to Friday, Tripoli time. This week counts so far; each finished week is saved as it stood on Saturday morning. Changing a target re-judges past weeks but never changes their numbers. \"Close\" means within 10% of the target.",
          )}
        </p>
        {weeks.length === 0 ? (
          <p className="muted">{L('لا طلبات بعد.', 'No orders yet.')}</p>
        ) : (
          <>
            <div className="actions">
              <button type="button" onClick={copy} disabled={!last}>
                {last?.current ? L('انسخ ملخص هذا الأسبوع', "Copy this week's summary") : L('انسخ ملخص الأسبوع الماضي', "Copy last week's summary")}
              </button>
              <span role="status" className="muted">{copied ? L('نُسخ. الصقه في واتساب.', 'Copied. Paste it in WhatsApp.') : ''}</span>
            </div>
            <div className="table-scroll">
              <table className="pilot-table">
                <thead>
                  <tr>
                    <th scope="col">{L('الهدف', 'Target')}</th>
                    {weeks.map((w) => (
                      <th scope="col" key={w.start} className="num">
                        <bdi dir="ltr">{w.start.slice(5)}</bdi>
                        <span className="week-sub">{w.current ? L('هذا الأسبوع', 'This week') : L(`${w.met} من ${w.measured}`, `${w.met} of ${w.measured}`)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PILOT_METRICS.map((m) => (
                    <tr key={m}>
                      <th scope="row">
                        {L(METRIC_LABEL[m][0], METRIC_LABEL[m][1])}
                        <span className="week-sub">
                          <bdi>{targetText(m, view.settings.targets[m], L)}</bdi> · {L(METRIC_LABEL[m][2], METRIC_LABEL[m][3])}
                        </span>
                      </th>
                      {weeks.map((w) => {
                        const v = w.metrics[m];
                        const st = STATUS[v.status];
                        return (
                          <td key={w.start} className="num">
                            <span className="metric-value"><bdi>{formatMetric(m, v.value, L)}</bdi></span>
                            <span className={`status ${st.cls}`}>
                              <span aria-hidden="true">{st.icon} </span>
                              {L(st.ar, st.en)}
                            </span>
                            {v.sample > 0 && <span className="week-sub">{L(`من ${v.sample}`, `of ${v.sample}`)}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">{L('الطلبات · المسلّمة', 'Orders · delivered')}</th>
                    {weeks.map((w) => (
                      <td key={w.start} className="num">
                        {w.volume.orders} · {w.volume.delivered}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">{L('تجار · سائقون نشطون', 'Active sellers · drivers')}</th>
                    {weeks.map((w) => (
                      <td key={w.start} className="num">
                        {w.volume.sellers} · {w.volume.drivers}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <TargetsForm lang={lang} settings={view.settings} canEdit={canEdit} onSaved={reload} />
    </>
  );
}

function TargetsForm({ lang, settings, canEdit, onSaved }: { lang: Language; settings: PilotSettings; canEdit: boolean; onSaved: () => void }) {
  const L = makeL(lang);
  const shown = (m: PilotMetric, v: number) => String(m === 'cashOverdue' ? toLyd(v) : v);
  const [values, setValues] = useState<Record<PilotMetric, string>>(() => Object.fromEntries(PILOT_METRICS.map((m) => [m, shown(m, settings.targets[m])])) as Record<PilotMetric, string>);
  const [sms, setSms] = useState(settings.smsSummary);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const targets = Object.fromEntries(PILOT_METRICS.map((m) => [m, m === 'cashOverdue' ? lyd(Number(values[m])) : Number(values[m])]));
    const res = await api<PilotSettings>('/admin/pilot/settings', { method: 'PUT', body: JSON.stringify({ targets, smsSummary: sms }) });
    setMessage(res.ok ? { ok: true, text: L('حُفظت الأهداف.', 'Targets saved.') } : { ok: false, text: errorMessage(lang, res.error) });
    if (res.ok) onSaved();
  }

  const unit = (m: PilotMetric) =>
    ({ acceptMinutes: L('دقيقة', 'min'), deliveryMinutes: L('دقيقة', 'min'), cashOverdue: L('د.ل', 'LYD'), rating: L('من 5', 'of 5'), driverDaily: L('توصيلة', 'deliveries') })[m as string] ?? '%';

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('تعديل الأهداف', 'Edit the targets')}</h2>
      {!canEdit && <p className="muted">{L('المدير العام فقط يعدّل الأهداف.', 'Only the super admin edits the targets.')}</p>}
      <div className="settings-grid">
        {PILOT_METRICS.map((m) => (
          <label key={m}>
            {L(METRIC_LABEL[m][0], METRIC_LABEL[m][1])}
            <span className="input-unit">
              <span>{bound(m, L)}</span>
              <input inputMode="decimal" value={values[m]} disabled={!canEdit} onChange={(e) => setValues({ ...values, [m]: e.target.value })} required />
              <span>{unit(m)}</span>
            </span>
            <span className="hint">{PILOT_DIRECTION[m] === 'below' ? L('الأقل أفضل.', 'Lower is better.') : L('الأعلى أفضل.', 'Higher is better.')}</span>
          </label>
        ))}
      </div>
      <label className="check" style={{ marginBlockStart: 16 }}>
        <input type="checkbox" checked={sms} disabled={!canEdit} onChange={(e) => setSms(e.target.checked)} />
        {L('أرسل لي رسالة قصيرة صباح كل سبت بنتيجة الأسبوع', 'Text me the week’s result every Saturday morning')}
      </label>
      {canEdit && (
        <div className="actions" style={{ marginBlockStart: 20 }}>
          <button type="submit">{L('حفظ', 'Save')}</button>
        </div>
      )}
      {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
    </form>
  );
}
