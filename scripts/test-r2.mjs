import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hash, mirror, prepareTranscripts } from './prepare-transcripts.mjs'

test('restore only missing R2 files, verify cached files and keep local edits', async t => {
  const root = mkdtempSync(join(tmpdir(), 'voices-r2-'))
  const cwd = process.cwd()
  t.after(() => { process.chdir(cwd); rmSync(root, {recursive:true, force:true}) })
  process.chdir(root)
  const base = 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n<v Adam Curry>one <00:00:00.500>two</v>\n\n'
  const id = 'pc20-501'
  const pin = mirror(id, hash(base))
  const records = new Map([[id, {episodeId:id, ...pin}]])
  const directory = {speakers:[], episodes:[{episodeId:id}]}
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, pin.transcriptMirrorUrl)
    return new Response(base)
  })
  await prepareTranscripts(directory, records)
  assert.equal(directory.episodes[0].transcriptWords, 2)
  await prepareTranscripts(directory, records)
  assert.equal(fetch.mock.callCount(), 1)
  const file = `.cache/vtt/output/${id}.vtt`
  writeFileSync(file, 'local edit')
  await assert.rejects(prepareTranscripts(directory, records), /Unexpected baseline/)
  assert.equal(readFileSync(file, 'utf8'), 'local edit')
  assert.equal(fetch.mock.callCount(), 1)
})
