// Desktop shell: runs the Vite app in a window, and reads linked pages in a real browser
// window so publishers treat the reader like any visitor. The reader never solves a bot
// check itself. When one appears while you open a page, its window is shown so you can.
import { app, BrowserWindow, ipcMain, Menu, net, session, shell } from 'electron'
import { JSDOM, VirtualConsole } from 'jsdom'
import { parseHTML } from 'linkedom'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isAppSite, isBotCheck, outcome, readDocument } from '../read-publisher.mjs'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
// rabbithole, not Electron: in the menu bar, the Dock and the app's own data folder.
app.setName('rabbithole')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const started = Date.now()
const trace = (...parts) => process.env.READER_TRACE && console.log(Date.now() - started + 'ms', ...parts)
let server

// Development runs the source through Vite. The packaged app serves the built site from
// dist, with the same routes, on a private port.
async function startSite() {
  if (!app.isPackaged) {
    const { createServer } = await import('vite')
    server = await createServer({ root, configFile: path.join(root, 'vite.config.mjs') })
    await server.listen()
    return server.resolvedUrls.local[0]
  }
  // Caches live in the app's data folder, and so does your own TMDB key if you add one
  // (a line `TMDB_API_KEY=…` in tmdb.env there); the app itself ships without one.
  process.env.RABBITHOLE_CACHE = app.getPath('userData')
  const tmdbKey = await readFile(path.join(app.getPath('userData'), 'tmdb.env'), 'utf8')
    .then(text => /^TMDB_API_KEY=(.*)$/m.exec(text)?.[1].trim(), () => undefined)
  const { serveApi } = await import('../api.mjs')
  const routes = []
  serveApi({ middlewares: { use: (prefix, handler) => routes.push(handler ? [prefix, handler] : ['', prefix]) } }, { tmdbKey })
  const site = path.join(root, 'dist')
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ico': 'image/x-icon' }
  server = createHttpServer((request, response) => {
    let index = 0
    // Connect's rules: a route sees the address with its own prefix removed.
    const next = () => {
      const [prefix, handler] = routes[index++] || []
      if (!handler) return sendFile()
      const url = request.url
      if (prefix && !(url === prefix || url.startsWith(prefix + '/') || url.startsWith(prefix + '?'))) return next()
      if (prefix) request.url = url.slice(prefix.length).replace(/^(?!\/)/, '/')
      handler(request, response, () => { if (prefix) request.url = url; next() })
    }
    const sendFile = () => {
      const pathname = decodeURIComponent(new URL(request.url, 'http://app').pathname)
      const file = path.join(site, pathname === '/' ? 'index.html' : pathname)
      if (!file.startsWith(site)) { response.statusCode = 404; return response.end() }
      readFile(file).then(body => {
        response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream')
        response.end(body)
      }, () => { response.statusCode = 404; response.end() })
    }
    next()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return 'http://127.0.0.1:' + server.address().port + '/'
}

async function openApp() {
  if (!app.isPackaged && process.platform === 'darwin') app.dock?.setIcon(path.join(root, 'build/icon.png'))
  const site = await startSite()
  const window = new BrowserWindow({
    width: 1280, height: 900, backgroundColor: '#ffffff', // the page has no background of its own; browsers show white
    webPreferences: { preload: path.join(root, 'electron/preload.cjs'), contextIsolation: true, sandbox: true, webviewTag: true },
  })
  // Links meant for a new tab open in your normal browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  // Reload with ⌘R (or View › Reload); ⇧⌘R reloads ignoring the cache.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', label: 'rabbithole' }, { role: 'editMenu' },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
  ]))
  await window.loadURL(new URL('feed.html', site).href)
  // Launched from a terminal, the window can open behind everything else. Bring it forward.
  window.show()
  app.focus({ steal: true })
}

