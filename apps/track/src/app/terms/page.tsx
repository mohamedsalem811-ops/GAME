import type { Metadata } from 'next';
import Link from 'next/link';
import { capText, COMPANY, LegalPage, legalDate, legalLang, privacyInfo } from '@/components/legal';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'الشروط | Terms · وصّلي Wasly' };

const UPDATED = '2026-12-13';

/**
 * Terms of use. Amounts are not written here: the super admin can change every fee, so the
 * terms point to the price the app shows before the order is confirmed.
 */
export default async function TermsPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = await legalLang(searchParams);
  const { legal } = await privacyInfo();
  const cap = capText(legal, lang);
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
        <p>
          {L(
            'يطلب منك تطبيق التجار قراءة هذه الشروط والموافقة عليها قبل أول طلب، ولا يُقبل أي طلب قبل الموافقة. ونسجّل وقت موافقتك ونسخة الشروط التي وافقت عليها.',
            'The seller app asks you to read and accept these terms before your first order, and no order is taken before you accept. We record when you accepted and which version of the terms you accepted.',
          )}
        </p>
      </section>

      <section>
        <h2>{L('1. دورنا', '1. Our role')}</h2>
        <ul>
          <li>{L('وصّلي ناقل فقط: ننقل الطرد من التاجر إلى المستلم، ونحصّل ثمنه نيابة عن التاجر إن طلب ذلك.', 'Wasly is a carrier only: we take the parcel from the seller to the recipient, and collect its price on the seller’s behalf if asked.')}</li>
          <li>{L('لسنا البائع، ولسنا طرفًا في البيع بين التاجر والمستلم، ولا نضمن البضاعة أو جودتها أو مطابقتها لما وُصف.', 'We are not the seller and not a party to the sale between the seller and the recipient, and we do not guarantee the goods, their quality or that they match their description.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('2. الحساب', '2. Your account')}</h2>
        <ul>
          <li>{L('الحساب لمن عمره 18 سنة أو أكثر، ولكل رقم هاتف حساب واحد.', 'Accounts are for people aged 18 or over, one account per phone number.')}</li>
          <li>{L('رمز الدخول يصلك برسالة نصية. لا تعطه لأحد، ولا يطلبه منك موظفونا أبدًا.', 'Your login code comes by SMS. Don’t give it to anyone: our staff will never ask for it.')}</li>
          <li>{L('أنت مسؤول عن صحة بياناتك وعمّا يُفعل من حسابك.', 'You are responsible for your details being correct and for what is done from your account.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('3. الأسعار والرسوم', '3. Prices and fees')}</h2>
        <ul>
          <li>{L('يعرض التطبيق سعر التوصيل وكل رسم إضافي قبل أن تؤكد الطلب. هذا هو السعر الذي تدفعه.', 'The app shows the delivery price and any extra fee before you confirm the order. That is the price you pay.')}</li>
          <li>{L('قد نغيّر الأسعار، ولا يسري التغيير على طلب أكدته قبله.', 'We may change prices; a change never applies to an order you already confirmed.')}</li>
          <li>{L('الإلغاء مجاني قبل أن يقبل سائق الطلب. بعد قبوله يُخصم رسم الإلغاء المعروض في التطبيق. بعد استلام السائق للطرد لا يُلغى الطلب، بل يُرجع إليك.', 'Cancelling is free until a driver accepts the order. After that, the cancellation fee shown in the app applies. Once the driver has picked up the parcel, the order can’t be cancelled; it is returned to you instead.')}</li>
          <li>{L('إن رفض المستلم الطرد أو تعذّر الوصول إليه، يُرجع الطرد إليك ويُخصم رسم الإرجاع المعروض في التطبيق.', 'If the recipient refuses the parcel or can’t be reached, it comes back to you and the return fee shown in the app applies.')}</li>
          <li>{L('بعد دقائق الانتظار المجانية عند الاستلام أو التسليم يُحسب رسم انتظار، كما هو معروض في التطبيق.', 'After the free waiting minutes at pickup or delivery, a waiting fee applies, as shown in the app.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('4. للتجار', '4. For sellers')}</h2>
        <ul>
          <li>{L('أدخل بيانات المستلم ومحتوى الطرد والمبلغ المطلوب تحصيله بدقة.', 'Enter the recipient’s details, what is in the parcel and the amount to collect accurately.')}</li>
          <li>{L('غلّف الطرد جيدًا وجهّزه قبل وصول السائق.', 'Pack the parcel well and have it ready before the driver arrives.')}</li>
          <li>
            {L(
              'أنت وحدك المسؤول عن البضاعة: ملكيتها ومشروعيتها ومحتواها ووصفها، وعن أي خلاف مع المستلم بشأنها. وتعوّضنا عن أي ضرر أو غرامة أو مطالبة تقع علينا بسبب طرد أرسلته أو معلومات خاطئة أدخلتها.',
              'You alone are responsible for the goods: who owns them, that they are lawful, what they contain and how they are described, and for any dispute with the recipient about them. You compensate us for any harm, fine or claim we face because of a parcel you sent or wrong information you entered.',
            )}
          </li>
          <li>{L('يصوّر السائق الطرد عند الاستلام، وعند كل محاولة تسليم أو إرجاع. هذه الصور هي المرجع عند أي خلاف.', 'The driver photographs the parcel at pickup, and at every failed attempt or return. These photos are the record if there is any dispute.')}</li>
          <li>{L('يحصّل السائق ثمن الطلب من المستلم. بعد أن يؤكد السائق التسليم تدخل قيمة الطلب رصيدك في التطبيق بعد خصم رسومنا. تطلب سحب رصيدك من التطبيق («اسحب فلوسي») وتستلمه نقدًا من مكتبنا في العنوان والمواعيد المعروضة في التطبيق، بعد أن نرسل لك أنه جاهز، وبإيصال. لا رسوم على السحب، وللسحب حد يومي وأقل مبلغ يظهران في التطبيق.', 'The driver collects the order’s price from the recipient. Once the driver confirms delivery, the order’s value joins your balance in the app, minus our fees. You ask to withdraw your balance in the app (“Withdraw my money”) and collect it in cash at our office, at the address and hours shown in the app, after we tell you it is ready, against a receipt. Withdrawing is free; there is a daily limit and a smallest amount, both shown in the app.')}</li>
          <li>{L('لا نضمن أن يدفع المستلم: إن رفض الدفع أو الاستلام يُرجع الطرد إليك، ولا نلتزم إلا بما حصّله السائق فعلًا.', 'We don’t guarantee that the recipient pays: if they refuse to pay or to take the parcel, it comes back to you, and we owe you only what the driver actually collected.')}</li>
          <li>{L('نخصم رسومنا وأي مبلغ مستحق علينا لك من المبالغ التي حصّلناها لك (المقاصّة)، ويظهر كل خصم في كشف حسابك في التطبيق.', 'We deduct our fees, and any amount you owe us, from the money we collected for you (set-off). Every deduction shows in your statement in the app.')}</li>
          <li>
            {L(
              'الرسوم التي تبقى عليك بعد المقاصّة تُدفع خلال 7 أيام من ظهورها في كشف حسابك. بعدها يُوقف حسابك حتى تسددها، ولنا أن نطالبك بها قضائيًا، ومعها مصاريف التحصيل والتقاضي الفعلية. لا نحتسب أي فوائد.',
              'Fees still owed after set-off are due within 7 days of appearing in your statement. After that your account is suspended until you pay, and we may claim them in court, together with the actual costs of collection and legal action. We charge no interest.',
            )}
          </li>
          <li>{L('للتطبيق حد أعلى لعدد القطع والمبلغ المحصّل في الطلب الواحد. الطلبات الغالية تُسلَّم برمز من 4 أرقام يصل للمستلم.', 'The app has a limit on the pieces and the cash amount per order. Valuable orders are handed over with a 4-digit code sent to the recipient.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('5. ما لا نوصله', '5. What we don’t carry')}</h2>
        <p>{L('لا يجوز إرسال:', 'You may not send:')}</p>
        <ul>
          <li>{L('ما يمنعه القانون الليبي، ومنه الأسلحة والذخيرة والمخدرات والمواد الكحولية.', 'Anything Libyan law forbids, including weapons, ammunition, drugs and alcohol.')}</li>
          <li>{L('المواد القابلة للاشتعال أو الانفجار أو السامة.', 'Flammable, explosive or toxic materials.')}</li>
          <li>{L('الحيوانات الحية، والنقود، والذهب والمجوهرات الثمينة.', 'Live animals, cash, gold and valuable jewellery.')}</li>
          <li>{L('الأطعمة التي تحتاج تبريدًا، إلا بالاتفاق معنا.', 'Food that needs to be kept cold, unless agreed with us.')}</li>
        </ul>
        <p>{L('للسائق أن يرفض أي طرد يشك فيه، ويُبلغ المكتب. ولنا أن نرفض أو نوقف أي طرد مشبوه، وأن نبلّغ الجهات المختصة ونسلّمه لها إن لزم.', 'The driver may refuse any parcel they have doubts about, and tell the office. We may refuse or hold any suspicious parcel, and report it and hand it to the authorities if needed.')}</p>
      </section>

      <section>
        <h2>{L('6. التلف والفقدان', '6. Damage and loss')}</h2>
        <ul>
          <li>{L('بلّغنا من «المساعدة» في التطبيق خلال 48 ساعة من التسليم أو الإرجاع، مع رقم الطلب. لا ننظر في مطالبة تصل بعد ذلك.', 'Tell us through Help in the app within 48 hours of delivery or return, with the order number. We don’t consider a claim made later.')}</li>
          <li>{L('يراجع المكتب كل مطالبة بالصور وسجل الطلب ويرد عليك في التطبيق.', 'The office reviews each claim using the photos and the order’s history, and answers you in the app.')}</li>
          <li>{L(`إن ثبت أن التلف أو الفقدان حدث وهو معنا، نعوّضك بثمن البضاعة المكتوب في الطلب، بحد أقصى ${cap} للطرد الواحد.`, `If the damage or loss is shown to have happened while the parcel was with us, we pay you the goods price entered in the order, up to ${cap} per parcel.`)}</li>
          <li>{L('لا نعوّض عن الربح الفائت أو الخسارة غير المباشرة أو تأخر البيع.', 'We don’t pay for lost profit, indirect loss or a delayed sale.')}</li>
          <li>{L('لا نتحمل ما يحدث بسبب سوء التغليف أو معلومات خاطئة في الطلب.', 'We are not liable for harm caused by poor packing or wrong information in the order.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('7. الظروف القاهرة', '7. Events beyond our control')}</h2>
        <p>{L('لا نتحمل التأخير أو التعذّر الذي سببه ظرف خارج عن إرادتنا، ومنه: الأوضاع الأمنية، وإغلاق الطرق، ونقص الوقود، وانقطاع الكهرباء أو شبكات الاتصال، والأحوال الجوية، وقرارات السلطات.', 'We are not liable for delay or failure caused by something beyond our control, including: the security situation, closed roads, fuel shortages, power or network cuts, the weather and decisions by the authorities.')}</p>
      </section>

      <section>
        <h2>{L('8. سجلات التطبيق', '8. App records')}</h2>
        <p>{L('سجلات التطبيق دليل على ما حدث في كل طلب: أوقات كل خطوة، والصور الملتقطة بالكاميرا، والمواقع، والمحادثات، والمبالغ والإيصالات. ويُعتمد عليها في أي خلاف أو مطالبة.', 'The app’s records are evidence of what happened on each order: the time of every step, the camera photos, the locations, the chats, the amounts and the receipts. They are relied on in any dispute or claim.')}</p>
      </section>

      <section>
        <h2>{L('9. للسائقين', '9. For drivers')}</h2>
        <p>{L('عملك معنا يحكمه العقد الذي توقّعه في المكتب. هذه الشروط تكمّله ولا تحل محله.', 'Your work with us is governed by the contract you sign at the office. These terms add to it and don’t replace it.')}</p>
        <p>{L('المبالغ التي تحصّلها أمانة في يدك تسلّمها للمكتب في موعدها. إن تأخرت يتوقف حسابك وتصلك ثلاثة تنبيهات بالسداد، ثم نتخذ الإجراءات القانونية كما في العقد.', 'The money you collect is held in trust and handed to the office on time. If you are late, your account stops and you get three payment notices, then we take legal action as the contract says.')}</p>
      </section>

      <section>
        <h2>{L('10. للمستلمين', '10. For recipients')}</h2>
        <ul>
          <li>{L('الرابط الذي يصلك خاص بطلبك. لا تشاركه إلا مع من يستلم عنك.', 'The link you receive is for your order only. Share it only with someone collecting it for you.')}</li>
          <li>{L('ادفع للسائق المبلغ المكتوب في صفحة التتبع فقط.', 'Pay the driver only the amount shown on the tracking page.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('11. إيقاف الحساب', '11. Suspending an account')}</h2>
        <p>{L('قد نوقف حسابًا يخالف هذه الشروط أو يسيء للسائقين أو المستلمين أو يحاول الاحتيال، ونخبر صاحبه بالسبب. للتجار والسائقين أن يحذفوا حساباتهم في أي وقت بعد تسوية المبالغ.', 'We may suspend an account that breaks these terms, mistreats drivers or recipients, or attempts fraud, and we tell its owner why. Sellers and drivers can delete their accounts at any time once money is settled.')}</p>
        <p>
          <Link href={`/delete-account?lang=${lang}`}>{L('كيف تحذف حسابك', 'How to delete your account')}</Link>
        </p>
      </section>

      {(legal.clauses?.fragile || legal.clauses?.tryAtDoor) && (
        <section>
          <h2>{L('خدمات إضافية', 'Extra services')}</h2>
          {legal.clauses.fragile && (
            <>
              <h3>{L('التغليف والطرود القابلة للكسر', 'Packaging and fragile parcels')}</h3>
              <p style={{ whiteSpace: 'pre-line' }}>{legal.clauses.fragile[lang]}</p>
            </>
          )}
          {legal.clauses.tryAtDoor && (
            <>
              <h3>{L('القياس عند الباب', 'Trying on at the door')}</h3>
              <p style={{ whiteSpace: 'pre-line' }}>{legal.clauses.tryAtDoor[lang]}</p>
            </>
          )}
        </section>
      )}

      <section>
        <h2>{L('12. التغييرات والقانون', '12. Changes and law')}</h2>
        <ul>
          <li>{L('إن غيّرنا هذه الشروط يطلب منك التطبيق قراءتها والموافقة عليها من جديد قبل طلبك التالي.', 'If we change these terms, the app asks you to read and accept them again before your next order.')}</li>
          <li>{L('تخضع هذه الشروط للقانون الليبي، وتختص محاكم طرابلس بأي نزاع. [يراجعها المحامي]', 'These terms are governed by Libyan law, and the courts of Tripoli handle any dispute. [For the lawyer to review]')}</li>
        </ul>
      </section>
    </LegalPage>
  );
}
