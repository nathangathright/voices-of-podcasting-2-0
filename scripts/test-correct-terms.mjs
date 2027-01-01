import assert from 'node:assert/strict'
import { test } from 'node:test'
import { termCorrections } from './correct-terms.mjs'

const voices = new Map([['Adam Curry', 'adam-curry'], ['Dave Jones', 'dave-jones']])
const stamp = ms => new Date(ms).toISOString().slice(11, 23)

// Each cue is [speaker, text], with words half a second apart.
function vtt(...cues) {
  let ms = 0
  return 'WEBVTT\n\n' + cues.map(([speaker, text]) => {
    const start = ms
    const words = text.split(' ').map((word, i) => (i ? `<${stamp(start + i * 500)}>` : '') + word)
    ms += words.length * 500
    return `${stamp(start)} --> ${stamp(ms)}\n<v ${speaker}>${words.join(' ')}</v>\n\n`
  }).join('')
}
const fixed = text => termCorrections(vtt(['Adam Curry', text]), voices).map(c => c.original + ' → ' + c.text)

test('known mishearings are corrected with their punctuation', () => {
  assert.deepEqual(fixed('I sent SATs through Ellen pay, from cotton gin.'),
    ['SATs → sats', 'Ellen pay, → LNPay,', 'cotton gin. → Cottongin.'])
  assert.deepEqual(fixed("Thanks. Booster gram from the pod father's phone"),
    ['Booster gram → Boostagram', "pod father's → Podfather's"])
  assert.deepEqual(fixed('go to true fans.fm or get Albie.com now'), ['true fans.fm → truefans.fm', 'get Albie.com → getalby.com'])
})

test('Podcast Index and its addresses are recognized', () => {
  assert.deepEqual(fixed('a donation to Pockets index. Post it on podcasting next dot social. Or podcast. index.org works'),
    ['Pockets index. → Podcast Index.', 'podcasting next dot social. → podcastindex.social.', 'podcast. index.org → podcastindex.org'])
  for (const text of ['the Apple Podcasts Index is separate', "Apple's podcasts index", 'I love this podcast. Index funds are fun', 'a pocket index card',
    'put the podcast next to social media', "that's the podcast. Next on social media",
    'podcasting next social media', 'I flew Kieran down for it', 'Dovi does the accounting']) assert.deepEqual(fixed(text), [], text)
})

test('correct text and ordinary uses are left alone', () => {
  assert.deepEqual(fixed('Sats are sats on Fountain and the Podcast Index with TrueFans'), [])
  assert.deepEqual(fixed('a chocolate fountain and 1000 true fans at a fireside chat about transistor radios'), [])
  assert.deepEqual(fixed('Chris last week had blueberry pie with Adam curry dot com'), [])
  assert.deepEqual(fixed('feeds from blueberry and Buzzsprout'), ['blueberry → Blubrry'])
})

test('corrections span cues but not speakers, and name the speaker and times', () => {
  assert.deepEqual(termCorrections(vtt(['Dave Jones', 'use pod'], ['Dave Jones', 'verse today']), voices),
    [{ start: 0.5, end: 1.5, original: 'pod verse', text: 'Podverse', speakerId: 'dave-jones' }])
  assert.deepEqual(termCorrections(vtt(['Dave Jones', 'use pod'], ['Adam Curry', 'verse today']), voices), [])
  assert.deepEqual(termCorrections(vtt(['Speaker 3', 'use pod verse']), voices), [])
})
