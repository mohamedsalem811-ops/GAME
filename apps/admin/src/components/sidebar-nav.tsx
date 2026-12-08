'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

/** On a phone the links fold behind a Menu button, and fold again after each page change. */
export function SidebarNav({ label, badge, children }: { label: string; badge?: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <>
      <button type="button" className="nav-toggle" aria-expanded={open} aria-controls="sidebar-links" onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{open ? '✕' : '☰'}</span> {label}
        {!open && badge ? <span className="badge">{badge}</span> : null}
      </button>
      <div id="sidebar-links" className={`nav-links${open ? ' open' : ''}`}>
        {children}
      </div>
    </>
  );
}
