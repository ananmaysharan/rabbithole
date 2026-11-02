const links = document.querySelectorAll('#view-tabs a')

function showView() {
  const selected = location.hash === '#feed-panel' ? '#feed-panel' : '#map-panel'
  for (const link of links) {
    const active = link.hash === selected
    document.querySelector(link.hash).hidden = !active
    if (active) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
}

window.addEventListener('hashchange', showView)
showView()
