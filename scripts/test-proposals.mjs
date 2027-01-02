import { test } from 'node:test'
import assert from 'node:assert/strict'
import { issueUrls, quote } from '../src/lib/proposals.ts'

const base = 'https://github.com/a/b/issues/new'
const read = url => Object.fromEntries(new URL(url).searchParams)

test('a few corrections fit in one issue', () => {
  const urls = issueUrls(base, 'Episode 1', ['link'], ['- one', '- two'])
  assert.deepEqual(urls.map(read), [{ title: 'Episode 1', body: 'link\n\n- one\n\n- two' }])
})

test('many corrections are divided between issues without losing any', () => {
  const items = Array.from({ length: 200 }, (_, i) => `- 1:06.509–1:10.589 · Adam Curry\n  Text: “Número ${i}”, he said.`)
  const urls = issueUrls(base, 'Episode 1', ['link'], items)
  assert.ok(urls.length > 1 && urls.every(url => url.length <= 7500))
  const issues = urls.map(read)
  assert.deepEqual(issues.map(issue => issue.title), urls.map((_, i) => `Episode 1 (${i + 1} of ${urls.length})`))
  assert.deepEqual(issues.flatMap(issue => issue.body.split('\n\n').slice(1)), items)
})

test('long quotes are shortened', () => {
  assert.equal(quote('just a few words'), 'just a few words')
  const long = Array.from({ length: 1000 }, (_, i) => i).join(' ')
  assert.equal(quote(long), '0 1 2 3 4 5 6 7 8 9 … 990 991 992 993 994 995 996 997 998 999')
})
