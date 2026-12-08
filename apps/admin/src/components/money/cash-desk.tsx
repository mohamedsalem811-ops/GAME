'use client';

import { useCallback, useEffect, useState } from 'react';
import { DriverMoney, errorMessage, formatLibyanPhone, formatLyd, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';
import { toDirhams, whenTripoli } from '@/lib/money';
import { InlineAction } from './inline-action';
import { QrScanner } from './qr-scanner';
import { Statement } from './statement';

type Found = { id: string; name: string | null; phone: string };

/**
 * The cash point office: find the driver by the QR code on their phone or by
 * phone number, see what they hold, take the cash or pay them, and give a receipt.
 */
export function CashDesk({ lang, initialDriver, canAdjust }: { lang: Language; initialDriver: string | null; canAdjust: boolean }) {
  const L = makeL(lang);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [driver, setDriver] = useState<Found | null>(null);
  const [money, setMoney] = useState<DriverMoney | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ code: string; amount: number; owed: number } | null>(null);

  const open = useCallback(async (d: Found) => {
    setDriver(d);
    setError(null);
    const r = await api<DriverMoney>(`/admin/money/drivers/${d.id}`);
    if (r.ok) setMoney(r.data);
    else setError(errorMessage(lang, r.error));
  }, [lang]);

  const find = useCallback(async (text: string) => {
    setReceipt(null);
    setMoney(null);
    setDriver(null);
    const r = await api<Found>(`/admin/money/drivers/find?q=${encodeURIComponent(text.trim())}`);
    if (r.ok) await open(r.data);
    else setError(r.error === 'not_found' ? L('لم نجد سائقًا بهذا الرمز أو الرقم.', 'No driver with that code or number.') : errorMessage(lang, r.error));
  }, [L, lang, open]);

  useEffect(() => {
    // Opened from the Money page with a driver already chosen.
    if (initialDriver) find(`WASLY-D:${initialDriver}`);
  }, [initialDriver, find]);

  async function settle(amount: number, note?: string, requestId?: string) {
    const r = await api<{ receipt: string; owed: number }>(`/admin/money/drivers/${driver!.id}/settle`, { method: 'POST', body: JSON.stringify({ amount, note, requestId }) });
    if (!r.ok) return r.error;
    setReceipt({ code: r.data.receipt, amount, owed: r.data.owed });
    await open(driver!);
    return null;
  }

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>{L('خزينة النقد', 'Cash desk')}</h1>
          <p className="muted">{L('امسح رمز السائق أو اكتب رقمه، ثم استلم النقد. يصله إيصال برسالة نصية.', "Scan the driver’s code or type their number, then take the cash. They get a receipt by SMS.")}</p>
        </div>
      </header>

      <section className="card">
        {scanning ? (
          <QrScanner
            lang={lang}
            onClose={() => setScanning(false)}
            onCode={(text) => {
              setScanning(false);
              find(text);
            }}
          />
        ) : (
          <form
            className="desk-find"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) find(q);
            }}
          >
            <button type="button" onClick={() => setScanning(true)}>{L('امسح رمز السائق', "Scan driver’s code")}</button>
            <span className="muted">{L('أو', 'or')}</span>
            <input dir="ltr" inputMode="tel" placeholder="09X XXX XXXX" value={q} onChange={(e) => setQ(e.target.value)} aria-label={L('رقم هاتف السائق', "Driver’s phone number")} />
            <button type="submit" className="ghost">{L('ابحث', 'Find')}</button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {receipt && (
        <section className="card receipt" role="status">
          <h2>{receipt.amount > 0 ? L('استُلم', 'Received') : L('دُفع للسائق', 'Paid to driver')} {formatLyd(Math.abs(receipt.amount))} {L('د.ل', 'LYD')}</h2>
          <p>{L('رقم الإيصال', 'Receipt')} <b dir="ltr" className="big">{receipt.code}</b></p>
          <p className="muted">
            {receipt.owed > 0
              ? L(`المتبقي على السائق ${formatLyd(receipt.owed)} د.ل`, `The driver still holds ${formatLyd(receipt.owed)} LYD`)
              : receipt.owed < 0
                ? L(`لوصّلي عليه ${formatLyd(-receipt.owed)} د.ل`, `Wasly owes the driver ${formatLyd(-receipt.owed)} LYD`)
                : L('لا شيء عليه الآن.', 'Nothing left to settle.')}{' '}
            · {L('أُرسل الإيصال برسالة نصية.', 'The receipt was sent by SMS.')}
          </p>
        </section>
      )}

      {driver && money && (
        <section className="card">
          <div className="grid-head">
            <h2>{driver.name ?? '—'} · <bdi dir="ltr">{formatLibyanPhone(driver.phone)}</bdi></h2>
            {money.blocked && <span className="status problem">{money.blocked === 'limit' ? L('العروض متوقفة: تجاوز الحد', 'Offers stopped: over the limit') : L('العروض متوقفة: تأخر التسليم', 'Offers stopped: late')}</span>}
          </div>
          <div className="money-tiles">
            <div className="tile">
              <h3>{money.owed >= 0 ? L('معه لوصّلي', 'Holds for Wasly') : L('لوصّلي عليه', 'Wasly owes the driver')}</h3>
              <p className="big" dir="ltr">{formatLyd(Math.abs(money.owed))} <small>LYD</small></p>
              <p className="hint">
                {L('الحد', 'Limit')} {formatLyd(money.limit)}
                {money.dueBy && <> · {L('قبل', 'due by')} {whenTripoli(lang, money.dueBy)}</>}
              </p>
            </div>
            <div className="tile">
              <h3>{L('أرباحه', 'Earnings')}</h3>
              <p className="hint">
                {L('اليوم', 'Today')} <b dir="ltr">{formatLyd(money.earnings.today)}</b> · {L('7 أيام', '7 days')} <b dir="ltr">{formatLyd(money.earnings.week)}</b> · {L('30 يومًا', '30 days')}{' '}
                <b dir="ltr">{formatLyd(money.earnings.month)}</b>
              </p>
            </div>
          </div>
          <div className="actions">
            {money.owed > 0 && (
              <InlineAction
                lang={lang}
                label={L(`استلم ${formatLyd(money.owed)} د.ل`, `Take ${formatLyd(money.owed)} LYD`)}
                confirmLabel={L('استلمت', 'Received')}
                fields={[
                  { name: 'amount', label: L('المبلغ المستلم (د.ل)', 'Amount received (LYD)'), initial: formatLyd(money.owed), ltr: true, required: true },
                  { name: 'note', label: L('ملاحظة', 'Note') },
                ]}
                run={(v) => {
                  const n = toDirhams(v.amount);
                  return n && n > 0 ? settle(n, v.note || undefined, v.requestId) : Promise.resolve('bad_amount');
                }}
              />
            )}
            {money.owed < 0 && (
              <InlineAction
                lang={lang}
                label={L(`ادفع له ${formatLyd(-money.owed)} د.ل`, `Pay ${formatLyd(-money.owed)} LYD`)}
                confirmLabel={L('دفعت', 'Paid')}
                fields={[
                  { name: 'amount', label: L('المبلغ المدفوع (د.ل)', 'Amount paid (LYD)'), initial: formatLyd(-money.owed), ltr: true, required: true },
                  { name: 'note', label: L('ملاحظة', 'Note') },
                ]}
                run={(v) => {
                  const n = toDirhams(v.amount);
                  return n && n > 0 ? settle(-n, v.note || undefined, v.requestId) : Promise.resolve('bad_amount');
                }}
              />
            )}
            {canAdjust && (
              <InlineAction
                lang={lang}
                tone="ghost"
                label={L('تصحيح', 'Adjust')}
                confirmLabel={L('سجّل التصحيح', 'Record')}
                fields={[
                  { name: 'amount', label: L('المبلغ لصالح السائق (د.ل، سالب ضده)', "In the driver’s favour (LYD; negative against)"), ltr: true, required: true },
                  { name: 'note', label: L('السبب', 'Reason'), required: true },
                ]}
                run={async (v) => {
                  const n = toDirhams(v.amount);
                  if (!n) return 'bad_amount';
                  const r = await api('/admin/money/adjust', { method: 'POST', body: JSON.stringify({ account: 'driver', partyId: driver.id, amount: n, note: v.note }) });
                  if (!r.ok) return r.error;
                  await open(driver);
                  return null;
                }}
              />
            )}
          </div>
          <h3 className="sub">{L('كشف الحساب', 'Statement')}</h3>
          <p className="hint">{L('الموجب لصالح السائق: حصته من التوصيل والرسوم وما سلّمه.', "Positive is in the driver’s favour: their share of deliveries and fees, and cash handed in.")}</p>
          <Statement lang={lang} lines={money.lines} />
        </section>
      )}
    </>
  );
}
