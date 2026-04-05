import { chromium } from '@playwright/test'

const today = new Date().toISOString().slice(0, 10)

const mockMatters = [
  { id: 'm1', clientId: 'c1', clientName: 'Harrison & Associates', name: 'Harrison v. Meridian Insurance', number: '2024-001', rate: 450, status: 'active', createdAt: today },
  { id: 'm2', clientId: 'c2', clientName: 'Belmont Capital LLC', name: 'Commercial Lease Portfolio', number: '2024-015', rate: 375, status: 'active', createdAt: today },
  { id: 'm5', clientId: 'c2', clientName: 'Belmont Capital LLC', name: 'Zoning Variance Appeal', number: '2024-019', rate: 375, status: 'active', createdAt: today },
  { id: 'm3', clientId: 'c3', clientName: 'Westlake Family Trust', name: 'Estate Administration', number: '2023-089', rate: 400, status: 'active', createdAt: today },
  { id: 'm4', clientId: 'c4', clientName: 'NovaTech Solutions', name: 'Employment Dispute - Garcia', number: '2024-022', rate: 425, status: 'active', createdAt: today },
]

const mockClients = [
  { id: 'c1', name: 'Harrison & Associates', createdAt: today },
  { id: 'c2', name: 'Belmont Capital LLC', createdAt: today },
  { id: 'c3', name: 'Westlake Family Trust', createdAt: today },
  { id: 'c4', name: 'NovaTech Solutions', createdAt: today },
]

const mockEntries = [
  { id: 1, matterId: 'm1', clientName: 'Harrison & Associates', matterName: 'Harrison v. Meridian Insurance', matterNumber: '2024-001', date: today, description: 'Review and analyze insurance denial letter; research applicable coverage provisions under policy section 14(b); draft response memorandum to client outlining litigation strategy', hours: 1.5, activityIds: [], source: 'auto', status: 'draft', editedByUser: false, splitFrom: null, createdAt: today+'T08:12:00', updatedAt: today+'T08:12:00', approvedAt: null, exportedAt: null },
  { id: 2, matterId: 'm2', clientName: 'Belmont Capital LLC', matterName: 'Commercial Lease Portfolio', matterNumber: '2024-015', date: today, description: 'Telephone conference with client regarding proposed rent escalation clauses; review draft lease amendments for Units 4A and 4B; prepare markup with recommended revisions', hours: 0.8, activityIds: [], source: 'auto', status: 'approved', editedByUser: true, splitFrom: null, createdAt: today+'T09:30:00', updatedAt: today+'T09:30:00', approvedAt: today+'T10:00:00', exportedAt: null },
  { id: 3, matterId: 'm3', clientName: 'Westlake Family Trust', matterName: 'Estate Administration', matterNumber: '2023-089', date: today, description: 'Draft and revise inventory of trust assets; correspondence with financial institutions re: account transfer documentation; prepare beneficiary distribution schedule', hours: 1.2, activityIds: [], source: 'auto', status: 'draft', editedByUser: false, splitFrom: null, createdAt: today+'T10:15:00', updatedAt: today+'T10:15:00', approvedAt: null, exportedAt: null },
  { id: 4, matterId: 'm4', clientName: 'NovaTech Solutions', matterName: 'Employment Dispute - Garcia', matterNumber: '2024-022', date: today, description: 'Review EEOC complaint filing and supporting documentation; research applicable Title VII precedent; initial case assessment memo to litigation team', hours: 2.1, activityIds: [], source: 'manual', status: 'draft', editedByUser: true, splitFrom: null, createdAt: today+'T11:00:00', updatedAt: today+'T11:00:00', approvedAt: null, exportedAt: null },
  { id: 5, matterId: 'm1', clientName: 'Harrison & Associates', matterName: 'Harrison v. Meridian Insurance', matterNumber: '2024-001', date: today, description: 'Prepare and file motion for summary judgment; review opposing counsel discovery requests; draft objections to interrogatories nos. 12-18', hours: 1.0, activityIds: [], source: 'auto', status: 'approved', editedByUser: false, splitFrom: null, createdAt: today+'T13:45:00', updatedAt: today+'T13:45:00', approvedAt: today+'T14:00:00', exportedAt: null },
  { id: 6, matterId: null, clientName: null, matterName: null, matterNumber: null, date: today, description: 'Phone call with potential client re: contract dispute matter', hours: 0.3, activityIds: [], source: 'manual', status: 'draft', editedByUser: true, splitFrom: null, createdAt: today+'T14:30:00', updatedAt: today+'T14:30:00', approvedAt: null, exportedAt: null },
]

async function setState(page, state) {
  await page.evaluate((s) => {
    const ids = s.selectedIds ? new Set(s.selectedIds) : undefined
    window.__store__.setState({ ...s, ...(ids !== undefined ? { selectedIds: ids } : {}) })
  }, { ...state, selectedIds: state.selectedIds ? [...state.selectedIds] : [] })
  await page.waitForTimeout(250)
}

const browser = await chromium.launch()
const context = await browser.newContext({ deviceScaleFactor: 2 })
const page = await context.newPage()
await page.setViewportSize({ width: 900, height: 620 })
await page.goto('http://localhost:5173')
await page.waitForTimeout(1800)

// 1. Main timesheet
await setState(page, { matters: mockMatters, entries: mockEntries, isLoading: false, isTracking: false, selectedIds: [] })
await page.screenshot({ path: 'docs/screenshots/timesheet.png' })
console.log('1/6 timesheet.png')

// 2. Tracking active
await setState(page, { isTracking: true })
await page.screenshot({ path: 'docs/screenshots/timesheet-tracking.png' })
console.log('2/6 timesheet-tracking.png')

// 3. Bulk selection
await setState(page, { isTracking: false, selectedIds: [1, 3, 4] })
await page.screenshot({ path: 'docs/screenshots/timesheet-bulk.png' })
console.log('3/6 timesheet-bulk.png')

// 4. Export dropdown
await setState(page, { selectedIds: [] })
// Find and click the Export button in the toolbar (not bulk bar)
await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('button'))
  const btn = btns.find(b => b.textContent.trim().startsWith('Export'))
  if (btn) btn.click()
})
await page.waitForTimeout(400)
await page.screenshot({ path: 'docs/screenshots/timesheet-export.png' })
console.log('4/6 timesheet-export.png')

// 5. Clients & Matters
await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('aside nav button'))
  const btn = btns.find(b => b.textContent.includes('Clients'))
  if (btn) btn.click()
})
await page.waitForTimeout(600)
await setState(page, { clients: mockClients, matters: mockMatters })
await page.waitForTimeout(300)
// Expand all client rows by clicking divs with cursor-pointer that contain client names
await page.evaluate(() => {
  const divs = Array.from(document.querySelectorAll('main div'))
  const rows = divs.filter(d => d.className.includes('cursor') && d.textContent.length < 60 && d.textContent.trim().length > 3)
  rows.forEach(d => d.click())
})
await page.waitForTimeout(400)
await page.screenshot({ path: 'docs/screenshots/clients-matters.png' })
console.log('5/6 clients-matters.png')

// 6. Settings
await page.locator('aside nav button').filter({ hasText: 'Settings' }).click()
await page.waitForTimeout(500)
await page.screenshot({ path: 'docs/screenshots/settings.png' })
console.log('6/6 settings.png')

await context.close()
await browser.close()
console.log('Done.')
