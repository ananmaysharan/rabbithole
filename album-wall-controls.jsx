import { createContext } from 'react'
import { DialRoot, useDialKitController } from 'dialkit'
import 'dialkit/styles.css'
import { wallControls, wallDefaults } from './album-wall.js'

export const AlbumWallSettings = createContext(wallDefaults)

export function AlbumWallControls({ children, visible }) {
  const dial = useDialKitController('Album wall', wallControls, {
    id: 'album-wall', persist: true,
    onAction: action => { if (action === 'reset') dial.resetValues() },
  })
  return <AlbumWallSettings.Provider value={dial.values}>
    {children}
    {visible && <DialRoot position="top-right" theme="light" defaultOpen={false} productionEnabled />}
  </AlbumWallSettings.Provider>
}
