// Preserve literal searches from existing mentions=all links.
export function mentionQuery(q: string, mode = '', speaker?: { roleBucket: string; displayName: string }) {
  if (mode === 'all') return { query: q, mentions: '' }
  if (speaker?.roleBucket === 'guest' && (!mode || mode === 'outside')) {
    return { query: '"' + speaker.displayName + '"', mentions: 'outside' }
  }
  return { query: q, mentions: mode }
}
