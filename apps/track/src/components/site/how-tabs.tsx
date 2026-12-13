'use client';

import { useState } from 'react';

export interface HowTab {
  key: string;
  label: string;
  steps: [string, string][];
  extras: string[];
}

/** "How it works" for sellers, drivers and recipients. */
export function HowTabs({ tabs, digits }: { tabs: HowTab[]; digits: string[] }) {
  const [on, setOn] = useState(tabs[0].key);
  const tab = tabs.find((t) => t.key === on) ?? tabs[0];
  return (
    <>
      <div role="tablist" className="site-pills">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" id={`how-${t.key}`} aria-selected={t.key === on} aria-controls="how-panel" className={t.key === on ? 'pill on' : 'pill'} onClick={() => setOn(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <div id="how-panel" role="tabpanel" aria-labelledby={`how-${tab.key}`} className="site-stack">
        <div className="site-grid three">
          {tab.steps.map(([title, body], i) => (
            <div key={title} className="site-step">
              <span className="num">{digits[i]}</span>
              <strong>{title}</strong>
              <p>{body}</p>
            </div>
          ))}
        </div>
        <div className="site-chips">
          {tab.extras.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      </div>
    </>
  );
}
