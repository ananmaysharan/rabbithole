// The one thing the page can ask the desktop shell for: read a page in a real browser window.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('rabbithole', {
  readPage: (href, options) => ipcRenderer.invoke('read-page', href, options),
})
