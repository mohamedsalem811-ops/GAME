# Store listings: drafts for the pilot

Two apps, each in Google Play (internal testing first) and the App Store (TestFlight first).
Company: **Salford Libya Group** (مجموعة سالفورد ليبيا). Support: the office phone from the
dashboard (Settings → Office). Privacy policy: `https://wasl.com.ly/privacy`. Account deletion:
`https://wasl.com.ly/delete-account`. Until the lawyer has read the drafts, they show a "draft" note.

Character limits: Play title 30, short description 80, full 4000. App Store name 30, subtitle 30,
keywords 100 (comma separated, no spaces needed).

## Seller app — Wasly (`ly.com.wasl.seller`)

| | العربية | English |
|---|---|---|
| Title | وصّلي: توصيل فوري في طرابلس | Wasly: Delivery in Tripoli |
| Subtitle (iOS) | سائق لطلبك خلال دقائق | A driver in minutes |
| Short description | اطلب سائقًا لتوصيل طرودك في طرابلس، بسعر واضح، وتابع الطلب حتى يصل. | Send parcels across Tripoli: clear price, a nearby driver, live tracking to the door. |
| Keywords (iOS) | توصيل,طرابلس,ليبيا,طرود,متجر,شحن,سائق,دفع عند الاستلام | delivery,Tripoli,Libya,courier,parcel,shop,cash on delivery,driver |

**Full description (العربية)**

وصّلي يوصل طرود متجرك داخل طرابلس في نفس اليوم.

• حدد مكان الاستلام والتسليم، وشاهد السعر قبل أن تطلب.
• أقرب سائق متاح يقبل الطلب خلال دقائق.
• تابع السائق على الخريطة، ويصل للمستلم رابط يتابع منه أيضًا.
• تحدث مع السائق برسائل مكتوبة أو صوتية أو صور.
• الدفع عند الاستلام: يجمع السائق ثمن البضاعة، وبعد التسليم تدخل القيمة رصيدك. اضغط «اسحب فلوسي» واستلمها نقدًا من المكتب بدون رسوم. أو تحويل مصرفي.
• كل طلباتك وأموالك في مكان واحد، مع كشف حساب واضح.

للتجار وأصحاب المتاجر الإلكترونية والمحلات في طرابلس.

**Full description (English)**

Wasly delivers your shop's parcels across Tripoli the same day.

• Set the pickup and drop-off and see the price before you order.
• The nearest available driver accepts within minutes.
• Follow the driver on the map; the recipient gets a link to follow too.
• Chat with the driver by text, voice note or photo.
• Cash on delivery: the driver collects for your goods and, once delivered, it joins your balance. Press “Withdraw my money” and collect it in cash at the office, free. Or bank transfer.
• All your orders and money in one place, with a clear statement.

For online sellers and shops in Tripoli.

## Driver app — Wasly Driver (`ly.com.wasl.driver`)

| | العربية | English |
|---|---|---|
| Title | وصّلي سائق | Wasly Driver: Deliver & Earn |
| Subtitle (iOS) | وصّل الطلبات واكسب | Deliver orders and earn |
| Short description | اشتغل بوقتك: استقبل طلبات توصيل قريبة منك في طرابلس واكسب من كل توصيلة. | Work your own hours: take nearby delivery jobs in Tripoli and earn on every one. |
| Keywords (iOS) | سائق,توصيل,طرابلس,عمل,دخل,دراجة,مندوب | driver,delivery,Tripoli,courier,earn,motorbike,job |

**Full description (العربية)**

وصّلي سائق للسائقين المسجلين مع وصّلي في طرابلس.

• اتصل متى شئت، وتصلك الطلبات القريبة منك.
• ترى المسافة وما ستكسبه قبل القبول.
• خريطة للاستلام والتسليم، ومحادثة مع التاجر والمستلم.
• صوّر الطرد عند الاستلام والتسليم لحمايتك.
• تابع أرباحك والنقد الذي معك وموعد تسويته.

التسجيل يتم في مكتب وصّلي بعد مراجعة الوثائق.

**Full description (English)**

Wasly Driver is for drivers registered with Wasly in Tripoli.

• Go online when you want; nearby orders come to you.
• See the distance and what you earn before accepting.
• Maps for pickup and drop-off, and chat with the seller and recipient.
• Photograph the parcel at pickup and delivery, for your protection.
• Track your earnings, the cash you hold and when it is due.

Registration is done at the Wasly office after checking your documents.

## Google Play: Data safety (both apps unless marked)

Collected, not shared with third parties except the SMS and map providers that run the service;
encrypted in transit; users can ask for deletion (`/delete-account` or in the app).

| Data | Why | Notes |
|---|---|---|
| Phone number | Account, login codes | Required |
| Name | Account | |
| Precise location | Seller: pickup address pin. Driver: nearest orders and live tracking | **Driver: also in the background while online** |
| Photos | Parcel photos, chat photos, driver documents | Camera only for pickup, attempt and return photos |
| Audio | Voice notes in chat | Only when the user records |
| Messages | Chat with driver / seller / recipient | Kept for the period set in Settings → Privacy |
| Purchase history | Orders and their amounts | |
| Crash logs, diagnostics | Error log | No phone numbers or links stored |
| Device ID | Push notifications | |

**Driver app, background location** (Play asks for a declaration and a short video): the app
reads location only while the driver is *online*, so orders near them reach them and the seller
and recipient see the driver approach. A persistent notification shows while it runs. Video:
go online → notification appears → accept an order → recipient tracking page moves → go
offline → notification disappears.

## Content rating and the rest

- Questionnaire: utility / business app; no violence, gambling, user-generated public content
  (chat is private between the parties of one order). Expected rating: Everyone / 4+.
- Target audience: 18 and over.
- Ads: none. In-app purchases: none.
- App access for reviewers: login needs an SMS code, which reviewers abroad cannot receive.
  In the dashboard, *Login codes → Store reviewer access*: one or two test numbers, a fixed
  6-digit code and a last day (60 days at most; it stops by itself). Write the number and code
  in "App access" (Play) and "Sign-in information" (App Store); turn it off once approved. The
  driver number must be registered as a driver at the office first. **Never a real user's number.**
- Screenshots: 2–8 phone screenshots per language. Claude takes them from the test server.

## Steps (in order)

1. Google Play Console account (25 USD, once) and Apple Developer account (99 USD a year), in
   the company's name.
2. Play: create both apps with the titles above. **The first build must be uploaded by hand**
   in Play Console (Internal testing → Create release); after that `eas submit` sends builds
   to the internal track as drafts.
3. Play service account key for `eas submit`: upload it on expo.dev (Credentials), never here.
4. Apple: App Store Connect API key on expo.dev; then `eas build --profile production` and
   `eas submit` to TestFlight.
5. Internal testers: the pilot sellers and drivers by email (Play) and by Apple ID (TestFlight).

## Next driver build (1.3.0)

The driver app's `version` in `apps/driver/app.json` goes from 1.2.0 to **1.3.0** with the next
store build, because that build carries the offer chime (`assets/sounds/wasly_offer.wav`, added
through the `expo-notifications` plugin). From 1.3.0 the app tells the server it has the chime,
and offers on a locked phone ring with it on their own Android channel (`offers_chime`).
Phones still on 1.2.0 keep the usual sound when locked and get the chime inside the app.
Updates over the air reach each build only for its own version, so the switch happens once
drivers install 1.3.0.
