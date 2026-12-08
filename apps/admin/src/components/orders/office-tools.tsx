'use client';

import { useRouter } from 'next/navigation';
import { Language, normalizeLibyanPhone } from '@wasly/shared';
import { InlineAction } from '@/components/money/inline-action';
import { api, makeL } from '@/lib/text';

interface Props {
  lang: Language;
  order: {
    id: string;
    status: string;
    hasDriver: boolean;
    hasCode: boolean;
    recipient: { name: string; phone: string };
    landmark: string | null;
    area: string | null;
    notes: string | null;
    drop: { lat: number | null; lng: number | null };
  };
  cancellationFee: number;
}

/**
 * The office's tools for a stuck order. Each one asks for a reason, shows in the
 * order's timeline as done by the office, and is in the audit log.
 */
export function OfficeTools({ lang, order, cancellationFee }: Props) {
  const L = makeL(lang);
  const router = useRouter();
  const s = order.status;
  const call = async (path: string, body: object, method = 'POST') => {
    const r = await api(`/admin/orders/${order.id}${path}`, { method, body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    router.refresh();
    return null;
  };
  const reason = { name: 'reason', label: L('السبب (يظهر في السجل)', 'Reason (kept in the record)'), required: true };
  const beforePickup = ['awaiting_location', 'pending', 'assigned'].includes(s);
  const active = beforePickup || s === 'picked_up' || s === 'failed';
  if (!active) return null;

  return (
    <section className="card">
      <h2>{L('أدوات المكتب', 'Office tools')}</h2>
      <p className="hint">{L('لطلب عالق لا يستطيع السائق أو التاجر إنهاءه. كل خطوة تُسجَّل باسمك.', 'For a stuck order the driver or seller can’t finish. Each step is recorded with your name.')}</p>
      <div className="actions" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <InlineAction
          lang={lang}
          tone="ghost"
          label={L('عدّل بيانات المستلم', 'Edit recipient details')}
          confirmLabel={L('احفظ', 'Save')}
          fields={[
            { name: 'name', label: L('الاسم', 'Name'), initial: order.recipient.name },
            { name: 'phone', label: L('الهاتف', 'Phone'), initial: order.recipient.phone.replace(/^\+218/, '0'), ltr: true },
            { name: 'area', label: L('المنطقة كما كتبها', 'Area as written'), initial: order.area ?? '' },
            { name: 'landmark', label: L('أقرب معلم', 'Nearest landmark'), initial: order.landmark ?? '' },
            { name: 'notes', label: L('ملاحظة للسائق', 'Note for the driver'), initial: order.notes ?? '' },
            { name: 'pin', label: L('الدبوس: خط العرض، خط الطول (اختياري)', 'Pin: lat, lng (optional)'), initial: '', ltr: true, placeholder: order.drop.lat !== null ? `${order.drop.lat.toFixed(5)}, ${order.drop.lng!.toFixed(5)}` : '32.88, 13.19' },
            reason,
          ]}
          run={(v) => {
            const phone = normalizeLibyanPhone(v.phone);
            if (!phone) return Promise.resolve('invalid_phone');
            let drop: { lat: number; lng: number } | undefined;
            if (v.pin.trim()) {
              const [lat, lng] = v.pin.split(/[,\s]+/).map(Number);
              if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Promise.resolve('invalid_input');
              drop = { lat, lng };
            }
            // Only what changed, so the record says exactly what the office fixed.
            const body: Record<string, unknown> = { reason: v.reason };
            if (v.name.trim() !== order.recipient.name) body.recipientName = v.name.trim();
            if (phone !== order.recipient.phone) body.recipientPhone = phone;
            if (v.area.trim() !== (order.area ?? '')) body.area = v.area.trim();
            if (v.landmark.trim() !== (order.landmark ?? '')) body.landmark = v.landmark.trim();
            if (v.notes.trim() !== (order.notes ?? '')) body.notes = v.notes.trim();
            if (drop) body.drop = drop;
            if (Object.keys(body).length === 1) return Promise.resolve('invalid_input');
            return call('', body, 'PATCH');
          }}
        />
        {order.hasCode && ['pending', 'assigned', 'picked_up'].includes(s) && (
          <InlineAction
            lang={lang}
            tone="ghost"
            label={L('رمز استلام جديد', 'New delivery code')}
            confirmLabel={L('أنشئ رمزًا جديدًا', 'Make a new code')}
            fields={[]}
            run={() => call('/reset-code', {})}
          />
        )}
        {beforePickup && (
          <InlineAction
            lang={lang}
            tone="danger"
            label={L('ألغِ الطلب', 'Cancel the order')}
            confirmLabel={L('ألغِه', 'Cancel it')}
            fields={[
              reason,
              ...(s === 'assigned' && order.hasDriver && cancellationFee > 0
                ? [{ name: 'fee', label: L(`رسوم الإلغاء على التاجر (${cancellationFee / 1000} د.ل)`, `Cancellation fee to the seller (LYD ${cancellationFee / 1000})`), initial: 'no', options: [['no', L('بلا رسوم', 'No fee')], ['yes', L('اخصم الرسوم', 'Charge the fee')]] as [string, string][] }]
                : []),
            ]}
            run={(v) => call('/cancel', { reason: v.reason, chargeFee: v.fee === 'yes' })}
          />
        )}
        {s === 'picked_up' && (
          <InlineAction
            lang={lang}
            tone="ghost"
            label={L('تعذّر التسليم: أرجعه للتاجر', 'Can’t deliver: send it back')}
            confirmLabel={L('أرجعه', 'Send back')}
            fields={[reason]}
            run={(v) => call('/fail', { reason: v.reason })}
          />
        )}
        {(s === 'picked_up' || s === 'failed') && (
          <InlineAction
            lang={lang}
            tone="ghost"
            label={L('سُلّم فعلًا: سجّل التسليم', 'It was delivered: record it')}
            confirmLabel={L('سجّل التسليم', 'Record delivery')}
            fields={[reason]}
            run={(v) => call('/deliver', { reason: v.reason })}
          />
        )}
        {s === 'failed' && (
          <InlineAction
            lang={lang}
            tone="ghost"
            label={L('رجع للتاجر: سجّل الإرجاع', 'Back with the seller: record it')}
            confirmLabel={L('سجّل الإرجاع', 'Record return')}
            fields={[reason]}
            run={(v) => call('/return', { reason: v.reason })}
          />
        )}
      </div>
    </section>
  );
}
