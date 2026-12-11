// Renders the app icon: the hole emoji on a grey macOS-style rounded square.
// Run with `npx electron electron/make-icon.mjs`; writes build/icon.png (1024×1024).
// Electron draws it so Apple Color Emoji renders exactly as it does on the system.
import { app, BrowserWindow } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
// macOS icons sit on an 824px rounded square inside a 1024px canvas, with a soft shadow.
const html = `<!doctype html><html><body style="margin:0;width:1024px;height:1024px;background:transparent;display:grid;place-items:center">
<div style="width:824px;height:824px;border-radius:185px;display:grid;place-items:center;
  background:linear-gradient(180deg,#b9b9be,#8b8b91);
  box-shadow:0 10px 24px rgb(0 0 0 / 22%), inset 0 2px 0 rgb(255 255 255 / 35%), inset 0 -3px 6px rgb(0 0 0 / 12%)">
  <span style="font:520px/1 'Apple Color Emoji';transform:translateY(-118px)">🕳️</span>
</div></body></html>`

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: false, width: 1024, height: 1024, frame: false, transparent: true, backgroundColor: '#00000000',
    webPreferences: { offscreen: true },
  })
  window.webContents.setZoomFactor(1)
  await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  await new Promise(resolve => setTimeout(resolve, 500))
  const image = (await window.webContents.capturePage()).resize({ width: 1024, height: 1024, quality: 'best' })
  await mkdir(path.join(root, 'build'), { recursive: true })
  await writeFile(path.join(root, 'build/icon.png'), image.toPNG())
  console.log('wrote build/icon.png')
  app.quit()
})
