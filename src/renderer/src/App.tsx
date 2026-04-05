import React, { useState } from 'react'
import { Sidebar } from './components/Sidebar'
import { Timesheet } from './pages/Timesheet'
import { Matters } from './pages/Matters'
import { Settings } from './pages/Settings'

type Page = 'timesheet' | 'matters' | 'settings'

export default function App() {
  const [page, setPage] = useState<Page>('timesheet')

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white text-gray-900">
      <Sidebar page={page} onNavigate={setPage} />
      <main className="flex-1 overflow-hidden">
        {page === 'timesheet' && <Timesheet />}
        {page === 'matters'   && <Matters />}
        {page === 'settings'  && <Settings />}
      </main>
    </div>
  )
}
