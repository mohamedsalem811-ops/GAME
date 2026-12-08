import Link from 'next/link';
import { DEFAULT_PRIVACY_SETTINGS, PrivacySettings } from '@wasly/shared';
import { apiFetch } from '@/lib/api';
import { Mark } from './brand';

export type LegalLang = 'ar' | 'en';
export type LegalL = (ar: React.ReactNode, en: React.ReactNode) => React.ReactNode;

/** The legal name, as in the contract. Change it here and every page follows. */
export const COMPANY = { ar: 'شركة سالفورد ليبيا للتقنية', en: 'Salford Libya Tech' };

export async function legalLang(searchParams: Promise<{ lang?: string | string[] }>): Promise<LegalLang> {
  const { lang } = await searchParams;
  return lang === 'en' ? 'en' : 'ar';
}

export interface PrivacyInfo extends PrivacySettings {
  office: { address: string; hours: string; phone: string | null };
}

/** The retention periods the super admin set, so the policy never drifts from what the system does. */
export async function privacyInfo(): Promise<PrivacyInfo> {
  try {
    const res = await apiFetch('/public/privacy');
    if (res.ok) return (await res.json()) as PrivacyInfo;
  } catch {
    /* falls through to the defaults */
  }
  return { ...DEFAULT_PRIVACY_SETTINGS, office: { address: '', hours: '', phone: null } };
}

const PAGES = [
  { path: 'privacy', ar: 'سياسة الخصوصية', en: 'Privacy policy' },
  { path: 'terms', ar: 'الشروط', en: 'Terms' },
  { path: 'delete-account', ar: 'حذف الحساب', en: 'Delete your account' },
] as const;

/** One frame for the privacy policy, the terms and the deletion page, in either language. */
export function LegalPage({ lang, path, title, updated, children }: { lang: LegalLang; path: (typeof PAGES)[number]['path']; title: string; updated: string; children: React.ReactNode }) {
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  return (
    <main className="legal" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <header className="row between">
        <Link href="/" className="row" style={{ color: 'inherit', textDecoration: 'none' }}>
          <Mark size={32} />
          <strong>{L('وصّلي', 'Wasly')}</strong>
        </Link>
        <Link href={`/${path}?lang=${lang === 'ar' ? 'en' : 'ar'}`} hrefLang={lang === 'ar' ? 'en' : 'ar'} className="small">
          {lang === 'ar' ? 'English' : 'العربية'}
        </Link>
      </header>
      <div className="draft-note small" role="note">
        {L(
          'مسودة قبل مراجعة المحامي. قد تتغير قبل الإطلاق.',
          'Draft, before review by a lawyer. It may change before launch.',
        )}
      </div>
      <h1>{title}</h1>
      <p className="small muted">{L(`آخر تحديث: ${updated}`, `Last updated: ${updated}`)}</p>
      {children}
      <nav className="legal-nav small" aria-label={L('صفحات أخرى', 'Other pages')}>
        {PAGES.filter((p) => p.path !== path).map((p) => (
          <Link key={p.path} href={`/${p.path}?lang=${lang}`}>
            {L(p.ar, p.en)}
          </Link>
        ))}
      </nav>
    </main>
  );
}

/** A dated line in the right language. */
export function legalDate(lang: LegalLang, iso: string) {
  return new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-LY' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Tripoli' });
}

/** The office's address, phone and hours, each kept in its own direction inside the sentence. */
export function OfficeLine({ office, lang }: { office: PrivacyInfo['office']; lang: LegalLang }) {
  const parts = [office.address, office.phone ? `${lang === 'ar' ? 'هاتف' : 'phone'} ${office.phone}` : '', office.hours].filter(Boolean);
  if (!parts.length) return null;
  return (
    <>
      {': '}
      {parts.map((p, i) => (
        <span key={i}>
          {i ? ' · ' : ''}
          <bdi>{p}</bdi>
        </span>
      ))}
    </>
  );
}
