import type { Metadata } from 'next';
import Link from 'next/link';
import type { SiteInfo } from '@wasly/shared';
import { Mark } from '@/components/brand';
import { COMPANY } from '@/components/legal';
import { HowTabs, type HowTab } from '@/components/site/how-tabs';
import { LeadForm } from '@/components/site/lead-form';
import { PriceChecker } from '@/components/site/price-checker';
import { TrackLookup } from '@/components/site/track-lookup';
import { apiFetch } from '@/lib/api';
import { SHOW_PROTOTYPES } from '@/lib/proto';
import './site.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ lang?: string }> }): Promise<Metadata> {
  const ar = (await searchParams).lang !== 'en';
  return ar
    ? { title: 'وصّلي | توصيل فوري في طرابلس للتجار', description: 'وصّلي يستلم من متجرك ويوصّل لزبونك في طرابلس ويجمع الفلوس. زبونك يتابع طلبه في صفحة باسم متجرك.' }
    : { title: 'Wasly | Instant delivery in Tripoli for shops', description: 'Wasly picks up from your shop, delivers to your customer in Tripoli and collects the money. Your customer follows the order on a page with your shop’s name.' };
}

async function siteInfo(): Promise<SiteInfo | null> {
  try {
    const res = await apiFetch('public/site');
    return res.ok ? ((await res.json()) as SiteInfo) : null;
  } catch {
    return null;
  }
}

const wa = (n: string) => `https://wa.me/${n.replace(/\D/g, '').replace(/^0/, '218')}`;

