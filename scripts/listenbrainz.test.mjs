import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeListen } from './listenbrainz.mjs'

const recording = '0238daaf-7cc9-4ac1-8cc8-508e793adbaa'
const release = '1a02df62-b702-432d-9fc4-06a793026961'
const other = '34b00c52-c5ce-4de7-8188-987c4089d05b'
const listen = { listened_at: 100, track_metadata: { artist_name: 'Artist', track_name: 'Track' } }

test('minimal listens retain their metadata without invented IDs or artwork', () => {
  assert.deepEqual(normalizeListen(listen), { time: 100, artist: 'Artist', title: 'Track', album: '',
    artistId: null, trackId: null, releaseId: null, cover: '' })
})

test('submitted recording and edition IDs take precedence over a conflicting ListenBrainz match', () => {
  const play = normalizeListen({ ...listen, track_metadata: { ...listen.track_metadata,
    additional_info: { recording_mbid: recording, release_mbid: release },
    mbid_mapping: { recording_mbid: other, release_mbid: other, release_group_mbid: other,
      caa_release_mbid: other, caa_id: 100, artists: [{ artist_mbid: other, artist_credit_name: 'Other' }] } } })
  assert.equal(play.trackId, recording)
  assert.equal(play.releaseId, release)
  assert.equal(play.releaseGroupId, undefined)
  assert.equal(play.artists, undefined)
  assert.equal(play.cover, '')
})
