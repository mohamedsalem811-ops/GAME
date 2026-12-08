'use client';

import { useState } from 'react';
import { errorMessage, Language, MonitorCheck, MonitorCheckKey, MonitorSettings, MonitorView } from '@wasly/shared';
import { api, makeL, type L as LType } from '@/lib/text';

export const CHECK_LABEL: Record<MonitorCheckKey, [string, string]> = {
  errors: ['الأخطاء', 'Errors'],
  orders: ['طلبات عالقة', 'Stuck orders'],
  loginSms: ['رموز الدخول بالرسائل', 'Login codes by SMS'],
  backup: ['النسخ الاحتياطي', 'Backups'],
  offsite: ['نسخة خارج الخادم', 'Off-server copy'],
  restore: ['اختبار الاسترجاع', 'Restore test'],
};

/** What the check found, in a short sentence. */
export function checkText(c: MonitorCheck, L: LType): string {
  const d = c.data;
  if (c.key === 'loginSms') {
    const on = d.enabled === 'on' ? L('تعمل', 'On') : L('متوقفة: يصل الرمز للمدير العام فقط', 'Off: only the super admin gets a code');
    return c.state === 'off' ? `${on} · ${L('يُشترط تشغيلها على خادم الإطلاق', 'must be on on the launch server')}` : on;
  }
  if (c.state === 'off') return c.key === 'restore' ? L('لم يُجرَ بعد', 'Not run yet') : L('لا يُفحص هنا', 'Not checked here');
  switch (c.key) {
    case 'errors':
      return L(`${d.count} في آخر 15 دقيقة (التنبيه عند ${d.limit})`, `${d.count} in the last 15 minutes (alert at ${d.limit})`);
    case 'orders':
      return c.state === 'problem'
        ? L(`${d.count} طلب عالق منذ ${d.minutes} دقيقة أو أكثر`, `${d.count} stuck for ${d.minutes} minutes or more`) + (d.codes ? ` · ${d.codes}` : '')
        : L('لا شيء عالق', 'Nothing stuck');
    case 'backup':
    case 'offsite':
      return d.hours === null ? L('لا نسخة بعد', 'None yet') : L(`آخر نسخة قبل ${d.hours} ساعة`, `Last one ${d.hours} hours ago`);
    case 'restore':
      return c.state === 'problem' ? L('فشل آخر اختبار', 'The last test failed') : L('نجح آخر اختبار', 'The last test passed');
  }
}

export function MonitorCard({ lang, view, canEdit }: { lang: Language; view: MonitorView; canEdit: boolean }) {
  const L = makeL(lang);
  const [settings, setSettings] = useState<Record<keyof MonitorSettings, string | number | boolean>>({ ...view.settings });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const problems = view.checks.filter((c) => c.state === 'problem');
  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeStyle: 'short', dateStyle: 'short' });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body: MonitorSettings = {
      smsAlerts: !!settings.smsAlerts,
      errorSpike: Number(settings.errorSpike),
      stuckMinutes: Number(settings.stuckMinutes),
      backupHours: Number(settings.backupHours),
      repeatHours: Number(settings.repeatHours),
    };
    const res = await api<MonitorSettings>('/admin/monitor/settings', { method: 'PUT', body: JSON.stringify(body) });
    setMessage(res.ok ? { ok: true, text: L('حُفظ.', 'Saved.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const field = (key: 'errorSpike' | 'stuckMinutes' | 'backupHours' | 'repeatHours', ar: string, en: string, unitAr: string, unitEn: string) => (
    <label>
      {L(ar, en)}
      <span className="input-unit">
        <input inputMode="numeric" value={String(settings[key])} disabled={!canEdit} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} required />
        <span>{L(unitAr, unitEn)}</span>
      </span>
    </label>
  );

  return (
    <section className="card">
      <h2>{L('مراقبة النظام', 'System watch')}</h2>
      <p className="muted">
        {L(
          'يُفحص كل دقيقتين. عند أي مشكلة تصل المدير العام رسالة قصيرة، ثم تذكير ما دامت قائمة، ثم رسالة عند زوالها. وتفحص GitHub كل 10 دقائق أن المواقع تعمل وتفتح بلاغًا إن توقفت.',
          'Checked every two minutes. On a problem the super admin gets an SMS, a reminder while it lasts, and one when it clears. GitHub also checks every 10 minutes that the sites answer, and opens an issue if they stop.',
        )}
      </p>
      <p>
        <strong>{problems.length === 0 ? L('✓ كل شيء سليم.', '✓ All well.') : L(`⚠ ${problems.length} مشكلة الآن`, `⚠ ${problems.length} problem(s) now`)}</strong>
        {view.at && <span className="muted"> · {L('آخر فحص', 'Last checked')} {when(view.at)}</span>}
      </p>
      {view.checks.map((c) => (
        <div key={c.key} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', padding: '10px 0', borderTop: '1px solid var(--line, #e5e5e0)' }}>
          <strong style={{ minWidth: 200 }}>{L(...CHECK_LABEL[c.key])}</strong>
          <span className={c.state === 'problem' ? 'error' : c.state === 'off' ? 'muted' : undefined} style={{ flex: '1 1 240px' }}>
            {c.state === 'problem' ? '⚠ ' : c.state === 'ok' ? '✓ ' : ''}
            {checkText(c, L)}
            {c.since && <span className="muted"> · {L('منذ', 'since')} {when(c.since)}</span>}
          </span>
        </div>
      ))}
      <form onSubmit={save} style={{ marginBlockStart: 16 }}>
        <div className="settings-grid">
          {field('errorSpike', 'تنبيه عند أخطاء في 15 دقيقة', 'Alert at errors in 15 minutes', 'خطأ', 'errors')}
          {field('stuckMinutes', 'طلب عالق بعد', 'An order is stuck after', 'دقيقة', 'minutes')}
          {field('backupHours', 'النسخة متأخرة بعد', 'A backup is late after', 'ساعة', 'hours')}
          {field('repeatHours', 'التذكير كل', 'Remind every', 'ساعات', 'hours')}
        </div>
        <label className="check" style={{ marginBlockStart: 16 }}>
          <input type="checkbox" checked={!!settings.smsAlerts} disabled={!canEdit} onChange={(e) => setSettings({ ...settings, smsAlerts: e.target.checked })} />
          {L('أرسل التنبيهات برسالة قصيرة للمدير العام', 'Text the alerts to the super admin')}
        </label>
        {canEdit && (
          <div className="actions" style={{ marginBlockStart: 16 }}>
            <button type="submit">{L('حفظ', 'Save')}</button>
          </div>
        )}
        {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
      </form>
    </section>
  );
}
