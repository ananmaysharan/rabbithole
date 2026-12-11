// Brands the development copy of Electron as rabbithole: its name in the menu bar and Dock,
// and the hole-on-grey icon. Runs before `npm run app`, since reinstalling packages resets it.
// Builds build/icon.icns from build/icon.png (made by electron/make-icon.mjs) when needed.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin') process.exit(0)
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const png = path.join(root, 'build/icon.png')
const icns = path.join(root, 'build/icon.icns')
const bundle = path.join(root, 'node_modules/electron/dist/Electron.app/Contents')
const plist = path.join(bundle, 'Info.plist')
const run = (command, ...args) => execFileSync(command, args, { stdio: 'ignore' })

if (existsSync(png) && (!existsSync(icns) || statSync(icns).mtimeMs < statSync(png).mtimeMs)) {
  const set = path.join(root, 'build/icon.iconset')
  rmSync(set, { recursive: true, force: true })
  mkdirSync(set, { recursive: true })
  for (const size of [16, 32, 128, 256, 512]) {
    run('sips', '-z', String(size), String(size), png, '--out', path.join(set, `icon_${size}x${size}.png`))
    run('sips', '-z', String(size * 2), String(size * 2), png, '--out', path.join(set, `icon_${size}x${size}@2x.png`))
  }
  run('iconutil', '-c', 'icns', set, '-o', icns)
  rmSync(set, { recursive: true, force: true })
}

if (existsSync(plist)) {
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    try { run('plutil', '-replace', key, '-string', 'rabbithole', plist) } catch { /* Missing keys are fine. */ }
  }
  if (existsSync(icns)) copyFileSync(icns, path.join(bundle, 'Resources/electron.icns'))
  // Let macOS notice the new name and icon.
  try { run('touch', path.dirname(bundle)) } catch {}
}
