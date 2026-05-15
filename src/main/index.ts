import { app, BrowserWindow, Tray, Menu, nativeImage, shell } from 'electron'
import path from 'path'
import { initDb, today } from './db'
import './handlers'
import { tracker } from './tracker'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
    title: 'AI Billables Tracker',
    backgroundColor: '#FFFFFF',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true
    },
    titleBarStyle: 'default',
    show: false
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  mainWindow.on('close', (e) => {
    e.preventDefault()
    mainWindow?.hide()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function createTray(): void {
  // 16x16 green circle icon (replace with proper .ico in production)
  const icon = nativeImage.createEmpty()

  tray = new Tray(icon)
  tray.setToolTip('AI Billables Tracker')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open AI Billables Tracker', click: () => { mainWindow?.show(); mainWindow?.focus() } },
      { type: 'separator' },
      { label: 'Quit', click: () => { app.quit() } }
    ])
  )
  tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus() })
}

app.whenReady().then(() => {
  initDb()
  createWindow()
  createTray()
})

app.on('window-all-closed', () => {
  // Keep running in tray on Windows
  if (process.platform !== 'darwin') return
  app.quit()
})

app.on('before-quit', async () => {
  const status = tracker.getStatus()
  if (status.active) {
    tracker.stop()
    await tracker.flushDayToEntries(today())
  }
  mainWindow?.removeAllListeners('close')
})
