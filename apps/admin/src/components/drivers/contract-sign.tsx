'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ContractSettings, DriverView, errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Width the signature is saved at: small enough for the API, sharp enough to print. */
const SAVE_WIDTH = 600;

/**
 * The driver reads the contract on the office screen and signs with a finger
 * (on a tablet) or the mouse. Staff confirm the driver read it and agreed.
 */
export function ContractSign({ lang, driver, canEdit, onSigned }: { lang: Language; driver: DriverView; canEdit: boolean; onSigned: (d: DriverView) => void }) {
  const L = makeL(lang);
  const [contract, setContract] = useState<ContractSettings | null>(null);
  const [signing, setSigning] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [inked, setInked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    api<ContractSettings>('/admin/settings/contract').then((r) => r.ok && setContract(r.data));
  }, []);

  // Sharp lines on high-density screens: the canvas has as many pixels as the screen shows.
  useEffect(() => {
    const c = canvas.current;
    if (!signing || !c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#12160F';
  }, [signing]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = e.currentTarget.getContext('2d')!;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
    setInked(true);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext('2d')!;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  const up = () => {
    drawing.current = false;
  };

  function clear() {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setInked(false);
  }

  async function save() {
    if (!contract || !canvas.current) return;
    setBusy(true);
    setError(null);
    // Scale down to a fixed width, keeping the see-through background.
    const src = canvas.current;
    const out = document.createElement('canvas');
    out.width = SAVE_WIDTH;
    out.height = Math.round((SAVE_WIDTH * src.height) / src.width);
    out.getContext('2d')!.drawImage(src, 0, 0, out.width, out.height);
    const res = await api<DriverView>(`/admin/drivers/${driver.id}/contract`, {
      method: 'POST',
      body: JSON.stringify({ version: contract.version, signature: out.toDataURL('image/png'), agreed: true }),
    });
    setBusy(false);
    if (res.ok) {
      setSigning(false);
      setAgreed(false);
      setInked(false);
      onSigned(res.data);
    } else setError(errorMessage(lang, res.error));
  }

  const c = driver.contract;
  const upToDate = c.signedVersion === c.currentVersion;
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeZone: 'Africa/Tripoli', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <section className="card">
      <h2>{L('3. العقد', '3. Contract')}</h2>
      {c.signedVersion ? (
        <p>
          {upToDate
            ? L(`وقّع السائق العقد (النسخة ${c.signedVersion}) يوم ${date(c.signedAt!)}.`, `The driver signed the contract (version ${c.signedVersion}) on ${date(c.signedAt!)}.`)
            : L(
                `وقّع النسخة ${c.signedVersion}، والعقد الحالي هو النسخة ${c.currentVersion}. لن تصله طلبات حتى يوقّع النسخة الجديدة هنا في المكتب.`,
                `Signed version ${c.signedVersion}; the contract is now version ${c.currentVersion}. They get no orders until they sign the new one here at the office.`,
              )}{' '}
          <Link href={`/drivers/${driver.id}/contract`}>{L('اعرض العقد الموقّع واطبعه', 'View and print the signed contract')}</Link>
        </p>
      ) : (
        <p className="muted">{L('لم يوقّع السائق العقد بعد.', 'The driver has not signed the contract yet.')}</p>
      )}
      {canEdit && !upToDate && !signing && (
        <div className="actions">
          <button type="button" onClick={() => setSigning(true)} disabled={!contract}>
            {L('اعرض العقد على السائق ليوقّعه', 'Show the contract to the driver to sign')}
          </button>
        </div>
      )}
      {signing && contract && (
        <div className="contract-sign">
          <p className="muted small">{L(`النسخة ${contract.version}`, `Version ${contract.version}`)}</p>
          <div className="contract-text" dir="rtl" tabIndex={0} aria-label={L('نص العقد', 'Contract text')}>
            {contract.textAr}
          </div>
          <label className="check">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            {L('قرأ السائق العقد (أو قُرئ عليه) ووافق عليه', 'The driver read the contract (or had it read to them) and agrees')}
          </label>
          <p>{L('توقيع السائق في المربع:', "The driver’s signature in the box:")}</p>
          <canvas
            ref={canvas}
            className="signature-pad"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            aria-label={L('مربع التوقيع: وقّع بإصبعك أو بالفأرة', 'Signature box: sign with a finger or the mouse')}
          />
          <div className="actions">
            <button type="button" onClick={save} disabled={!agreed || !inked || busy}>
              {busy ? L('يحفظ…', 'Saving…') : L('احفظ التوقيع', 'Save the signature')}
            </button>
            <button type="button" className="ghost" onClick={clear} disabled={!inked}>{L('امسح وأعد', 'Clear')}</button>
            <button type="button" className="ghost" onClick={() => setSigning(false)}>{L('تراجع', 'Cancel')}</button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}
