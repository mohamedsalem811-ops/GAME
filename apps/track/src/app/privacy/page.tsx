import type { Metadata } from 'next';
import Link from 'next/link';
import { COMPANY, LegalPage, OfficeLine, legalDate, legalLang, privacyInfo, recordsText } from '@/components/legal';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'سياسة الخصوصية | Privacy policy · وصّلي Wasly' };

const UPDATED = '2026-12-22';

/** What Wasly collects, why, who sees it and for how long. The periods come live from the dashboard. */
export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = await legalLang(searchParams);
  const info = await privacyInfo();
  const ar = lang === 'ar';
  const L = (a: React.ReactNode, e: React.ReactNode) => (ar ? a : e);
  const days = (n: number) => (ar ? `${n} يومًا` : `${n} days`);

  return (
    <LegalPage lang={lang} path="privacy" title={L('سياسة الخصوصية', 'Privacy policy') as string} updated={legalDate(lang, UPDATED)}>
      <section>
        <p>
          {L(
            <>وصّلي خدمة توصيل في طرابلس تديرها {COMPANY.ar} («نحن»). تشرح هذه الصفحة ما نجمعه عن التجار والسائقين والمستلمين، ولماذا، ومن يراه، وكم نحتفظ به، وكيف تطلب حذفه.</>,
            <>Wasly is a delivery service in Tripoli run by {COMPANY.en} (“we”). This page explains what we collect about sellers, drivers and recipients, why, who sees it, how long we keep it, and how to ask us to delete it.</>,
          )}
        </p>
        <p>{L('لا نبيع بياناتك، ولا نستعملها للإعلانات.', 'We don’t sell your data, and we don’t use it for advertising.')}</p>
      </section>

      <section>
        <h2>{L('ما نجمعه', 'What we collect')}</h2>
        <h3>{L('التجار', 'Sellers')}</h3>
        <ul>
          <li>{L('رقم الهاتف، ونرسل إليه رمز الدخول برسالة نصية.', 'Your phone number. We send your login code to it by SMS.')}</li>
          <li>{L('اسمك واسم متجرك أو صفحتك ونوع البيع ورابط الصفحة إن أضفته.', 'Your name, your shop or page name, how you sell, and your page link if you add it.')}</li>
          <li>{L('أماكن الاستلام: نقطة على الخريطة وتفاصيل للسائق.', 'Pickup places: a point on the map and details for the driver.')}</li>
          <li>{L('طلبات سحب رصيدك ووقت استلامها من المكتب.', 'Your withdrawal requests and when you collected them at the office.')}</li>
          <li>{L('طلباتك ومبالغها وصورها ومحادثاتها، ورسائلك إلى الدعم.', 'Your orders, their amounts, photos and chats, and your messages to support.')}</li>
        </ul>
        <h3>{L('السائقون', 'Drivers')}</h3>
        <ul>
          <li>{L('رقم الهاتف والاسم ونوع المركبة وطرازها ورقم لوحتها.', 'Your phone number, name, vehicle type, model and plate.')}</li>
          <li>{L('رقمك الوطني ورقم رخصتك، وصور البطاقة والرخصة والمركبة وأوراقها وصورة وجهك، نأخذها في المكتب عند التسجيل.', 'Your national ID number and licence number, and photos of your ID card, licence, vehicle and its papers and of your face, taken at the office when you register.')}</li>
          <li>{L('العقد الذي توقّعه وتوقيعك.', 'The contract you sign, and your signature.')}</li>
          <li>
            {L(
              'موقعك فقط وأنت «متاح للعمل» أو في توصيلة، لنعرض عليك الطلبات القريبة ويتابع التاجر والمستلم الطلب. نحتفظ بآخر موقع فقط ونكتب فوقه، ولا نحفظ سجلًا لتنقلاتك.',
              'Your location, only while you are “available for work” or on a delivery, to offer you nearby orders and let the seller and recipient follow the order. We keep only your last position and overwrite it; we keep no history of where you went.',
            )}
          </li>
          <li>{L('أرباحك والنقد الذي تحمله وما سلّمته للمكتب.', 'Your earnings, the cash you carry and what you hand in at the office.')}</li>
        </ul>
        <h3>{L('المستلمون (من يصلهم الطلب)', 'Recipients (who the order is for)')}</h3>
        <ul>
          <li>{L('اسمك ورقمك، يعطيهما لنا التاجر حين يطلب التوصيل.', 'Your name and number, which the seller gives us when they book the delivery.')}</li>
          <li>{L('موقع التسليم الذي تحدده على الرابط، أو العنوان الذي يكتبه التاجر.', 'The delivery point you drop on the link, or the address the seller writes.')}</li>
          <li>{L('محادثتك ورسائلك الصوتية مع السائق، وتقييمك وتعليقك على التوصيل.', 'Your chat and voice notes with the driver, and your rating and comment on the delivery.')}</li>
          <li>
            {L(
              <>أماكنك المحفوظة (مثل «البيت»)، فقط إن علّمت «احفظ موقعي»، وملاحظات السائقين عن الباب. تراها وتعدّلها وتمسحها كلها من صفحة <Link href="/places">مواقعي</Link>. [يؤكدها المحامي]</>,
              <>Your saved places (such as “Home”), only if you tick “save my place”, and drivers’ tips about the door. See, change or delete all of them on the <Link href="/places">My places</Link> page. [For the lawyer to confirm]</>,
            )}
          </li>
          <li>
            {L(
              'رسائل واتساب بيننا وبينك عن طلبك، حين تصلك رسائلنا عليه: ما ترسله لنا من موقع أو نص أو صوت، ووقت وصول الرسالة. تمر عبر شركة ميتا، مالكة واتساب. أرسل «إيقاف» لتصلك رسائل نصية فقط. [يؤكدها المحامي]',
              'WhatsApp messages between us about your order, when our messages reach you there: the location, text or voice you send us, and when a message arrived. They pass through Meta, which owns WhatsApp. Send “إيقاف” to get text messages only. [For the lawyer to confirm]',
            )}
          </li>
          <li>{L('رقم التحويل إن دفعت ثمن الطلب بتحويل مصرفي.', 'The transfer reference, if you pay for the order by bank transfer.')}</li>
        </ul>
        <h3>{L('الجميع', 'Everyone')}</h3>
        <ul>
          <li>{L('لغة التطبيق ورمز الإشعارات لجهازك، لنرسل لك الإشعارات.', 'Your app language and your device’s notification token, to send you notifications.')}</li>
          <li>{L('تقارير الأعطال من التطبيقات والمواقع. نمحو منها أرقام الهواتف والروابط السرية قبل حفظها.', 'Crash and error reports from the apps and sites. We strip phone numbers and secret links from them before saving.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('لماذا نستعملها', 'Why we use it')}</h2>
        <ul>
          <li>{L('لإيصال الطلبات: عرضها على السائقين، والتوجيه، والتواصل بين التاجر والسائق والمستلم.', 'To deliver orders: offering them to drivers, directions, and contact between seller, driver and recipient.')}</li>
          <li>{L('لتحصيل ثمن الطلبات وتحويله للتجار، ودفع أجور السائقين، وحفظ الحسابات.', 'To collect order payments and pass them to sellers, pay drivers, and keep the accounts.')}</li>
          <li>{L('للتحقق من هوية السائقين قبل أن يعملوا، ولسلامة الطرود.', 'To check drivers’ identity before they work, and to keep parcels safe.')}</li>
          <li>{L('للرد على الدعم والشكاوى والمطالبات، ومنع الاحتيال.', 'To answer support requests, complaints and claims, and to prevent fraud.')}</li>
          <li>{L('لإصلاح الأعطال وتحسين الخدمة.', 'To fix faults and improve the service.')}</li>
          <li>{L('لأن القانون يطلب منا حفظ بعض السجلات.', 'Because the law requires us to keep some records.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('من يرى ماذا', 'Who sees what')}</h2>
        <ul>
          <li>{L('السائق يرى اسم المستلم ورقمه وموقعه، ومكان الاستلام، أثناء التوصيلة فقط.', 'The driver sees the recipient’s name, number and location, and the pickup place, during the delivery only.')}</li>
          <li>{L('المكان المحفوظ: التاجر يرى اسم المنطقة فقط، والسائق الذي يوصّل طلبك يرى المكان وملاحظات الباب.', 'A saved place: the seller sees the area name only; the driver delivering your order sees the place and the door tips.')}</li>
          <li>{L('التاجر والمستلم يريان اسم السائق ومركبته وموقعه أثناء التوصيلة.', 'The seller and the recipient see the driver’s name, vehicle and location during the delivery.')}</li>
          <li>{L('موظفو المكتب يرون ما يحتاجه عملهم فقط، حسب دور كل منهم، وكل تغيير يقومون به مسجّل.', 'Office staff see only what their job needs, by role, and every change they make is logged.')}</li>
        </ul>
        <p>{L('نستعين بهذه الجهات لتشغيل الخدمة، وتصلها البيانات اللازمة لعملها فقط:', 'We use these providers to run the service, and they receive only what their part needs:')}</p>
        <ul>
          <li>{L('رسالة (Resala) لإرسال الرسائل النصية: رقم الهاتف ونص الرسالة.', 'Resala, to send text messages: the phone number and the message.')}</li>
          <li>{L('خدمة الإشعارات في Expo وGoogle وApple: رمز جهازك ونص الإشعار.', 'The notification services of Expo, Google and Apple: your device token and the notification text.')}</li>
          <li>{L('خرائط Google في التطبيقات، ومزوّد صور الخرائط في صفحات الويب: المنطقة المعروضة على الخريطة.', 'Google Maps in the apps, and a map tile provider on the web pages: the area shown on the map.')}</li>
          <li>{L('شركة استضافة الخوادم التي تعمل عليها الخدمة، وخدمة تخزين النسخ الاحتياطية إن فُعّلت.', 'The server hosting company the service runs on, and the backup storage service, if switched on.')}</li>
        </ul>
        <p>{L('لا نعطي بياناتك لغيرهم، إلا في هذه الحالات:', 'We give your data to no one else, except:')}</p>
        <ul>
          <li>{L('إذا طلبتها جهة قضائية أو أمنية ليبية بطلب رسمي.', 'When a Libyan judicial or security authority asks for it by official request.')}</li>
          <li>
            {L(
              'لحماية حقوقنا أمام القضاء أو جهات التحصيل، ومنها: بيانات السائق وكشف حسابه والعقد الموقّع والتنبيهات المرسلة إليه، إذا لم يسدّد أمانة التحصيل التي في يده.',
              'To protect our rights in court or with a collection body. This includes a driver’s details, statement, signed contract and the notices sent to them, if they do not pay back the cash they collected for us.',
            )}
          </li>
        </ul>
      </section>

      <section>
        <h2>{L('كم نحتفظ بها', 'How long we keep it')}</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">{L('البيانات', 'Data')}</th>
              <th scope="col">{L('المدة', 'How long')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{L('المحادثات والرسائل الصوتية', 'Chats and voice notes')}</td>
              <td>{L(`${days(info.chatDays)} بعد انتهاء الطلب`, `${days(info.chatDays)} after the order ends`)}</td>
            </tr>
            <tr>
              <td>{L('صور الطرد والاستلام والتسليم والإرجاع', 'Parcel, pickup, delivery and return photos')}</td>
              <td>{L(`${days(info.mediaDays)} بعد انتهاء الطلب`, `${days(info.mediaDays)} after the order ends`)}</td>
            </tr>
            <tr>
              <td>{L('اسم المستلم ورقمه وعنوانه وتعليقه', 'The recipient’s name, number, address and comment')}</td>
              <td>{L(`${days(info.recipientDays)} بعد انتهاء الطلب`, `${days(info.recipientDays)} after the order ends`)}</td>
            </tr>
            <tr>
              <td>{L('الأماكن المحفوظة', 'Saved places')}</td>
              <td>{L('حتى تمسحها، أو بعد 12 شهرًا بلا استعمال', 'Until you delete them, or after 12 months without use')}</td>
            </tr>
            <tr>
              <td>{L('حساب التاجر أو السائق وأوراق السائق', 'A seller’s or driver’s account, and a driver’s papers')}</td>
              <td>{L('حتى يُحذف الحساب', 'Until the account is deleted')}</td>
            </tr>
            <tr>
              <td>{L('من انضم برمز دعوة: شكل مشفّر من رقم الهاتف لا يمكن قراءته [يؤكدها المحامي]', 'If you joined with an invite code: a scrambled form of the phone number that nobody can read [For the lawyer to confirm]')}</td>
              <td>{L('يبقى بعد حذف الحساب، حتى لا تُدفع المكافأة مرتين للرقم نفسه', 'Stays after the account is deleted, so the reward isn’t paid twice for one number')}</td>
            </tr>
            <tr>
              <td>{L('الطلبات وسجلات المال والعقود الموقّعة', 'Orders, money records and signed contracts')}</td>
              <td>
                {L(
                  `${recordsText(info.legal, 'ar')}، أو أكثر إن فرض القانون ذلك أو كان هناك نزاع أو مبلغ غير مسدّد`,
                  `${recordsText(info.legal, 'en')}, or longer if the law requires it or there is a dispute or an unpaid amount`,
                )}
              </td>
            </tr>
            <tr>
              <td>{L('تقارير الأعطال', 'Error reports')}</td>
              <td>{days(30)}</td>
            </tr>
            <tr>
              <td>{L('النسخ الاحتياطية', 'Backups')}</td>
              <td>{L('14 يومًا على الخادم، و60 يومًا في النسخة الخارجية', '14 days on the server, and 60 days in the off-site copy')}</td>
            </tr>
          </tbody>
        </table>
        <p className="small muted">
          {L(
            'الطلب الذي عليه شكوى مفتوحة نحتفظ به كاملًا حتى تُحل. الحذف تلقائي ويومي.',
            'An order with an open complaint is kept in full until it is resolved. Erasing is automatic and runs daily.',
          )}
        </p>
      </section>

      <section>
        <h2>{L('حقوقك', 'Your rights')}</h2>
        <ul>
          <li>{L('أن تعرف ما نحتفظ به عنك وتحصل على نسخة منه.', 'To know what we hold about you and get a copy.')}</li>
          <li>{L('أن تصحّح ما هو خطأ.', 'To correct what is wrong.')}</li>
          <li>
            {L(
              <>أن تحذف حسابك. <Link href={`/delete-account?lang=${lang}`}>كيف تحذف حسابك</Link>. حذف الحساب لا يُسقط أي مبلغ مستحق عليك، ولا يوقف المطالبة به أو تحصيله، ونحتفظ بما يلزم لذلك.</>,
              <>To delete your account. <Link href={`/delete-account?lang=${lang}`}>How to delete your account</Link>. Deleting your account does not cancel any amount you owe, nor stop us claiming or collecting it, and we keep what that needs.</>,
            )}
          </li>
          <li>{L('المستلم الذي يريد محو بياناته قبل المدة أعلاه يراسلنا من «المساعدة» في صفحة التتبع أو يتصل بالمكتب.', 'A recipient who wants their details erased sooner than the period above can write to us from Help on the tracking page, or call the office.')}</li>
        </ul>
      </section>

      <section>
        <h2>{L('حماية البيانات', 'Keeping it safe')}</h2>
        <p>
          {L(
            'الاتصال بالخدمة مشفّر. الصور تُفتح بروابط موقّعة تنتهي صلاحيتها. نأخذ نسخة احتياطية يومية ونختبر استعادتها كل أسبوع.',
            'Connections to the service are encrypted. Photos open through signed links that expire. We back up daily and test restoring the backup every week.',
          )}
        </p>
      </section>

      <section>
        <h2>{L('الأطفال', 'Children')}</h2>
        <p>{L('حسابات التجار والسائقين لمن عمره 18 سنة أو أكثر.', 'Seller and driver accounts are for people aged 18 or over.')}</p>
      </section>

      <section>
        <h2>{L('التغييرات وطريقة التواصل', 'Changes and contact')}</h2>
        <p>{L('إن غيّرنا هذه السياسة نخبرك في التطبيق قبل أن تسري.', 'If we change this policy, we tell you in the app before it applies.')}</p>
        <p>
          {L('للأسئلة: «المساعدة» في التطبيق، أو مكتبنا', 'Questions: Help in the app, or our office')}
          <OfficeLine office={info.office} lang={lang} />.
        </p>
      </section>
    </LegalPage>
  );
}
