import '../studio.css';
import { redirect } from 'next/navigation';
import type { BackupStatus, ErrorGroupView, ErrorSource, MonitorView } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { MANAGE_ROLES } from '@/lib/people';
import { ResolveError } from '@/components/resolve-error';
import { MonitorCard } from '@/components/monitor-card';

const SOURCES: Record<ErrorSource, [string, string]> = {
  api: ['الخادم', 'Server'],
  seller: ['تطبيق التاجر', 'Seller app'],
  driver: ['تطبيق السائق', 'Driver app'],
  admin: ['لوحة التحكم', 'Dashboard'],
  track: ['صفحة المستلم', 'Recipient page'],
};

/** What broke, where and how often: kept 30 days, nothing personal in it. */
export default async function ErrorsPage() {
  const me = (await currentUser())!;
  if (!MANAGE_ROLES.includes(me.role)) redirect('/');
  const { lang } = await getT();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const res = await backendFetch('/admin/errors');
  const groups: ErrorGroupView[] = res.ok ? await res.json() : [];
  const backups: BackupStatus | null = await backendFetch('/admin/errors/backups').then((r) => (r.ok ? r.json() : null), () => null);
  const watch: MonitorView | null = await backendFetch('/admin/monitor').then((r) => (r.ok ? r.json() : null), () => null);
  const open = groups.filter((g) => !g.resolvedAt);
  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const ctx = (g: ErrorGroupView) =>
    Object.entries(g.context ?? {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(' · ');

  return (
    <>
    {watch && <MonitorCard lang={lang} view={watch} canEdit={me.role === 'super_admin'} />}
    {backups && <BackupCard s={backups} L={L} when={when} />}
    <section className="card">
      <h1>{L('سجل الأخطاء', 'Error log')}</h1>
      <p className="muted">
        {L(
          'كل خطأ غير متوقع في الخادم والتطبيقين ولوحة التحكم وصفحة المستلم يظهر هنا، ويُجمع المتكرر في سطر واحد. لا تُحفظ أرقام هواتف ولا روابط سرية. يُحذف بعد 30 يومًا.',
          'Every unexpected error in the server, both apps, the dashboard and the recipient page lands here; repeats are grouped in one row. No phone numbers or secret links are kept. Deleted after 30 days.',
        )}
      </p>
      <p>
        <strong>{open.length === 0 ? L('لا أخطاء مفتوحة.', 'No open errors.') : L(`${open.length} مفتوحة`, `${open.length} open`)}</strong>
      </p>
      {groups.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>{L('المكان', 'Where')}</th>
              <th>{L('الخطأ', 'Error')}</th>
              <th>{L('المرات', 'Times')}</th>
              <th>{L('آخر مرة', 'Last seen')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.fingerprint} className={g.resolvedAt ? 'muted' : undefined}>
                <td>{L(...SOURCES[g.source])}</td>
                <td style={{ maxWidth: 520 }}>
                  <bdi dir="ltr" style={{ fontWeight: 600, wordBreak: 'break-word' }}>{g.message}</bdi>
                  {ctx(g) && (
                    <div className="muted" dir="ltr" style={{ fontSize: 13, wordBreak: 'break-word' }}>
                      {ctx(g)}
                    </div>
                  )}
                  {g.stack && (
                    <details>
                      <summary>{L('التفاصيل', 'Details')}</summary>
                      <pre dir="ltr" style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 280, overflow: 'auto' }}>{g.stack}</pre>
                    </details>
                  )}
                </td>
                <td>{g.count}</td>
                <td>
                  {when(g.lastAt)}
                  <div className="muted" style={{ fontSize: 13 }}>
                    {L('أول مرة ', 'First ')}
                    {when(g.firstAt)}
                  </div>
                </td>
                <td>{g.resolvedAt ? L('تم الإصلاح', 'Fixed') : <ResolveError fingerprint={g.fingerprint} lang={lang} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
    </>
  );
}

const HOUR = 3600_000;

/** Red when a backup is late or the last restore test failed: a backup nobody checks is not a backup. */
function BackupCard({ s, L, when }: { s: BackupStatus; L: (ar: string, en: string) => string; when: (iso: string) => string }) {
  if (!s.available) {
    return (
      <section className="card">
        <h2>{L('النسخ الاحتياطي', 'Backups')}</h2>
        <p className="muted">{L('تظهر حالة النسخ الاحتياطي على الخادم فقط.', 'Backup status shows on the server only.')}</p>
      </section>
    );
  }
  const now = Date.now();
  const late = (iso: string | null, hours: number) => !iso || now - new Date(iso).getTime() > hours * HOUR;
  const restoreBad = !!s.restoreFailed && (!s.lastRestoreTest || s.restoreFailed.at > s.lastRestoreTest.at);
  type State = 'ok' | 'bad' | 'wait';
  const state = (bad: boolean, ran: boolean): State => (bad ? 'bad' : ran ? 'ok' : 'wait');
  const rows: { label: string; value: string; detail?: string; state: State }[] = [
    {
      label: L('آخر نسخة', 'Last backup'),
      value: s.lastBackupAt ? when(s.lastBackupAt) : L('لم تُؤخذ بعد', 'None yet'),
      state: state(late(s.lastBackupAt, 36), true),
    },
    {
      label: L('نسخة خارج الخادم', 'Off-server copy'),
      value: !s.offsiteConfigured
        ? L('غير مُعدّة بعد (في قائمة التجهيز)', 'Not set up yet (in the setup list)')
        : s.lastOffsiteAt
          ? when(s.lastOffsiteAt)
          : L('لم تُنسخ بعد', 'None yet'),
      state: state(s.offsiteConfigured && late(s.lastOffsiteAt, 36), s.offsiteConfigured),
    },
    restoreBad
      ? { label: L('اختبار الاسترجاع (أسبوعي)', 'Restore test (weekly)'), value: `${L('فشل', 'Failed')} ${when(s.restoreFailed!.at)}`, detail: s.restoreFailed!.reason, state: 'bad' }
      : {
          label: L('اختبار الاسترجاع (أسبوعي)', 'Restore test (weekly)'),
          value: s.lastRestoreTest ? when(s.lastRestoreTest.at) : L('لم يُجرَ بعد (كل أحد)', 'Not run yet (every Sunday)'),
          detail: s.lastRestoreTest?.summary,
          state: state(!!s.lastRestoreTest && late(s.lastRestoreTest.at, 8 * 24), !!s.lastRestoreTest),
        },
  ];
  return (
    <section className="card">
      <h2>{L('النسخ الاحتياطي', 'Backups')}</h2>
      {rows.map((r) => (
        <div key={r.label} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', padding: '10px 0', borderTop: '1px solid var(--line, #e5e5e0)' }}>
          <strong style={{ minWidth: 200 }}>{r.label}</strong>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <span className={r.state === 'bad' ? 'error' : r.state === 'wait' ? 'muted' : undefined}>
              {r.state === 'bad' ? '⚠ ' : r.state === 'ok' ? '✓ ' : ''}
              {r.value}
            </span>
            {r.detail && (
              <div className="muted" style={{ fontSize: 13, wordBreak: 'break-word' }}>
                <bdi dir="ltr">{r.detail}</bdi>
              </div>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