// One cookie jar for every reader window, kept between launches, so a site you sign
// in to or pass a check on stays readable.
const checkHosts = /(^|\.)(challenges\.cloudflare\.com|hcaptcha\.com|recaptcha\.net|google\.com|gstatic\.com|archive\.(ph|today|is|li|md|vn))$/
const adHosts = /(^|\.)(doubleclick\.net|googlesyndication\.com|googletagservices\.com|googleadservices\.com|amazon-adsystem\.com|adnxs\.com|taboola\.com|outbrain\.com|criteo\.(com|net)|pubmatic\.com|rubiconproject\.com|openx\.net|sharethrough\.com|moatads\.com|scorecardresearch\.com|chartbeat\.(com|net)|quantserve\.com|casalemedia\.com|indexww\.com|teads\.tv|3lift\.com|smartadserver\.com|adsrvr\.org|bidswitch\.net|lijit\.com|sovrn\.com|yieldmo\.com|media\.net|fwmrm\.net|omnitagjs\.com|lemmadigital\.com|ipredictive\.com|clientgear\.com|loudecho\.ai|permutive\.(com|app)|connatix\.com|jwpcdn\.com|jwplayer\.com|krxd\.net|bluekai\.com|demdex\.net|everesttech\.net|adsafeprotected\.com|doubleverify\.com|cdn\.confiant-integrations\.net|piano\.io|tinypass\.com)$/
let readerReady = false
const readerContents = new Set()
function readerSession() {
  const reader = session.fromPartition('persist:reader')
  if (!readerReady) {
    readerReady = true
    // Present as the Chromium browser this is, without the app's own token.
    reader.setUserAgent(reader.getUserAgent().replace(/\s(Electron|rabbithole)\/\S+/g, ''))
    reader.setPermissionRequestHandler((contents, permission, allow) => allow(false))
    reader.on('will-download', (event, item) => item.cancel())
    // The reader only needs the words. Skip pictures, media, fonts and ad networks,
    // which is most of a publisher page's weight, but never a bot check's own frames.
    reader.webRequest.onBeforeRequest((details, respond) => {
      // Only the hidden reader windows skip pictures and ads. A page you're looking at in a
      // pop-up shares this session (and its sign-ins), but loads in full.
      if (!readerContents.has(details.webContentsId)) return respond({ cancel: false })
      const host = URL.parse(details.url)?.hostname || ''
      const check = checkHosts.test(host)
      const heavy = ['image', 'media', 'font'].includes(details.resourceType)
      const ad = adHosts.test(host) || (details.resourceType === 'subFrame' && !check && details.frameId !== 0)
      respond({ cancel: !check && (heavy || ad) })
    })
  }
  return reader
}

function parse(html, url) {
  const dom = new JSDOM(html, { url, virtualConsole: new VirtualConsole() })
  return { doc: dom.window.document, close: () => dom.window.close() }
}

// A busy page can stall a script call; never wait on one for long.
const run = (contents, code, fallback) => Promise.race([contents.executeJavaScript(code).catch(() => fallback), wait(4000).then(() => fallback)])

async function snapshot(contents) {
  // Wait for script-built pages to stop growing before reading them.
  let last = -1
  for (let i = 0; i < 10; i++) {
    const size = await run(contents, 'document.body ? document.body.innerText.length : 0', 0)
    if (size > 0 && size === last) break
    last = size
    await wait(500)
  }
  return { html: await run(contents, 'document.documentElement.outerHTML', ''), url: contents.getURL() }
}

// Read as soon as the document is ready, rather than after every ad and tracker has loaded.
function ready(window, href) {
  return new Promise(resolve => {
    window.webContents.once('dom-ready', resolve)
    window.loadURL(href).catch(() => {}).then(resolve)
    setTimeout(resolve, 15000)
  })
}

