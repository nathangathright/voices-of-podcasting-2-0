import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { localCorrections } from './local-corrections.mjs'
import { parseEnrichedVtt, parseMentionTags } from '../src/lib/transcript.ts'

test('local correction round trip, conflict protection and undo', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pc20-'))
  const middleware = localCorrections(root)
  const server = createServer((req,res) => middleware(req,res,() => res.writeHead(404).end()))
  t.after(() => { server.close(); rmSync(root,{recursive:true,force:true}) })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + '/__corrections/pc20-96'
  mkdirSync(join(root,'.cache/vtt/output'),{recursive:true})
  mkdirSync(join(root,'src/data'),{recursive:true})
  const base = join(root,'.cache/vtt/output/pc20-96.vtt')
  const output = join(root,'src/data/corrections/pc20-96.vtt')
  const original = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Adam Curry>Hello <00:00:02.000>world <00:00:03.000>again</v>\n\n'
  writeFileSync(base,original)
  writeFileSync(join(root,'src/data/guests.generated.json'),JSON.stringify({speakers:[{speakerId:'dave',displayName:'Dave Jones'}]}))
  const get = async () => (await fetch(url)).json()
  const post = (revision,changes,from=origin) => fetch(url,{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify({changes,revision})})
  const {revision} = await get()
  const change = {start:2,end:3,original:'world',text:'you & me',speakerId:'dave'}
  assert.equal((await post(revision,[change],'https://example.org')).status,403)
  assert.equal((await post(revision,[{...change,original:'wrong'}])).status,422)
  assert.equal((await post(revision,[change])).status,200)
  const saved = await get()
  assert.deepEqual(saved.changes,[change])
  assert.equal(saved.base,original)
  const blocks = parseEnrichedVtt(readFileSync(output,'utf8'))
  assert.deepEqual(blocks.map(b=>b.text),['Hello','you & me','again'])
  assert.equal(blocks[1].sourceSpeakerKey,'Dave Jones')
  assert.equal(blocks[1].endSeconds,3)
  assert.equal((await post(revision,[])).status,409)
  let current = saved.revision
  for (const [speakerId, label] of [['recording:dave', 'Dave Jones (recording)'], ['soundbite', 'Recorded audio']]) {
    const clip = {...change, speakerId, text: change.original}
    assert.equal((await post(current,[clip])).status,200)
    const reloaded = await get()
    assert.deepEqual(reloaded.changes, [clip])
    const passage = parseEnrichedVtt(readFileSync(output,'utf8'))[1]
    assert.equal(passage.sourceSpeakerKey, label)
    assert.deepEqual(passage.wordStartsMs, [2000])
    current = reloaded.revision
  }
  assert.equal((await post(current,[{...change, speakerId:'recording:missing'}])).status,422)
  const mention = {start:2,end:3,original:'world',mention:'dave'}
  for (const invalid of [{...mention, mention:'missing'}, {...mention, mention:'recording:dave'}, {...mention, mention:'soundbite'}, {...mention, original:'wrong'}, {...mention, end:2}]) {
    assert.equal((await post(current,[invalid])).status,422)
  }
  const tags = [mention, {start:1,end:2,original:'Hello',mention:null}]
  assert.equal((await post(current,[...tags, {...change, text:'word', speakerId:'dave'}])).status,200)
  const tagged = await get()
  assert.deepEqual(tagged.changes.slice(0,2),tags)
  const vtt = readFileSync(output,'utf8')
  assert.deepEqual(parseMentionTags(vtt),[{startMs:2000,endMs:3000,speakerId:'dave'},{startMs:1000,endMs:2000,speakerId:null}])
  assert.deepEqual(parseEnrichedVtt(vtt).map(b=>b.text),['Hello','word','again'])
  current = tagged.revision
  assert.equal((await post(current,[])).status,200)
  assert.equal(existsSync(output),false)
  assert.equal(readFileSync(base,'utf8'),original)
  assert.deepEqual((await get()).changes,[])
})
