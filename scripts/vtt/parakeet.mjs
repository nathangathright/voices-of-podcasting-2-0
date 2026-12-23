// npm install --prefix .cache/parakeet transcribe-cpp@0.6.0
// node scripts/vtt/parakeet.mjs 96 Alby Bumi getalby.com
import fs from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const { TranscribeModel } = await import(
  resolve(".cache/parakeet/node_modules/transcribe-cpp/dist/index.js")
)
const [episodeNumber, ...terms] = process.argv.slice(2)
if (!/^\d+$/.test(episodeNumber)) throw Error('Expected an episode number')
const key = 'pc20-' + episodeNumber
const dir = '.cache/parakeet/' + key
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'))
const episode = read('src/data/source/episodes/' + key + '.json')
const vocabulary = episode.guestAppearances.map(({ speakerId }) =>
  read('src/data/source/speakers/' + speakerId + '.json').displayName
).concat(terms)
const model = await TranscribeModel.load(process.env.PARAKEET_MODEL ??
  process.env.HOME + '/.t3/userdata/speech/models/parakeet-unified-en-0.6b-Q8_0.gguf')
if (!model.supports('vocabulary')) throw Error('Custom vocabulary unsupported')
const file = 'tools/boardroom/.cache/podcasting20/audio_wav/' + key + '.wav'
const buf = execFileSync('ffmpeg', ['-v','error','-i',file,'-f','f32le','-'], {maxBuffer: 1_500_000_000})
const pcm = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4)
fs.mkdirSync(dir, { recursive: true })
console.log(vocabulary)
let start = 0
while (start < pcm.length) {
  const limit = Math.min(pcm.length, start + 110 * 16000)
  let end = limit
  // Cut in the quietest 125 ms near the end of each window.
  if (limit < pcm.length) {
    let best = Infinity
    for (let t = limit - 12 * 16000; t <= limit; t += 160) {
      let power = 0
      for (let k = t - 2000; k < t; k++) power += pcm[k] * pcm[k]
      if (power < best) {
        best = power
        end = t - 1000
      }
    }
  }
  const result = await model.transcribe(pcm.subarray(start, end), {timestamps:'word', vocabulary})
  if (result.aborted || result.truncated || !result.words.length) throw Error('Incomplete audio at sample ' + start)
  fs.writeFileSync(dir + '/chunk-' + start + '.json', JSON.stringify({
    start: start / 16, end: end / 16, words: result.words
  }))
  start = end
}
model.dispose()
