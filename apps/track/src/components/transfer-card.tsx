'use client';

import { useState } from 'react';
import { formatLyd, type TransferInfo } from '@wasly/shared';

/** How to pay by bank transfer: the amount, Wasly's account, and the order code as reference. */
export function TransferCard({ transfer, live }: { transfer: TransferInfo; /** The page refreshes itself, so a confirmation shows up here. */ live?: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  const b = transfer.bank;
  const total = transfer.amount;

  if (transfer.confirmed)
    return (
      <section className="card" style={{ background: 'var(--success-soft)', borderColor: 'transparent' }} aria-live="polite">
        <strong>وصلنا تحويلك، شكرًا.</strong>
        <span className="small muted">
          استلمنا <bdi dir="rtl">{formatLyd(total)} د.ل</bdi>. لا تدفع شيئًا للسائق.
        </span>
      </section>
    );

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(key);
        setTimeout(() => setCopied(null), 2000);
      },
      () => undefined,
    );
  };
  const rows: [string, string, string][] = [
    ['amount', 'المبلغ', formatLyd(total)],
    ...(b.bankName ? ([['bank', 'المصرف', b.bankName]] as [string, string, string][]) : []),
    ...(b.accountName ? ([['name', 'اسم الحساب', b.accountName]] as [string, string, string][]) : []),
    ...(b.accountNumber ? ([['number', 'رقم الحساب', b.accountNumber]] as [string, string, string][]) : []),
    ...(b.iban ? ([['iban', 'IBAN', b.iban]] as [string, string, string][]) : []),
    ['ref', 'اكتب في المرجع', transfer.reference],
  ];

  return (
    <section className="card transfer" aria-live="polite">
      <strong>ادفع بتحويل مصرفي</strong>
      <span className="small muted">يسلّمك السائق الطرد بعد أن يصلنا التحويل. لا تعطه نقودًا.</span>
      {b.accountNumber || b.iban ? (
        <dl>
          {rows.map(([key, label, value]) => (
            <div key={key}>
              <dt className="small muted">{label}</dt>
              <dd>
                <bdi dir={key === 'bank' || key === 'name' ? 'auto' : 'ltr'}>{key === 'amount' ? `${value} د.ل` : value}</bdi>
                {key !== 'bank' && key !== 'name' && (
                  <button type="button" className="copy" onClick={() => copy(key, value)} aria-label={`انسخ ${label}`}>
                    {copied === key ? 'نُسخ' : 'انسخ'}
                  </button>
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <span>
          المبلغ <bdi dir="rtl">{formatLyd(total)} د.ل</bdi>. سيرسل لك المتجر رقم الحساب، واكتب رقم الطلب <bdi dir="ltr">{transfer.reference}</bdi> في المرجع.
        </span>
      )}
      {live ? <span className="small muted">هذه الصفحة تتحدّث وحدها حين يصل التحويل.</span> : <span className="small muted">تابع طلبك من رابط التتبع لترى متى يصل التحويل.</span>}
    </section>
  );
}
