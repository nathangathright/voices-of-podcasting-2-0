// GitHub rejects longer links.
const longestUrl = 7500

/** Long quotes keep only their ends. The exact times identify the rest. */
export function quote(text: string) {
  const words = text.split(' ')
  return words.length > 40 ? [...words.slice(0, 10), '…', ...words.slice(-10)].join(' ') : text
}

/** Links to prefilled issues that hold all the items between them, in order. */
export function issueUrls(base: string, title: string, intro: string[], items: string[]): string[] {
  const link = (group: string[], suffix = '') => {
    const url = new URL(base)
    url.searchParams.set('title', title + suffix)
    url.searchParams.set('body', [...intro, ...group].join('\n\n'))
    return url.href
  }
  const groups: string[][] = [[]]
  for (const item of items) {
    const group = groups.at(-1)!
    if (group.length && link([...group, item], ' (99 of 99)').length > longestUrl) groups.push([item])
    else group.push(item)
  }
  return groups.map((group, i) => link(group, groups.length > 1 ? ` (${i + 1} of ${groups.length})` : ''))
}
