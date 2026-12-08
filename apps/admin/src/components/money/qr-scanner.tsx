'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Language } from '@wasly/shared';
import { makeL } from '@/lib/text';

/**
 * Reads the QR code on a driver's phone with the device camera. Uses jsQR on
 * camera frames, so it works in Safari on an iPad as well as in Chrome.
 */
export function QrScanner({ lang, onCode, onClose }: { lang: Language; onCode: (text: string) => void; onClose: () => void }) {
  const L = makeL(lang);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const tick = () => {
      if (stopped) return;
      const v = video.current;
      if (v && ctx && v.readyState >= v.HAVE_ENOUGH_DATA) {
        // Scan a smaller copy of the frame: faster, and the code fills the screen anyway.
        const scale = Math.min(1, 640 / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        if (code?.data) {
          stopped = true;
          onCode(code.data);
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s;
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        if (video.current) {
          video.current.srcObject = s;
          video.current.play().catch(() => undefined);
        }
        frame = requestAnimationFrame(tick);
      })
      .catch(() => setError(L('لا يمكن فتح الكاميرا. اسمح بها من إعدادات المتصفح، أو اكتب رقم هاتف السائق.', "Can’t open the camera. Allow it in the browser settings, or type the driver’s phone number.")));

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="scanner">
      {error ? <p className="error" role="alert">{error}</p> : <video ref={video} muted playsInline aria-label={L('الكاميرا', 'Camera')} />}
      <p className="hint">{L('وجّه الكاميرا إلى الرمز في شاشة «المال» في تطبيق السائق.', 'Point the camera at the code on the Money screen of the driver app.')}</p>
      <button type="button" className="ghost" onClick={onClose}>{L('إغلاق الكاميرا', 'Close camera')}</button>
    </div>
  );
}
