'use client';

import { useRouter } from 'next/navigation';

export function LogoutButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <button className="link" onClick={async () => {
      await fetch('/api/session/logout', { method: 'POST' });
      router.replace('/login');
    }}>{label}</button>
  );
}

export function LanguageToggle({ to, label }: { to: 'ar' | 'en'; label: string }) {
  const router = useRouter();
  return (
    <button className="link" onClick={async () => {
      await fetch('/api/session/language', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: to }) });
      router.refresh();
    }}>{label}</button>
  );
}
