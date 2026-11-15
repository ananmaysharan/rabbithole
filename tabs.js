const links = document.querySelectorAll('#view-tabs a')

const feed = document.querySelector('#feed-panel')
async function loadFeed() {
  try {
    const { populateFeed } = await import('./feed.js')
    populateFeed(feed)
  } catch {
    const retry = document.createElement('button')
    retry.textContent = 'Try again'
    retry.onclick = () => { feed.replaceChildren(); loadFeed() }
    feed.replaceChildren('Couldn’t load the feed. ', retry)
  }
}

function showView() {
  const selected = location.hash === '#feed-panel' ? '#feed-panel' : '#map-panel'
  for (const link of links) {
    const active = link.hash === selected
    document.querySelector(link.hash).hidden = !active
    if (active) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  if (selected === '#feed-panel') {
    feed.focus({ preventScroll: true })
    loadFeed()
  }
}

window.addEventListener('hashchange', showView)
showView()
