import React from 'react'
import { Clock, Users, Settings } from 'lucide-react'
import { cn } from '../lib/utils'

type Page = 'timesheet' | 'matters' | 'settings'

interface SidebarProps {
  page: Page
  onNavigate: (p: Page) => void
}

const nav = [
  { id: 'timesheet' as Page, label: 'Timesheet', icon: Clock },
  { id: 'matters'   as Page, label: 'Clients & Matters', icon: Users },
  { id: 'settings'  as Page, label: 'Settings', icon: Settings }
]

export function Sidebar({ page, onNavigate }: SidebarProps) {
  return (
    <aside className="w-48 shrink-0 border-r border-gray-200 bg-gray-50 flex flex-col h-full">
      <div className="px-4 py-5 border-b border-gray-200">
        <h1 className="text-sm font-semibold text-gray-900 leading-tight">AI Billables<br/>Tracker</h1>
      </div>
      <nav className="flex-1 p-2 space-y-0.5">
        {nav.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => onNavigate(id)}
            className={cn(
              'w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors cursor-pointer',
              page === id
                ? 'bg-sage-100 text-sage-700 font-medium'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            )}
          >
            <Icon size={15} strokeWidth={1.8} />
            {label}
          </button>
        ))}
      </nav>
      <div className="p-4 text-[11px] text-gray-400 border-t border-gray-200">v0.1.0</div>
    </aside>
  )
}
