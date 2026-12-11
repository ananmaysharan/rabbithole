// Builds the standalone macOS app: `npm run package` writes release/rabbithole.app and a zip
// of it for downloading. The app carries the built site and its own server, and never any
// keys: cast and person pages use a TMDB key from tmdb.env in the app's data folder, if any.
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const out = path.join(root, 'release')
const run = (command, ...args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' })

// The desktop build keeps the full film diary but leaves out the private book list.
run('npx', 'vite', 'build', '--mode', 'desktop')

// Only what the app runs: the built site, the main process, the server routes and the
// public data they read. Dependencies are pruned to production ones by the packager.
const keep = [
  /^\/package\.json$/, /^\/dist(\/|$)/, /^\/electron(\/|$)/, /^\/node_modules(\/|$)/,
  /^\/(api|reading-article|read-publisher|album-tracks|tracks-from-release)\.mjs$/,
  /^\/scripts$/, /^\/scripts\/music-http\.mjs$/,
  /^\/data$/, /^\/data\/album-reviews\.json$/, /^\/data\/reading(\/|$)/,
]
// Tool binaries, Vite's cache and the site's own libraries (already bundled into dist) stay out.
const skip = /^\/node_modules\/(\.bin|\.vite|\.cache|@phosphor-icons|three|framer-motion|motion|motion-dom|motion-utils|react|react-dom|scheduler|d3-hierarchy)(\/|$)/
rmSync(out, { recursive: true, force: true })
const [folder] = await packager({
  dir: root, out, name: 'rabbithole', platform: 'darwin', arch: 'arm64', overwrite: true,
  appBundleId: 'com.ananmaysharan.rabbithole', icon: path.join(root, 'build/icon.icns'),
  appCategoryType: 'public.app-category.entertainment',
  ignore: file => file !== '' && (skip.test(file) || !keep.some(pattern => pattern.test(file))),
})
const bundle = path.join(folder, 'rabbithole.app')
// Not notarised: an ad-hoc signature lets it run on Apple silicon. Downloaded copies need
// a right-click › Open the first time.
run('codesign', '--force', '--deep', '--sign', '-', bundle)
run('ditto', '-c', '-k', '--keepParent', bundle, path.join(out, 'rabbithole-mac-arm64.zip'))
console.log('Built', bundle)
