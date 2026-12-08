import '../studio.css';
import { redirect } from 'next/navigation';
import type { ErrorGroupView, ErrorSource } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { MANAGE_ROLES } from '@/lib/people';
import { ResolveError } from '@/components/resolve-error';

const SOURCES: Record<ErrorSource, [string, string]> = {
  api: ['الخادم', 'Server'],
  seller: ['تطبيق التاجر', 'Seller app'],
  driver: ['تطبيق السائق', 'Driver app'],
  admin: ['لوحة التحكم', 'Dashboard'],
  track: ['صفحة الزبون', 'Recipient page'],
};

/** What broke, where and how often: kept 30 days, nothing personal in it. */
export default async function ErrorsPage() {
  const me = (await currentUser())!;
  if (!MANAGE_ROLES.includes(me.role)) redirect('/');
  const { lang } = await getT();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const res = await backendFetch('/admin/errors');
  const groups: ErrorGroupView[] = res.ok ? await res.json() : [];
  const open = groups.filter((g) => !g.resolvedAt);
  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const ctx = (g: ErrorGroupView) =>
    Object.entries(g.context ?? {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(' · ');

  return (
    <section className="card">
      <h1>{L('سجل الأخطاء', 'Error log')}</h1>
      <p className="muted">
        {L(
          'كل خطأ غير متوقع في الخادم والتطبيقين ولوحة التحكم وصفحة الزبون يظهر هنا، ويُجمع المتكرر في سطر واحد. لا تُحفظ أرقام هواتف ولا روابط سرية. يُحذف بعد 30 يومًا.',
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
  );
}
