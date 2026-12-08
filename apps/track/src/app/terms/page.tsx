import type { Metadata } from 'next';
import Link from 'next/link';
import { COMPANY, LegalPage, legalDate, legalLang } from '@/components/legal';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'الشروط | Terms · وصّلي Wasly' };

const UPDATED = '2026-12-08';

/**
 * Terms of use. Amounts are not written here: the super admin can change every fee, so the
 * terms point to the price the app shows before the order is confirmed.
 */
export default async function TermsPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = await legalLang(searchParams);
  const ar = lang === 'ar';
  const L = (a: React.ReactNode, e: React.ReactNode) => (ar ? a : e);

  return (
    <LegalPage lang={lang} path="terms" title={L('شروط استخدام وصّلي', 'Wasly terms of use') as string} updated={legalDate(lang, UPDATED)}>
      <section>
        <p>
          {L(
            <>وصّلي خدمة توصيل طرود داخل طرابلس تديرها {COMPANY.ar}. باستعمالك تطبيق التجار أو تطبيق السائقين أو روابط التتبع فأنت توافق على هذه الشروط وعلى <Link href="/privacy?lang=ar">سياسة الخصوصية</Link>.</>,
            <>Wasly is a parcel delivery service within Tripoli run by {COMPANY.en}. By using the seller app, the driver app or the tracking links, you agree to these terms and to the <Link href="/privacy?lang=en">privacy policy</Link>.</>,
          )}
        </p>
      </section>

      <section>
        <h2>{L('1. الحساب', '1. Your account')}</h2>
        <ul>
          <li>{L('الحساب لمن عمره 18 سنة أو أكثر، ولكل رقم هاتف حساب واحد.', 'Accounts are for people aged 18 or over, one account per phone number.')}</li>
          <li>{L('رمز الدخول يصلك برسالة نصية. لا تعطه لأحد، ولا يطلبه منك موظفونا أبدًا.', 'Your login code comes by SMS. Don’t give it to anyone: our staff will never ask for it.')}</li>
          <li>{L('أنت مسؤول عن صحة بياناتك وعمّا يُفعل من حسابك.', 'You are responsible for your details being correct and for what is done from your account.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('2. الأسعار والرسوم', '2. Prices and fees')}</h2>
        <ul>
          <li>{L('يعرض التطبيق سعر التوصيل وكل رسم إضافي قبل أن تؤكد الطلب. هذا هو السعر الذي تدفعه.', 'The app shows the delivery price and any extra fee before you confirm the order. That is the price you pay.')}</li>
          <li>{L('قد نغيّر الأسعار، ولا يسري التغيير على طلب أكدته قبله.', 'We may change prices; a change never applies to an order you already confirmed.')}</li>
          <li>{L('الإلغاء مجاني قبل أن يقبل سائق الطلب. بعد قبوله يُخصم رسم الإلغاء المعروض في التطبيق. بعد استلام السائق للطرد لا يُلغى الطلب، بل يُرجع إليك.', 'Cancelling is free until a driver accepts the order. After that, the cancellation fee shown in the app applies. Once the driver has picked up the parcel, the order can’t be cancelled; it is returned to you instead.')}</li>
          <li>{L('إن رفض المستلم الطرد أو تعذّر الوصول إليه، يُرجع الطرد إليك ويُخصم رسم الإرجاع المعروض في التطبيق.', 'If the recipient refuses the parcel or can’t be reached, it comes back to you and the return fee shown in the app applies.')}</li>
          <li>{L('بعد دقائق الانتظار المجانية عند الاستلام أو التسليم يُحسب رسم انتظار، كما هو معروض في التطبيق.', 'After the free waiting minutes at pickup or delivery, a waiting fee applies, as shown in the app.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('3. للتجار', '3. For sellers')}</h2>
        <ul>
          <li>{L('أدخل بيانات المستلم ومحتوى الطرد والمبلغ المطلوب تحصيله بدقة.', 'Enter the recipient’s details, what is in the parcel and the amount to collect accurately.')}</li>
          <li>{L('غلّف الطرد جيدًا وجهّزه قبل وصول السائق.', 'Pack the parcel well and have it ready before the driver arrives.')}</li>
          <li>{L('يصوّر السائق الطرد عند الاستلام، وعند كل محاولة تسليم أو إرجاع. هذه الصور هي المرجع عند أي خلاف.', 'The driver photographs the parcel at pickup, and at every failed attempt or return. These photos are the record if there is any dispute.')}</li>
          <li>{L('يحصّل السائق ثمن الطلب نقدًا من المستلم. نحوّل لك المبالغ المحصّلة بعد خصم رسومنا، بعد مدة التسوية وفي أيام الدفع المعروضة في التطبيق.', 'The driver collects the order’s price in cash from the recipient. We pass the money collected to you, minus our fees, after the settlement period and on the payout days shown in the app.')}</li>
          <li>{L('للتطبيق حد أعلى لعدد القطع والمبلغ المحصّل في الطلب الواحد. الطلبات الغالية تُسلَّم برمز من 4 أرقام يصل للمستلم.', 'The app has a limit on the pieces and the cash amount per order. Valuable orders are handed over with a 4-digit code sent to the recipient.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('4. ما لا نوصله', '4. What we don’t carry')}</h2>
        <p>{L('لا يجوز إرسال:', 'You may not send:')}</p>
        <ul>
          <li>{L('ما يمنعه القانون الليبي، ومنه الأسلحة والذخيرة والمخدرات والمواد الكحولية.', 'Anything Libyan law forbids, including weapons, ammunition, drugs and alcohol.')}</li>
          <li>{L('المواد القابلة للاشتعال أو الانفجار أو السامة.', 'Flammable, explosive or toxic materials.')}</li>
          <li>{L('الحيوانات الحية، والنقود، والذهب والمجوهرات الثمينة.', 'Live animals, cash, gold and valuable jewellery.')}</li>
          <li>{L('الأطعمة التي تحتاج تبريدًا، إلا بالاتفاق معنا.', 'Food that needs to be kept cold, unless agreed with us.')}</li>
        </ul>
        <p>{L('للسائق أن يرفض أي طرد يشك فيه، ويُبلغ المكتب.', 'The driver may refuse any parcel they have doubts about, and tell the office.')}</p>
      </section>

      <section>
        <h2>{L('5. التلف والفقدان', '5. Damage and loss')}</h2>
        <ul>
          <li>{L('بلّغنا من «المساعدة» في التطبيق بأسرع وقت، مع رقم الطلب.', 'Tell us through Help in the app as soon as you can, with the order number.')}</li>
          <li>{L('يراجع المكتب كل مطالبة بالصور وسجل الطلب ويرد عليك في التطبيق.', 'The office reviews each claim using the photos and the order’s history, and answers you in the app.')}</li>
          <li>{L('التعويض بحد أقصى ثمن البضاعة المكتوب في الطلب، وبسقف عام [يحدده المحامي].', 'Compensation is at most the goods price entered in the order, up to an overall cap [for the lawyer to set].')}</li>
          <li>{L('لا نتحمل ما يحدث بسبب سوء التغليف أو معلومات خاطئة في الطلب.', 'We are not liable for harm caused by poor packing or wrong information in the order.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('6. للسائقين', '6. For drivers')}</h2>
        <p>{L('عملك معنا يحكمه العقد الذي توقّعه في المكتب. هذه الشروط تكمّله ولا تحل محله.', 'Your work with us is governed by the contract you sign at the office. These terms add to it and don’t replace it.')}</p>
      </section>

      <section>
        <h2>{L('7. للمستلمين', '7. For recipients')}</h2>
        <ul>
          <li>{L('الرابط الذي يصلك خاص بطلبك. لا تشاركه إلا مع من يستلم عنك.', 'The link you receive is for your order only. Share it only with someone collecting it for you.')}</li>
          <li>{L('ادفع للسائق المبلغ المكتوب في صفحة التتبع فقط.', 'Pay the driver only the amount shown on the tracking page.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('8. إيقاف الحساب', '8. Suspending an account')}</h2>
        <p>{L('قد نوقف حسابًا يخالف هذه الشروط أو يسيء للسائقين أو المستلمين أو يحاول الاحتيال، ونخبر صاحبه بالسبب. للتجار والسائقين أن يحذفوا حساباتهم في أي وقت بعد تسوية المبالغ.', 'We may suspend an account that breaks these terms, mistreats drivers or recipients, or attempts fraud, and we tell its owner why. Sellers and drivers can delete their accounts at any time once money is settled.')}</p>
        <p>
          <Link href={`/delete-account?lang=${lang}`}>{L('كيف تحذف حسابك', 'How to delete your account')}</Link>
        </p>
      </section>

      <section>
        <h2>{L('9. التغييرات والقانون', '9. Changes and law')}</h2>
        <ul>
          <li>{L('إن غيّرنا هذه الشروط نخبرك في التطبيق قبل أن تسري.', 'If we change these terms, we tell you in the app before they apply.')}</li>
          <li>{L('تخضع هذه الشروط للقانون الليبي، وتختص محاكم طرابلس بأي نزاع. [يراجعها المحامي]', 'These terms are governed by Libyan law, and the courts of Tripoli handle any dispute. [For the lawyer to review]')}</li>
        </ul>
      </section>
    </LegalPage>
  );
}
