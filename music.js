import { showGrid } from './pages.js'
import { buildLibrary, descriptionKey } from './music-library.js'

// A fresh checkout can open the library before the first personal import.
const files = import.meta.glob('./data/{music-plays,music-catalog,music-suggestions}.json', { eager: true, import: 'default' })
const history = files['./data/music-plays.json'] || { username: '', plays: [] }
const catalog = files['./data/music-catalog.json'] || { releases: {}, recordings: {} }
const candidates = files['./data/music-suggestions.json']?.songs || []
const suggestions = new Map(candidates.map(row => [descriptionKey(row), row.suggestion]))
// Discard personal matches saved by older versions when this account next opens the app.
try { localStorage.removeItem('marginalia:lastfm:matches:' + history.username.toLowerCase()) } catch {}
const albumTitles = files['./data/music-suggestions.json']?.albumTitles
const library = buildLibrary(history.plays, catalog, suggestions, albumTitles)
export const songCount = library.songs.size
const suggestionStatus = entry => entry.hasSuggestion ? 'Suggested match available' : 'No suggested match'
const tracklists = new Map()

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function button(label, click) {
  const node = element('button', label)
  node.type = 'button'
  node.onclick = () => click(node)
  return node
}

function musicBrainzLink(type, id, label) {
  const link = element('a', label)
  link.href = 'https://musicbrainz.org/' + type + '/' + encodeURIComponent(id)
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  return link
}

function artistByline(item, tab, currentArtist) {
  const byline = element('small')
  if (!item.artists?.length) byline.textContent = item.artist
  for (const credit of item.artists || []) {
    const artist = library.artists.get(credit.id)
    if (artist && artist !== currentArtist) {
      const link = button(credit.name, trigger => {
        page('artist-' + encodeURIComponent(artist.id), artist.name, trigger,
          body => musicHome(body, artist, tab))
      })
      link.className = 'artist-link'
      byline.append(link)
    } else byline.append(credit.name)
    byline.append(credit.join || '')
  }
  return byline
}

function card(item, click, tab = 'songs', currentArtist, note) {
  const node = element('div', '', 'grid-card song')
  const cover = element('div', '', 'song-cover')
  if (item.cover) {
    const image = new Image()
    image.alt = ''
    image.loading = 'lazy'
    image.onerror = () => image.remove()
    image.src = item.cover
    cover.append(image)
  }
  const title = click ? button(item.title, click) : element('span', item.title)
  title.className = 'music-title'
  const byline = artistByline(click ? item : { artist: item.artist }, tab, currentArtist)
  if (note) byline.append(' · ' + note)
  node.append(cover, title, byline)
  return node
}

function page(id, label, trigger, draw) {
  const view = showGrid({ id, label, heading: label, items: [], renderList: () => element('div') }, trigger)
  if (view.dataset.musicPage) return
  view.dataset.musicPage = 'true'
  draw(view.lastElementChild, view.querySelector('h2'))
}

function tracklist(releaseId) {
  if (!tracklists.has(releaseId)) {
    const pending = fetch('./api/album-tracks/' + releaseId + '?v=4').then(response => {
      if (!response.ok) throw new Error('Could not load tracklist')
      return response.json()
    }).catch(error => { tracklists.delete(releaseId); throw error })
    tracklists.set(releaseId, pending)
  }
  return tracklists.get(releaseId)
}

export function openSoundtrack(album, trigger) {
  albumPage(library.albums.get(album.id) || album, trigger)
}

