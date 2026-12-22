import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, OfficeLine, legalDate, legalLang, privacyInfo } from '@/components/legal';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'حذف الحساب | Delete your account · وصّلي Wasly' };

const UPDATED = '2026-12-22';

/** How a seller or driver deletes their account, and what stays. App stores link here. */
export default async function DeleteAccountPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = await legalLang(searchParams);
  const info = await privacyInfo();
  const ar = lang === 'ar';
  const L = (a: React.ReactNode, e: React.ReactNode) => (ar ? a : e);

  return (
    <LegalPage lang={lang} path="delete-account" title={L('حذف حسابك في وصّلي', 'Delete your Wasly account') as string} updated={legalDate(lang, UPDATED)}>
      <section>
        <h2>{L('من التطبيق', 'From the app')}</h2>
        <ol className="steps-list">
          <li>{L('التجار: افتح «متجري». السائقون: افتح الصفحة الرئيسية.', 'Sellers: open “My shop”. Drivers: open the home screen.')}</li>
          <li>{L('انزل إلى «الخصوصية والحساب» واضغط «احذف حسابي».', 'Scroll to “Privacy and account” and tap “Delete my account”.')}</li>
          <li>{L('أكّد. يصل طلبك إلى المكتب ويُفتح لك حديث في «المساعدة».', 'Confirm. Your request reaches the office and a conversation opens for you in Help.')}</li>
        </ol>
        <p>
          {L('لا تستطيع فتح التطبيق؟ اتصل بالمكتب من الرقم المسجّل في حسابك', 'Can’t open the app? Contact the office from the number on your account')}
          <OfficeLine office={info.office} lang={lang} />.
        </p>
      </section>

      <section>
        <h2>{L('ماذا يحدث بعدها', 'What happens next')}</h2>
        <ul>
          <li>{L('نسوّي معك أي مبالغ لك أو عليك، وننهي أي طلب مفتوح. لا نحذف الحساب قبل ذلك.', 'We settle any money owed to you or by you, and finish any open order. The account isn’t deleted before then.')}</li>
          <li>{L('بعدها نحذف الحساب، عادة خلال 7 أيام عمل من طلبك. [يؤكدها المحامي]', 'Then we delete the account, usually within 7 working days of your request. [For the lawyer to confirm]')}</li>
          <li>{L('تُسجَّل خارج التطبيق على كل أجهزتك.', 'You are signed out on all your devices.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('ما نحذفه', 'What we erase')}</h2>
        <ul>
          <li>{L('اسمك ورقم هاتفك.', 'Your name and phone number.')}</li>
          <li>{L('التجار: اسم المتجر ورابط الصفحة وأماكن الاستلام وبيانات الحساب المصرفي.', 'Sellers: your shop name, page link, pickup places and bank details.')}</li>
          <li>{L('السائقون: الرقم الوطني ورقم الرخصة ورقم اللوحة، وصور البطاقة والرخصة والمركبة وأوراقها والوجه، وآخر موقع.', 'Drivers: your national ID, licence and plate numbers, the photos of your ID card, licence, vehicle, papers and face, and your last location.')}</li>
          <li>{L('رموز الإشعارات وجلسات الدخول.', 'Notification tokens and login sessions.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('ما يبقى، ولماذا', 'What stays, and why')}</h2>
        <ul>
          <li>{L('الطلبات وسجلات المال، دون اسمك أو رقمك، لأن القانون يطلب حفظ الحسابات.', 'Orders and money records, without your name or number, because the law requires accounts to be kept.')}</li>
          <li>{L('عقد السائق الموقّع وتوقيعه، كسجل قانوني.', 'A driver’s signed contract and signature, as a legal record.')}</li>
          <li>
            {L(
              `المحادثات والصور تُمحى في موعدها العادي: ${info.chatDays} يومًا للمحادثات و${info.mediaDays} يومًا للصور بعد انتهاء كل طلب.`,
              `Chats and photos are erased on their usual schedule: ${info.chatDays} days for chats and ${info.mediaDays} days for photos after each order ends.`,
            )}
          </li>
          <li>{L('من انضم برمز دعوة: شكل مشفّر من رقم هاتفه لا يمكن قراءته، حتى لا تُدفع مكافأة الدعوة مرتين للرقم نفسه. [يؤكدها المحامي]', 'If you joined with an invite code: a scrambled form of your phone number that nobody can read, so the invite reward isn’t paid twice for one number. [For the lawyer to confirm]')}</li>
          <li>{L('النسخ الاحتياطية تُمحى خلال 60 يومًا.', 'Backups are erased within 60 days.')}</li>
        </ul>
        <p>
          {L(
            <>تريد أن تعود؟ سجّل من جديد بنفس الرقم، ويبدأ حساب جديد فارغ. التفاصيل في <Link href="/privacy?lang=ar">سياسة الخصوصية</Link>.</>,
            <>Want to come back? Sign up again with the same number, and a new, empty account starts. Details are in the <Link href="/privacy?lang=en">privacy policy</Link>.</>,
          )}
        </p>
      </section>
    </LegalPage>
  );
}
