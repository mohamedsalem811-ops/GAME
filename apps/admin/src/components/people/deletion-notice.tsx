import { Language } from '@wasly/shared';
import { makeL } from '@/lib/text';
import { DeleteAccount } from './delete-account';

/** On a seller's or driver's page: a deletion they asked for, or one already done, and the button to do it. */
export function DeletionNotice({ lang, userId, requestedAt, deletedAt, canDelete }: { lang: Language; userId: string; requestedAt: string | null; deletedAt: string | null; canDelete: boolean }) {
  const L = makeL(lang);
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Tripoli' });
  if (deletedAt) {
    return (
      <p className="setup-banner" role="status">
        {L(
          `حُذف هذا الحساب في ${date.format(new Date(deletedAt))}. مُحيت بياناته الشخصية، وبقيت الطلبات والسجلات المالية.`,
          `This account was deleted on ${date.format(new Date(deletedAt))}. Personal details were erased; orders and money records stay.`,
        )}
      </p>
    );
  }
  return (
    <>
      {requestedAt && (
        <p className="setup-banner" role="status">
          {L(
            `طلب صاحب الحساب حذفه في ${date.format(new Date(requestedAt))}. صفِّ رصيده وطلباته، ثم احذفه خلال 30 يومًا.`,
            `The account holder asked on ${date.format(new Date(requestedAt))} for it to be deleted. Settle their balance and orders, then delete it within 30 days.`,
          )}
        </p>
      )}
      {canDelete && <DeleteAccount lang={lang} userId={userId} requested={!!requestedAt} />}
    </>
  );
}
