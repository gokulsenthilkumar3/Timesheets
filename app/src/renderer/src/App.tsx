import React, { useEffect, useState } from 'react'
import { Today } from './pages/Today'
import { Entries } from './pages/Entries'
import { Insights } from './pages/Insights'
import { Achievements, Reviews } from './pages/Reviews'
import { Reports } from './pages/Reports'
import { Settings } from './pages/Settings'

const PAGES = { today: ['Today', Today], entries: ['Entries', Entries], insights: ['Insights', Insights], achievements: ['Achievements', Achievements],
  reviews: ['Reviews', Reviews], reports: ['Reports', Reports], settings: ['Settings', Settings] } as const
type Key = keyof typeof PAGES

export function App() {
  const [page, setPage] = useState<Key>('today')
  useEffect(() => window.ts.onNavigate(p => PAGES[p as Key] && setPage(p as Key)), [])
  const Page = PAGES[page][1] as React.ComponentType
  return (
    <div className="app">
      <nav>
        <h1>⏱ Timesheets</h1>
        {(Object.keys(PAGES) as Key[]).map(k => <button key={k} className={k === page ? 'on' : ''} onClick={() => setPage(k)}>{PAGES[k][0]}</button>)}
        <div className="mute" style={{ marginTop: 'auto', fontSize: 11, padding: 8 }}>Private · local only<br />Ctrl+Alt+L quick add</div>
      </nav>
      <main><Page /></main>
    </div>
  )
}
