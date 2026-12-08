import { z } from 'zod';

/** The driver contract, edited by the super admin. Each save is a new version. */
export const contractTextSchema = z.object({
  textAr: z.string().trim().min(50).max(20_000),
  textEn: z.string().trim().max(20_000).optional().or(z.literal('')),
});
export type ContractTextInput = z.infer<typeof contractTextSchema>;

export interface ContractSettings {
  version: number;
  textAr: string;
  textEn: string;
  updatedAt: string | null;
}

/** A signature drawn on screen: a PNG data URL, under the API's 100 KB request limit. */
export const signContractSchema = z.object({
  version: z.number().int().min(1),
  signature: z
    .string()
    .max(90_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/),
  /** Staff confirm the driver read the contract (or had it read to them) and agreed. */
  agreed: z.literal(true),
});

/** A contract the driver signed: the exact text, kept as it was that day. */
export interface SignedContractView {
  version: number;
  textAr: string;
  textEn: string;
  signedAt: string;
  signatureUrl: string;
  witnessedBy: string | null;
}

/**
 * A starting draft only. It must be reviewed by a Libyan lawyer and approved by
 * the super admin before real drivers sign it.
 */
export const DEFAULT_CONTRACT_AR = `عقد تقديم خدمات توصيل (مسودة للمراجعة القانونية)

الطرف الأول: شركة سالفورد ليبيا للتقنية، مشغّلة تطبيق وصّلي، طرابلس.
الطرف الثاني: السائق المذكور اسمه وبياناته في ملف التسجيل.

1. طبيعة العلاقة
يقدّم السائق خدمات التوصيل عبر تطبيق وصّلي بصفة مستقلة، ويختار بنفسه أوقات عمله ويقبل أو يرفض الطلبات المعروضة عليه. لا يُعدّ هذا العقد عقد عمل.

2. المركبة والوثائق
يلتزم السائق بأن تكون مركبته صالحة ومرخّصة، وأن تكون رخصة قيادته وبطاقته سارية، وأن يبلغ المكتب بأي تغيير فيها.

3. استلام الطرد وتسليمه
- يصوّر السائق الطرد عند الاستلام، وعند تعذّر التسليم، وعند الإرجاع، بكاميرا التطبيق.
- لا يفتح السائق الطرد ولا يسلّمه لغير المستلم المذكور، ويطلب رمز الاستلام حين يطلبه التطبيق.
- إذا تعذّر التسليم يرجع السائق الطرد إلى التاجر في نفس اليوم.

4. النقود المحصّلة
- النقود التي يجمعها السائق من الزبائن أمانة لدى السائق وملك للتجار والشركة.
- يسلّم السائق النقود المحصّلة في مكتب التسوية خلال المدة المحددة في التطبيق (48 ساعة كحد أقصى)، ويحصل على إيصال.
- إذا تأخر التسليم تتوقف عنه الطلبات الجديدة حتى يسوّي حسابه.

5. الأجر
يستحق السائق حصته من رسوم كل توصيل كما تظهر له في العرض قبل القبول، وتُصرف حسب مواعيد الدفع المعلنة في التطبيق.

6. السلوك
يعامل السائق التجار والزبائن باحترام، ويلتزم بقواعد المرور، ولا يستخدم أرقام الزبائن أو عناوينهم لأي غرض غير التوصيل.

7. الفقد والتلف
يتحمّل السائق قيمة الطرد إذا فُقد أو تلف بسبب إهماله، في حدود التعويض المحدد في سياسة الشركة.

8. البيانات والموقع
يوافق السائق على أن يجمع التطبيق موقعه أثناء العمل فقط، وصوره ووثائقه، لغرض تشغيل الخدمة وحماية الأطراف.

9. الإيقاف والإنهاء
للشركة إيقاف حساب السائق مؤقتًا أو إنهاء العقد عند مخالفة بنوده، مع إبلاغه بالسبب. وللسائق إنهاء العقد في أي وقت بعد تسوية ما عليه.

10. أحكام عامة
يخضع هذا العقد للقوانين الليبية. يقرّ السائق بأنه قرأ هذا العقد أو قُرئ عليه، وفهمه، ووافق عليه بتوقيعه على الشاشة في مكتب الشركة.`;