// `base` reads an archived copy as if it were the original page, so its links point at the real site.
async function readLive(href, interactive, base) {
  const window = new BrowserWindow({
    show: false, width: 1100, height: 860, title: 'Reading…',
    webPreferences: { session: readerSession(), sandbox: true, contextIsolation: true, backgroundThrottling: false },
  })
  const contents = window.webContents
  readerContents.add(contents.id)
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  try {
    await ready(window, href)
    trace('loaded')
    let page = await snapshot(contents)
    trace('snapshot', page.url, page.html.length)
    let { doc, close } = parse(page.html, page.url)
    if (isBotCheck(doc)) {
      close()
      if (!interactive) return {}
      // Hand the check to you, and carry on once the article has loaded.
      window.setTitle('Complete the check to keep reading')
      window.show()
      for (let waited = 0; ; waited += 1000) {
        if (window.isDestroyed() || waited > 180000) return {}
        await wait(1000)
        page = await snapshot(contents)
        ;({ doc, close } = parse(page.html, page.url))
        if (!isBotCheck(doc)) break
        close()
      }
    }
    trace('parsed')
    try { return { ...readDocument(doc, base || page.url, { trustText: true, live: !base }), url: base || page.url } } finally { close(); trace('read') }
  } finally {
    readerContents.delete(contents.id)
    if (!window.isDestroyed()) window.destroy()
  }
}

// A few reader windows at a time keeps memory in check while preloading. A page you
// tap gets a window straight away instead of waiting behind preloads.
let reading = 0
const waiting = []
async function inTurn(task, urgent) {
  if (urgent) return task()
  if (reading >= 3) await new Promise(resolve => waiting.push(resolve))
  reading++
  try { return await task() } finally { reading--; waiting.shift()?.() }
}

ipcMain.handle('read-page', (event, href, { interactive = true } = {}) => {
  const url = URL.parse(href)
  if (!url || !['https:', 'http:'].includes(url.protocol)) return {}
  return readWithArchive(url.href, interactive).catch(() => ({}))
})

// Fast path: ask for the page directly through the reader's own Chromium network stack
// (same cookies, same browser identity) and read the HTML as it arrives, with no
// rendering, scripts or ads. Most articles are complete in that first response.
function parseQuickly(html, url) {
  const { document } = parseHTML(html)
  Object.defineProperty(document, 'baseURI', { value: url })
  Object.defineProperty(document, 'documentURI', { value: url })
  return document
}
// Fetch through the reader's session, following redirects while noting each address, so the
// final one is known: an affiliate or short link can then be recognised as Instagram or Amazon.
// Stops early, without downloading the page, once it lands on an app site.
function fetchFollowing(href, stopAt) {
  return new Promise((resolve, reject) => {
    let url = href
    const request = net.request({ url: href, session: readerSession(), redirect: 'manual' })
    request.setHeader('Accept', 'text/html,application/xhtml+xml')
    const timer = setTimeout(() => { request.abort(); reject(new Error('timed out')) }, 8000)
    request.on('redirect', (status, method, next) => {
      url = next
      if (stopAt?.(url)) { clearTimeout(timer); request.abort(); resolve({ url, stopped: true }); return }
      request.followRedirect()
    })
    request.on('response', response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => {
        clearTimeout(timer)
        resolve({ url, status: response.statusCode, type: String(response.headers['content-type'] || ''), body: Buffer.concat(chunks) })
      })
      response.on('error', error => { clearTimeout(timer); reject(error) })
    })
    request.on('error', error => { clearTimeout(timer); reject(error) })
    request.end()
  })
}

async function readFetched(href, base) {
  if (!base && isAppSite(href)) return { kind: 'site', url: href }
  const result = await fetchFollowing(href, base ? null : isAppSite)
  const { url } = result
  if (result.stopped) return { kind: 'site', url }
  if (result.status < 200 || result.status >= 300 || !/html/i.test(result.type)) return { status: result.status }
  if (base && url === href) return {} // an archive that did not redirect to a snapshot
  const page = readDocument(parseQuickly(result.body.toString('utf8'), base || url), base || url, { trustText: true, live: !base })
  return { ...page, url }
}

