import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import entities from '../src/data/entities.json' with { type: 'json' }
import images from '../src/data/entity-images.json' with { type: 'json' }

test('each organization, product and place has a standalone vector icon', () => {
  for (const name of [...entities.Organization, ...entities.Product, ...entities.Place]) {
    const image = images[name]
    assert.ok(image, name)
    assert.match(image.src, /^\/entities\/.+\.svg$/, name)
    const svg = readFileSync('public' + image.src, 'utf8')
    assert.match(svg, /<svg\b[^>]*\bviewBox=/, name)
    assert.doesNotMatch(svg, /<(image|script|foreignObject)\b|data:image/i, name)
    if (entities.Place.includes(name)) {
      assert.ok(image.outline, name)
      assert.match(svg, /fill="none"/, name)
    }
    if (image.outline) {
      assert.match(svg, /viewBox="0 0 24 24"/, name)
      assert.match(svg, /stroke="currentColor"/, name)
    }
  }
  assert.ok(images['App Store'].outline && images.Twitter.outline)
})

test('each theme has a distinct icon', async () => {
  const { themeIcons } = await import('../src/lib/themeIcons.ts')
  const { themes } = JSON.parse(readFileSync('src/data/topics.generated.json', 'utf8'))
  const icons = themes.map(({ name }) => {
    assert.ok(themeIcons.has(name), name)
    return themeIcons.get(name)
  })
  assert.equal(new Set(icons).size, themes.length)
})
