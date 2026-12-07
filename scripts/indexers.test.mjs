import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { test } from 'node:test'

const run = promisify(execFile)
const mock = `
const reply = body => new Response(JSON.stringify(body));
globalThis.fetch = async input => {
  const url = new URL(input);
  if (process.env.FAIL_REQUEST) return new Response('', { status: 401 });
  if (url.searchParams.get('append_to_response') === 'credits') return reply({ overview: 'Movie overview', release_date: url.pathname.endsWith('/1') ? '2025-12-05' : '', credits: {
    cast: [{ id: 10 }, { id: 10 }],
    crew: [{ id: 20, job: 'Director' }, { id: 30, job: 'Co-Director' }, { id: 40, job: 'Producer' }],
  } });
  if (url.pathname.endsWith('/external_ids')) return reply({ imdb_id: 'tt123' });
  if (url.hostname === 'query.wikidata.org') {
    if (url.searchParams.get('query').includes('?article')) return reply({ results: { bindings: [
      { id: { value: '1' }, article: { value: 'https://en.wikipedia.org/wiki/One' } },
      { id: { value: '1' }, article: { value: 'https://en.wikipedia.org/wiki/One' } },
      { id: { value: '2' }, article: { value: 'https://en.wikipedia.org/wiki/Two' } },
      { id: { value: '2' }, article: { value: 'https://en.wikipedia.org/wiki/Another' } },
    ] } });
    return reply({ results: { bindings: [
      { id: { value: '1' }, film: { value: 'http://www.wikidata.org/entity/Q1' },
        album: { value: 'http://www.wikidata.org/entity/Q10' }, group: { value: 'album-1' } },
    ] } });
  }
  if (url.hostname === 'musicbrainz.org' && url.pathname === '/ws/2/release-group/album-1') return reply({
    title: 'Soundtrack', releases: [{ id: 'release-1', status: 'Official', date: '2000' }],
    'artist-credit': [{ name: 'Artist', artist: { id: 'artist-1' } }],
  });
  if (url.hostname === 'musicbrainz.org' && url.pathname === '/ws/2/url') return reply({ urls: [{
    resource: 'https://www.imdb.com/title/tt123/',
    relations: [{ 'type-id': '85b0a010-3237-47c7-8476-6fcefd4761af',
      release_group: { id: 'album-1', title: 'Soundtrack' } }],
  }] });
  throw new Error('Unexpected request: ' + url);
};
`

const cases = [
  {
    script: 'index-credits.mjs', file: 'watched-people.json', indent: undefined,
    expected: { 10: ['1', '2'], 20: ['1', '2'], 30: ['1', '2'] },
  },
  {
    script: 'index-wikipedia.mjs', file: 'wikipedia.json', indent: 2,
    expected: { 1: 'https://en.wikipedia.org/wiki/One' },
  },
  {
    script: 'index-soundtracks.mjs', file: 'soundtracks.json', indent: 2,
    expected: {
      films: {
        1: { wikidataId: 'Q1', soundtracks: [{ releaseGroupId: 'album-1', sources: [
          'http://www.wikidata.org/entity/Q10', 'https://www.imdb.com/title/tt123/',
        ] }] },
        2: { wikidataId: null, soundtracks: [{ releaseGroupId: 'album-1', sources: [
          'https://www.imdb.com/title/tt123/',
        ] }] },
      },
      albums: { 'album-1': { title: 'Soundtrack', release: 'release-1', artists: [{ id: 'artist-1', name: 'Artist', join: '' }], artist: 'Artist' } },
    },
  },
]

for (const { script, file, indent, expected } of cases) {
  test(`${script} preserves output and leaves it intact on request failure`, async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'rabbit-holes-index-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    await cp(new URL('./', import.meta.url), path.join(root, 'scripts'), { recursive: true })
    await cp(new URL('../credits.js', import.meta.url), path.join(root, 'credits.js'))
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}')
    const data = path.join(root, 'data')
    await mkdir(data)
    await writeFile(path.join(data, 'letterboxd.json'), JSON.stringify({ watched: [{ id: 1 }, { id: '1' }, { id: 2 }] }))
    const args = ['--import', 'data:text/javascript,' + encodeURIComponent(mock), path.join(root, 'scripts', script)]
    const env = { ...process.env, TMDB_API_KEY: 'fixture', FAIL_REQUEST: '' }
    await run(process.execPath, args, { env })
    const output = await readFile(path.join(data, file), 'utf8')
    assert.deepEqual(JSON.parse(output), expected)
    assert.equal(output, JSON.stringify(expected, null, indent) + '\n')
    await assert.rejects(run(process.execPath, args, { env: { ...env, FAIL_REQUEST: '1' } }))
    assert.equal(await readFile(path.join(data, file), 'utf8'), output)
    const files = ['letterboxd.json', file]
    if (script === 'index-credits.mjs') {
      files.push('movie-overviews.json', 'movie-release-dates.json')
      assert.deepEqual(JSON.parse(await readFile(path.join(data, 'movie-release-dates.json'))), { 1: '2025-12-05' })
      assert.deepEqual(JSON.parse(await readFile(path.join(data, 'movie-overviews.json'))),
        { 1: 'Movie overview', 2: 'Movie overview' })
    }
    assert.deepEqual((await readdir(data)).sort(), files.sort())
  })
}