function albumPage(album, trigger) {
  page('album-' + album.id, album.title, trigger, async (body, heading) => {
    const status = element('p', 'Loading tracks…')
    status.setAttribute('role', 'status')
    const artists = artistByline(album, 'albums')
    if (artists.textContent.trim()) heading.append(' - ', ...artists.childNodes)
    body.replaceChildren(status)
    if (!album.release) {
      status.textContent = 'No tracklist available for this album.'
      return
    }
    async function load() {
      status.replaceChildren('Loading tracks…')
      try {
        const tracks = await tracklist(album.release)
        const list = element('ol', '', 'song-list album-tracks')
        list.setAttribute('aria-label', 'Album tracklist')
        for (const track of tracks) {
          const song = library.songs.get(track.mbid)
          const row = element('li')
          const item = { title: track.number + '. ' + track.title, artist: track.artist, artists: track.artists ?? song?.artists, cover: album.cover }
          row.append(card(item, song && (node => songPage(song, node))))
          if (!song) row.setAttribute('aria-disabled', 'true')
          list.append(row)
        }
        const listed = new Set(tracks.map(track => track.mbid))
        const extras = [...library.songs.values()].filter(song => song.id && !listed.has(song.id)
          && song.entries.some(entry => entry.groupId === album.id))
        const rest = document.createDocumentFragment()
        if (extras.length) {
          const heard = element('ul', '', 'song-list')
          for (const song of extras.sort((a, b) => b.recent - a.recent)) {
            const row = element('li')
            row.append(card(song, node => songPage(song, node)))
            heard.append(row)
          }
          rest.append(element('h3', 'Also played on this album'), heard)
        }
        status.replaceWith(list, rest)
      } catch {
        status.replaceChildren('Couldn’t load this tracklist. ', button('Try again', load))
      }
    }
    await load()
  })
}

function songPage(song, trigger) {
  const entry = song.entries[0]
  page('song-' + encodeURIComponent(song.id || entry.source), song.title, trigger, body => {
    body.replaceChildren(artistByline(song, 'songs'))
    const match = element('p')
    if (song.id) match.append('Matched by ID · ', musicBrainzLink('recording', song.id, 'MusicBrainz recording'))
    else match.textContent = suggestionStatus(entry)
    body.append(match)
    const list = element('ul', '', 'play-history')
    const times = []
    for (const original of song.entries) {
      const album = library.albums.get(original.groupId)
      for (const time of original.times) times.push({ time, album, original })
    }
    for (const { time, album, original } of times.sort((a, b) => b.time - a.time)) {
      const row = element('li', new Date(time * 1000).toLocaleString())
      if (album) row.append(' · ', button(album.title, node => albumPage(album, node)))
      else if (original.album) row.append(' · ' + original.album)
      list.append(row)
    }
    body.append(element('h3', 'Last.fm plays'), list)
  })
}

function musicHome(body, artist, selectedTab = 'albums') {
  const collection = artist || library
  const prefix = body.closest('.page').id + '-'
  const tabs = document.querySelector('#music-tabs-template').content.cloneNode(true)
  const panel = element('div')
  body.replaceChildren(tabs, panel)
  const links = body.querySelectorAll('.music-tabs a')
  for (const link of links) {
    link.dataset.tab = link.hash.slice('#music-'.length)
    link.href = '#' + prefix + link.dataset.tab
  }
  function display() {
    const albums = selectedTab === 'albums'
    for (const link of links) {
      if (link.dataset.tab === selectedTab) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    panel.id = prefix + selectedTab
    panel.replaceChildren()
    if (albums) {
      const grid = element('div', '', 'media-grid')
      for (const album of [...collection.albums.values()].sort((a, b) => b.recent - a.recent)) {
        grid.append(card(album, node => albumPage(album, node), 'albums', artist))
      }
      panel.append(grid.children.length ? grid : element('p', 'No matched albums or EPs yet.'))
    } else {
      const list = element('ul', '', 'song-list')
      list.setAttribute('aria-label', 'Songs')
      for (const song of [...collection.songs.values()].sort((a, b) => b.recent - a.recent)) {
        const row = element('li')
        const entry = song.entries[0]
        const note = song.id ? '' : [entry.album, suggestionStatus(entry)].filter(Boolean).join(' · ')
        row.append(card(song, node => songPage(song, node), 'songs', artist, note))
        list.append(row)
      }
      panel.append(list.children.length ? list : element('p', artist ? 'No songs credited to this artist in your history.' : 'No imported plays yet.'))
    }
  }
  for (const link of links) link.onclick = event => {
    event.preventDefault()
    selectedTab = link.dataset.tab
    display()
    window.scrollTo(0, 0)
  }
  display()
}

export function openMusic(trigger) {
  page('music', 'Music', trigger, body => musicHome(body))
}
