import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import yauzl from 'yauzl'

const mbid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : null

export function normalizeListen({ listened_at: time, track_metadata: meta }) {
  if (!Number.isSafeInteger(time) || time <= 0 || !meta?.artist_name?.trim() || !meta.track_name?.trim())
    throw new Error('Invalid listen in ListenBrainz history')
  const mapping = meta.mbid_mapping || {}
  const info = meta.additional_info || {}
  const trackId = mbid(info.recording_mbid) || mbid(mapping.recording_mbid)
  const mappedRelease = mbid(mapping.release_mbid)
  const releaseId = mbid(info.release_mbid) || mappedRelease
  const sameRecording = !trackId || trackId === mbid(mapping.recording_mbid)
  const artistIds = info.artist_mbids?.length ? info.artist_mbids : sameRecording && mapping.artist_mbids
  const sameEdition = !releaseId || releaseId === mappedRelease
  const coverId = (sameEdition || releaseId === mbid(mapping.caa_release_mbid)) && mbid(mapping.caa_release_mbid)
  const artists = trackId && sameRecording && mapping.artists?.map(a =>
    ({ id: mbid(a.artist_mbid), name: a.artist_credit_name, join: a.join_phrase || '' }))
  return { time, artist: meta.artist_name, title: meta.track_name, album: meta.release_name || '',
    artistId: artistIds?.length === 1 ? mbid(artistIds[0]) : null, trackId, releaseId,
    ...(releaseId && releaseId === mappedRelease && mbid(mapping.release_group_mbid) && { releaseGroupId: mapping.release_group_mbid }),
    ...(info.release_artist_name && { albumArtist: info.release_artist_name }),
    ...(artists?.length && artists.every(a => a.id && a.name) && { artists }),
    cover: coverId && Number.isSafeInteger(mapping.caa_id)
      ? 'https://coverartarchive.org/release/' + coverId + '/' + mapping.caa_id + '-250' : '' }
}

export async function readExport(path, username) {
  const archive = await yauzl.openPromise(path)
  const plays = []
  let owner
  try {
    for await (const entry of archive.eachEntry()) {
      if (entry.fileName === 'user.json') owner = JSON.parse(await text(await archive.openReadStreamPromise(entry))).username
      if (!/^listens\/\d{4}\/\d{1,2}\.jsonl$/.test(entry.fileName)) continue
      const stream = await archive.openReadStreamPromise(entry)
      for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
        if (line.trim()) plays.push(normalizeListen(JSON.parse(line)))
      }
    }
  } finally { archive.close() }
  if (owner !== username) throw new Error('Export belongs to a different ListenBrainz account')
  return plays.sort((a, b) => b.time - a.time)
}