/** wasl.com.ly: one calm page built around "your customer sees your shop's name". */
export default async function Home({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const ar = (await searchParams).lang !== 'en';
  const L = <T,>(a: T, e: T) => (ar ? a : e);
  const info = await siteInfo();
  const s = info?.settings;
  const office = info?.office;
  const digits = L(['١', '٢', '٣', '٤'], ['1', '2', '3', '4']);
  const q = ar ? '' : '?lang=en';

  const tabs: HowTab[] = [
    {
      key: 'seller',
      label: L('أنا تاجر', 'I sell'),
      steps: [
        [L('الصق رسالة الزبون', 'Paste the customer’s message'), L('نقرأ منها الاسم والرقم والمنطقة والمبلغ، وأنت تراجع وتأكد.', 'We read the name, number, area and amount from it; you check and confirm.')],
        [L('زبونك يحدد موقعه', 'Your customer drops a pin'), L('إذا ما عندك العنوان، نرسل له رابط يضع فيه الدبوس ويسجّل ملاحظة صوتية للسائق.', 'No address? We text them a link to drop a pin and leave a voice note for the driver.')],
        [L('سائق يوصّل، وفلوسك في رصيدك', 'A driver delivers; the money joins your balance'), L('أقرب سائق يستلم من محلك ويوصّل ويجمع. أول ما يأكد التسليم، القيمة في رصيدك، وتسحبها من المكتب.', 'The nearest driver picks up, delivers and collects. Once delivery is confirmed it is in your balance, to withdraw at the office.')],
      ],
      extras: [L('سعر ثابت قبل الطلب', 'Fixed price before you order'), L('صورة عند الاستلام والتسليم', 'Photos at pickup and delivery'), L('محادثة مع السائق', 'Chat with the driver'), L('اسحب فلوسك بعد التسليم', 'Withdraw after delivery')],
    },
    {
      key: 'driver',
      label: L('أنا سائق', 'I drive'),
      steps: [
        [L('حمّل التطبيق وسجّل', 'Get the app and sign up'), L('رقمك واسمك ونوع مركبتك. نتصل بك لموعد في المكتب.', 'Your number, name and vehicle. We call you for an office appointment.')],
        [L('زور المكتب', 'Visit the office'), L('نتحقق من أوراقك ونوقّع العقد، ويتفعّل حسابك.', 'We check your papers, sign the contract and turn your account on.')],
        [L('شغّل واستلم', 'Go online and earn'), L('تجيك طلبات قريبة منك مع ربحك قبل ما تقبل. زر واحد لكل خطوة.', 'Nearby orders come with your earnings shown before you accept. One button per step.')],
      ],
      extras: [L('الرفض مجاني', 'Declining is free'), L('ربحك قبل ما تقبل', 'Earnings before you accept'), L('Google Maps أو Waze', 'Google Maps or Waze'), L('النقد يُسلّم بإيصال', 'Cash handed in with a receipt')],
    },
    {
      key: 'recipient',
      label: L('أنا أنتظر طلب', 'I’m expecting a parcel'),
      steps: [
        [L('افتح الرابط', 'Open the link'), L('وصلك رابط من المتجر. ما تحتاج تطبيق ولا تسجيل.', 'The shop sent you a link. No app, no sign-up.')],
        [L('حدّد موقعك', 'Drop your pin'), L('استخدم موقعك أو حرّك الدبوس، وسجّل ملاحظة صوتية للسائق.', 'Use your location or move the pin, and leave a voice note for the driver.')],
        [L('جهّز المبلغ', 'Have the amount ready'), L('تشوف المبلغ واسم السائق وموقعه وهو جاي إليك.', 'See the amount, the driver’s name and where they are on the way.')],
      ],
      extras: [L('صفحة باسم المتجر', 'A page in the shop’s name'), L('اتصل بالسائق', 'Call the driver'), L('قيّم التوصيل', 'Rate the delivery'), L('تفاصيل التحويل للنسخ', 'Transfer details to copy')],
    },
  ];

  const faqs: [string, string][] = [
    [L('كم سعر التوصيل؟', 'How much is delivery?'), L('سعر ثابت حسب منطقة الاستلام ومنطقة التوصيل ونوع المركبة، يظهر في التطبيق قبل ما تأكد الطلب.', 'A fixed price by pickup zone, drop-off zone and vehicle, shown in the app before you confirm.')],
    [L('متى أقدر أسحب فلوسي؟', 'When can I withdraw my money?'), L('أول ما يأكد السائق التسليم، القيمة تنضاف لرصيدك في التطبيق. اضغط «اسحب فلوسي»، ونرسل لك رسالة لما يكون المبلغ جاهز، وتستلمه نقدًا من المكتب بدون رسوم.', 'Once the driver confirms delivery, the value joins your balance in the app. Press “Withdraw my money”; we text you when it is ready and you collect it in cash at the office, free.')],
    [L('شن يصير لو الزبون ما ردّ؟', 'What if the customer doesn’t answer?'), L('السائق يتصل به من التطبيق وينتظر، وإذا ما ردّ يرجّع الطرد لمحلك مع رسوم الإرجاع الظاهرة في التطبيق.', 'The driver calls from the app and waits; if there is no answer the parcel comes back to you, with the return fee shown in the app.')],
    [L('هل الزبون يحتاج التطبيق؟', 'Does my customer need the app?'), L('لا. يوصله رابط يفتحه من أي هاتف، يحدد فيه موقعه ويتابع طلبه.', 'No. They get a link that opens on any phone, to drop a pin and follow the order.')],
    [L('وين تشتغلوا؟', 'Where do you deliver?'), L('داخل طرابلس الكبرى الآن.', 'Within greater Tripoli for now.')],
    [L('كيف أصير سائق؟', 'How do I become a driver?'), L('حمّل تطبيق السائقين وسجّل، أو اترك رقمك في الأسفل، ثم زور المكتب بأوراقك ووقّع العقد.', 'Get the driver app and sign up, or leave your number below, then visit the office with your papers and sign the contract.')],
  ];

  const store = (url: string | undefined, label: string, dark = false) =>
    url ? (
      <a className={dark ? 'site-btn accent' : 'site-btn outline-light'} href={url} target="_blank" rel="noreferrer">
        {label}
      </a>
    ) : (
      <span className="site-btn soon" aria-disabled="true">
        {label} · {L('قريبًا', 'soon')}
      </span>
    );

  return (
    <main className="site" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'} id="top">
      <header className="site-head">
        <div className="wrap">
          <Link href={`/${q}`} className="logo">
            <Mark size={34} />
            <span>{L('وصّلي', 'Wasly')}</span>
          </Link>
          <nav aria-label={L('أقسام الصفحة', 'Page sections')}>
            <a href="#how">{L('كيف يعمل', 'How it works')}</a>
            <a href="#money">{L('فلوسك', 'Your money')}</a>
            <a href="#prices">{L('الأسعار', 'Prices')}</a>
            <a href="#drivers">{L('للسائقين', 'Drivers')}</a>
            <a href="#track">{L('تتبّع طلب', 'Track')}</a>
            <a href="#faq">{L('أسئلة', 'FAQ')}</a>
          </nav>
          <div className="head-actions">
            <Link href={ar ? '/?lang=en' : '/'} hrefLang={ar ? 'en' : 'ar'} lang={ar ? 'en' : 'ar'}>
              {ar ? 'English' : 'العربية'}
            </Link>
            <a href="#join" className="site-btn accent sm">{L('سجّل متجرك', 'Join as a shop')}</a>
          </div>
        </div>
      </header>

      <section className="hero-sec">
        <div className="wrap hero-grid">
          <div className="site-stack">
            <h1>
              {L('متجرك يوصل لزبونه', 'Your shop reaches its customer')}
              <br />
              {L('في نفس الساعة، ', 'within the hour, ')}
              <span className="brand">{L('باسمك أنت', 'in your name')}</span>
            </h1>
            <p className="lead">
              {L(
                'محل أو صفحة فيسبوك وإنستغرام؟ أنت تبيع، ووصّلي يستلم من عندك، يوصّل في طرابلس، ويجمع الفلوس. أول ما يتسلّم الطلب، فلوسك في رصيدك وتستلمها من المكتب. وزبونك يتابع طلبه في صفحة تحمل اسم متجرك.',
                'A shop or a Facebook or Instagram page? You sell; Wasly picks up from you, delivers in Tripoli and collects the money. Once the order is delivered the money is in your balance, to collect at the office. And your customer follows the order on a page with your shop’s name.',
              )}
            </p>
            <div className="site-actions">
              <a href="#join" className="site-btn dark lg">{L('سجّل متجرك مجانًا', 'Join free')}</a>
              <a href="#prices" className="site-btn outline lg">{L('شوف الأسعار', 'See prices')}</a>
            </div>
          </div>
          <figure className="phone-wrap">
            <div className="phone" aria-label={L('مثال لصفحة التتبع', 'Example tracking page')}>
              <div className="shop">
                <span className="avatar" aria-hidden="true">{L('ل', 'L')}</span>
                <div>
                  <strong>{L('بوتيك لينا', 'Lina Boutique')}</strong>
                  <span>{L('طلبك من متجرنا', 'Your order from our shop')}</span>
                </div>
              </div>
              <div className="phone-hero">
                <strong>{L('طلبك في الطريق إليك', 'Your order is on its way')}</strong>
                <span>{L('يصل خلال 12 دقيقة تقريبًا', 'Arriving in about 12 minutes')}</span>
                <div className="bar"><i /></div>
              </div>
              <div className="pay">
                <span>{L('جهّز المبلغ', 'Have ready')}</span>
                <strong>{L('110 د.ل', '110 LYD')}</strong>
              </div>
              <div className="phone-btns">
                <span className="call">{L('اتصل بالسائق', 'Call the driver')}</span>
                <span>{L('راسله', 'Message')}</span>
              </div>
            </div>
            <figcaption>{L('مثال لما يشوفه زبونك', 'An example of what your customer sees')}</figcaption>
          </figure>
        </div>
      </section>

      <section id="how" className="sec white">
        <div className="wrap site-stack gap-lg">
          <h2>{L('كيف يعمل وصّلي؟', 'How Wasly works')}</h2>
          <HowTabs tabs={tabs} digits={digits} />
        </div>
      </section>

      <section className="sec">
        <div className="wrap site-stack gap-lg">
          <div className="intro">
            <h2>{L('كل اللي يحتاجه تاجر طرابلس', 'Everything a Tripoli seller needs')}</h2>
            <p>{L('مصمم على طريقة البيع هنا: الطلبات من الواتساب، والعنوان «قرب الجامع»، والدفع نقدًا.', 'Built for how selling works here: orders over WhatsApp, addresses like “near the mosque”, and cash payment.')}</p>
          </div>
          <div className="site-grid three">
            {[
              [L('من رسالة الزبون مباشرة', 'Straight from the customer’s message'), L('الصق رسالة الواتساب في التطبيق، نقرأ الاسم والرقم والمنطقة والمبلغ.', 'Paste the WhatsApp message into the app; we read the name, number, area and amount.')],
              [L('الزبون يحدد موقعه', 'The customer drops a pin'), L('رابط يضع فيه الدبوس ويسجّل ملاحظة صوتية للسائق.', 'A link to drop a pin and leave a voice note for the driver.')],
              [L('باسم متجرك', 'In your shop’s name'), L('صفحة التتبع ورسائل الزبون تحمل اسم متجرك، مش اسمنا.', 'The tracking page and the customer’s messages carry your shop’s name, not ours.')],
              [L('صور في كل خطوة', 'Photos at every step'), L('السائق يصوّر الطرد عند الاستلام والتسليم وأي محاولة أو إرجاع.', 'The driver photographs the parcel at pickup, delivery and any attempt or return.')],
              [L('رمز للطلبات الغالية', 'A code for valuable orders'), L('الطلب الغالي يتسلّم برمز من 4 أرقام يوصل لزبونك.', 'Valuable orders are handed over with a 4-digit code sent to your customer.')],
              [L('أي حجم، أي مركبة', 'Any size, any vehicle'), L('من ظرف على دراجة إلى ثلاجة على شاحنة. التطبيق يقترح المركبة.', 'From an envelope on a motorbike to a fridge on a truck. The app suggests the vehicle.')],
            ].map(([t, b]) => (
              <div key={t} className="site-card">
                <strong className="t">{t}</strong>
                <span className="muted">{b}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="money" className="sec white">
        <div className="wrap split">
          <div className="site-stack gap-lg grow">
            <h2>{L('فلوسك جاهزة أول ما يتسلّم الطلب', 'Your money is ready once the order is delivered')}</h2>
            <ol className="money-steps">
              <li>
                <span className="dot">{digits[0]}</span>
                <div>
                  <strong>{L('السائق يسلّم ويجمع', 'The driver delivers and collects')}</strong>
                  <p>{L('يعدّ النقود قدام زبونك، ويأكد التسليم في التطبيق بصورة.', 'Counts the cash in front of your customer and confirms delivery in the app with a photo.')}</p>
                </div>
              </li>
              <li>
                <span className="dot">{digits[1]}</span>
                <div>
                  <strong>{L('تنضاف لرصيدك فورًا', 'It joins your balance at once')}</strong>
                  <p>{L('قيمة البضاعة بعد خصم التوصيل إن كان عليك، مع كشف لكل طلب.', 'The goods’ value, minus delivery if you pay it, with a statement for every order.')}</p>
                </div>
              </li>
              <li>
                <span className="dot on">{digits[2]}</span>
                <div>
                  <strong>{L('اسحب واستلم من المكتب', 'Withdraw and collect at the office')}</strong>
                  <p>{L('من التطبيق: «اسحب فلوسي». نجهّز لك المبلغ ونرسل لك رسالة، وتستلمه نقدًا من مكتبنا بإيصال. بدون رسوم.', 'In the app: “Withdraw my money”. We prepare it and text you, and you collect it in cash at our office with a receipt. No fee.')}</p>
                </div>
              </li>
            </ol>
            <p className="muted small">{L('النقود اللي مع السائق يسلّمها لمكتبنا خلال 48 ساعة. هذا شغلنا، مش شغلك.', 'Drivers hand the cash to our office within 48 hours. That’s our job, not yours.')}</p>
          </div>
          <div className="site-stack grow-sm">
            <div className="dark-card">
              <strong className="accent-text">{L('اسحب فلوسي', 'Withdraw my money')}</strong>
              <div className="bal">
                <span>{L('رصيدك الآن', 'Your balance')}</span>
                <strong>{L('640 د.ل', '640 LYD')}</strong>
              </div>
              <span className="fake-btn">{L('اسحب 640 د.ل', 'Withdraw 640 LYD')}</span>
              <span className="muted-dark small">
                {L('مثال. تجيك رسالة لما يكون المبلغ جاهز', 'Example. We text you when it is ready')}
                {office?.address ? L(`، وتستلمه من المكتب: ${office.address}.`, `; collect it at the office: ${office.address}.`) : L('، وتستلمه من المكتب.', ', and you collect it at the office.')}
              </span>
            </div>
            <div className="site-card outline">
              <strong className="t">{L('كشف حساب واضح', 'A clear statement')}</strong>
              <span className="muted">{L('كل طلب ورسومه وكل سحب في التطبيق، بالتاريخ والإيصال.', 'Every order, its fees and every withdrawal in the app, with dates and receipts.')}</span>
            </div>
          </div>
        </div>
      </section>

      <section id="prices" className="sec">
        <div className="wrap split center">
          <div className="site-stack grow-sm">
            <h2>{L('سعر ثابت لكل منطقة', 'A fixed price per zone')}</h2>
            <p className="lead">{L('اختار من وين وإلى وين ونوع المركبة، وتشوف السعر قبل ما تطلب. نفس السعر اللي يطلعلك في التطبيق.', 'Pick from, to and the vehicle and see the price before you order. The same price the app shows you.')}</p>
          </div>
          <div className="grow">
            {info?.showPrices && info.zones.length > 1 ? (
              <PriceChecker zones={info.zones} ar={ar} />
            ) : (
              <div className="site-card price-box soon-box">
                <strong className="t">{L('الأسعار قريبًا', 'Prices coming soon')}</strong>
                <span className="muted">{L('ننشر أسعار المناطق هنا قبل الإطلاق. اترك رقمك ونرسلها لك.', 'We publish zone prices here before launch. Leave your number and we will send them to you.')}</span>
                <a href="#join" className="site-btn dark">{L('اتصلوا بي', 'Call me')}</a>
              </div>
            )}
          </div>
        </div>
      </section>

      <section id="drivers" className="sec white">
        <div className="wrap site-stack gap-lg">
          <div className="split end">
            <div className="intro">
              <h2>{L('اشتغل وقت ما تبي، واكسب من كل توصيلة', 'Work when you like, earn on every delivery')}</h2>
              <p>{L('بدراجة أو سيارة أو فان أو شاحنة. تشوف ربحك قبل ما تقبل، والرفض مجاني.', 'Motorbike, car, van or truck. See your earnings before you accept; declining is free.')}</p>
            </div>
            <div className="site-actions">
              {store(s?.driverAndroidUrl, 'Google Play', true)}
              {store(s?.driverIosUrl, 'App Store', true)}
            </div>
          </div>
          <div className="site-grid four">
            {[
              [L('سجّل في التطبيق', 'Sign up in the app'), L('رقمك واسمك ونوع مركبتك.', 'Your number, name and vehicle.')],
              [L('نتصل بيك', 'We call you'), L('نحدد معاك موعد في المكتب.', 'We set an office appointment with you.')],
              [L('زور المكتب ووقّع', 'Visit and sign'), L('نتحقق من أوراقك ومركبتك ونوقّع العقد.', 'We check your papers and vehicle and sign the contract.')],
              [L('شغّل واستلم', 'Go online'), L('والطلبات القريبة منك تجيك أولًا.', 'Orders near you come to you first.')],
            ].map(([t, b], i) => (
              <div key={t} className={i === 3 ? 'site-step lime' : 'site-step'}>
                <span className="num">{digits[i]}</span>
                <strong>{t}</strong>
                <p>{b}</p>
              </div>
            ))}
          </div>
          <div className="site-grid three">
            {(ar ? s?.driverBonusAr : s?.driverBonusEn) ? (
              <div className="dark-card">
                <strong className="accent-text">{L('مكافآت الإطلاق', 'Launch bonus')}</strong>
                <span className="muted-dark">{ar ? s?.driverBonusAr : s?.driverBonusEn}</span>
              </div>
            ) : null}
            <div className="site-card outline-dark">
              <strong className="t">{L('قواعد واضحة', 'Clear rules')}</strong>
              <span className="muted">{L('النقد أمانة: تسلّمه للمكتب خلال 48 ساعة بإيصال. وكل خطوة في التطبيق بزر واحد.', 'Cash is held in trust: hand it to the office within 48 hours, against a receipt. Every step is one button in the app.')}</span>
            </div>
            <div className="site-card soft">
              <strong className="t">{L('أحضر معك للمكتب', 'Bring to the office')}</strong>
              <span>{L('البطاقة أو الجواز، والرخصة، والمركبة مع أوراقها.', 'Your ID card or passport, your licence, and the vehicle with its papers.')}</span>
              {office?.address ? <span><strong>{L('العنوان: ', 'Address: ')}</strong>{office.address}</span> : null}
              {office?.hours ? <span><strong>{L('الأوقات: ', 'Hours: ')}</strong>{office.hours}</span> : null}
              {office?.mapUrl ? <a href={office.mapUrl} target="_blank" rel="noreferrer">{L('افتح الخريطة', 'Open the map')}</a> : null}
            </div>
          </div>
        </div>
      </section>

      <section id="track" className="sec">
        <div className="wrap site-grid two">
          <TrackLookup ar={ar} />
          <div className="site-card dashed">
            <span className="tag">{L('قريبًا', 'Coming soon')}</span>
            <h2 className="h-sm">{L('اطلب من الكمبيوتر', 'Order from your computer')}</h2>
            <span className="muted">{L('للمحلات الكبيرة: لوحة للتاجر على الويب، رفع عشرات الطلبات من ملف Excel، وتنزيل كشف الحساب.', 'For bigger shops: a seller dashboard on the web, dozens of orders uploaded from an Excel file, and statement downloads.')}</span>
          </div>
        </div>
      </section>

      <section id="join" className="sec night">
        <div className="wrap split center">
          <div className="site-stack grow-sm">
            <h2>{L('نتصل بيك ونجهّزك', 'We call you and set you up')}</h2>
            <p className="lead light">{L('تاجر أو سائق؟ اترك رقمك، وفريقنا يتصل بك في نفس اليوم.', 'A seller or a driver? Leave your number and our team calls you the same day.')}</p>
            <p className="small light">{L('تطبيق التجار:', 'Seller app:')}</p>
            <div className="site-actions">
              {store(s?.sellerAndroidUrl, 'Google Play', true)}
              {store(s?.sellerIosUrl, 'App Store')}
            </div>
          </div>
          <div className="grow">
            <LeadForm ar={ar} />
          </div>
        </div>
      </section>

      <section id="faq" className="sec white">
        <div className="wrap narrow site-stack">
          <h2>{L('أسئلة متكررة', 'Questions')}</h2>
          {faqs.map(([qq, a], i) => (
            <details key={qq} className="faq" open={i === 0}>
              <summary>{qq}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      {SHOW_PROTOTYPES ? (
        <section className="sec">
          <div className="wrap site-actions">
            <Link href="/p/WS-4830">{L('نموذج: حدّد موقعك', 'Prototype: drop a pin')}</Link>
            <Link href="/t/WS-4830">{L('نموذج: تتبّع طلبك', 'Prototype: track')}</Link>
          </div>
        </section>
      ) : null}

      <footer className="site-foot">
        <div className="wrap split">
          <div className="site-stack tight">
            <strong className="t">{L('وصّلي', 'Wasly')}</strong>
            <span>{L(`تطبيق من ${COMPANY.ar} · طرابلس`, `An app by ${COMPANY.en} · Tripoli`)}</span>
            {s?.supportWhatsapp ? (
              <span>
                {L('واتساب الدعم: ', 'Support on WhatsApp: ')}
                <a href={wa(s.supportWhatsapp)} dir="ltr" target="_blank" rel="noreferrer">{s.supportWhatsapp}</a>
              </span>
            ) : null}
            {office?.address ? <span>{L('المكتب: ', 'Office: ')}{office.address}{office.hours ? ` · ${office.hours}` : ''}</span> : null}
          </div>
          <nav aria-label={L('روابط', 'Links')} className="foot-links">
            <Link href={`/privacy${ar ? '' : '?lang=en'}`}>{L('سياسة الخصوصية', 'Privacy policy')}</Link>
            <Link href={`/terms${ar ? '' : '?lang=en'}`}>{L('الشروط', 'Terms')}</Link>
            <Link href={`/delete-account${ar ? '' : '?lang=en'}`}>{L('حذف الحساب', 'Delete account')}</Link>
          </nav>
        </div>
      </footer>
    </main>
  );
}