// Pages that read well are kept on disk for a week, so they open instantly next time,
// even after restarting the app.
const cacheFolder = () => path.join(app.getPath('userData'), 'reader-cache')
const cacheFile = href => path.join(cacheFolder(), createHash('sha256').update(href).digest('hex') + '.json')
async function cached(href) {
  try {
    const saved = JSON.parse(await readFile(cacheFile(href), 'utf8'))
    if (Date.now() - saved.at < 7 * 24 * 60 * 60 * 1000) return saved.page
  } catch { /* Not read yet. */ }
}
async function remember(href, page) {
  try {
    await mkdir(cacheFolder(), { recursive: true })
    await writeFile(cacheFile(href), JSON.stringify({ at: Date.now(), page }))
  } catch { /* The cache is only a speed-up. */ }
}

// A page that has moved, died or blocks the reader may still have a Wayback copy.
// archive.today is left to the server, as it shows its own check to most visitors.
// Every source tried is recorded, so a failed page can be debugged.
const readers = new Map()
function readWithArchive(href, interactive) {
  // A tap on a page that is already being preloaded joins that read rather than starting over.
  const key = href + (interactive ? ' open' : '')
  if (!readers.has(key)) readers.set(key, readFresh(href, interactive).finally(() => readers.delete(key)))
  return readers.get(key)
}
async function readFresh(href, interactive) {
  const saved = await cached(href)
  if (saved) return { ...saved, attempts: [{ source: 'disk cache', url: href, result: 'article' }] }
  const attempts = []
  const attempt = async (source, url, read, limit) => {
    const started = Date.now()
    const page = await Promise.race([read().catch(error => ({ error: String(error) })), wait(limit).then(() => ({ timedOut: true }))])
    attempts.push({ source, url, result: (page.error || outcome(page)) + (page.status ? ' (' + page.status + ')' : ''), ms: Date.now() - started })
    return page
  }
  const done = page => { remember(href, page); return { ...page, attempts } }
  let page = await attempt('direct fetch', href, () => readFetched(href), 9000)
  // Not an article: the real page will be shown, so there is nothing more to try.
  if (page.html || page.kind === 'site') return done(page)
  // Rendered in a real window: for script-built pages, bot checks you can pass, and pages
  // that need the browser. Opening may wait on you to pass a check, so it gets longer.
  page = await attempt('desktop window', href, () => inTurn(() => readLive(href, interactive), interactive), interactive ? 200000 : 30000)
  if (page.html || page.kind === 'site') return done(page)
  // The newest capture is often just a redirect or the publisher's error page; an older one
  // usually still has the article. Try the newest, then one from around 2015.
  for (const when of ['2', '2015']) {
    const url = `https://web.archive.org/web/${when}id_/` + href
    const copy = await attempt('Wayback', url, () => readFetched(url, href), 12000)
    // An archived copy is only ever read as an article; a site is always shown at its real address.
    if (copy.html && copy.kind !== 'site') return done({ ...copy, archived: true, url: href })
  }
  return { ...page, timedOut: undefined, attempts }
}

// `npm run app -- --read <url>` reads one page in a hidden window, prints it, and quits.
const readOnly = process.argv.indexOf('--read')
if (readOnly !== -1) {
  app.whenReady().then(async () => {
    // Several addresses are read together, a few windows at a time, the way preloading does.
    const pages = await Promise.all(process.argv.slice(readOnly + 1).map(href =>
      readWithArchive(href, false).catch(error => ({ error: String(error) }))))
    for (const page of pages) console.log(JSON.stringify({ ...page, html: page.html && page.html.length + ' characters', excerpt: undefined }, null, 2))
    app.quit()
  })
} else app.whenReady().then(openApp)

// Listing pages open as the live site in a <webview>. Lock every one down: no app scripts,
// sandboxed, web addresses only, and pop-ups go to your normal browser.
app.on('web-contents-created', (event, contents) => {
  contents.on('will-attach-webview', (attach, preferences, params) => {
    delete preferences.preload
    Object.assign(preferences, { nodeIntegration: false, contextIsolation: true, sandbox: true })
    if (!/^https?:/.test(params.src)) attach.preventDefault()
  })
  if (contents.getType() === 'webview') contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
})
app.on('window-all-closed', async () => {
  if (readOnly !== -1) return
  await server?.close()
  app.quit()
})
