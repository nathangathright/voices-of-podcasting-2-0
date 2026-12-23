import { Fragment, useState } from 'react'
import { EntityAvatar } from './EntityAvatar'
import { topicRows } from '../../lib/rankings'
import directory from '../../data/guests.generated.json'
import { formatTimestamp } from '../../lib/transcript'
import { getEpisodeDisplayTitle } from '../../lib/episode'
import type { Topic } from '../../lib/topics'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../catalyst/table'
import { SortButton } from './SortButton'

const columns = [
  { key: 'name', label: 'Topic' },
  { key: 'episodes', label: 'Episodes' },
  { key: 'passages', label: 'Mentions' },
] as const

export default function TopicsTable() {
  const [sort, setSort] = useState<keyof Topic>('episodes')
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc')
  const [expanded, setExpanded] = useState('')
  const rows = topicRows.slice().sort((a, b) => {
    const byName = a.name.localeCompare(b.name)
    const order = sort === 'name' ? byName : a[sort] - b[sort]
    return (direction === 'asc' ? order : -order) || byName
  })

  function toggle(key: keyof Topic) {
    setDirection(key === sort ? (direction === 'asc' ? 'desc' : 'asc') : key === 'name' ? 'asc' : 'desc')
    setSort(key)
  }

  return (
    <section aria-label="Topics" className="overflow-hidden lg:rounded-xl lg:ring-1 lg:ring-zinc-950/10 lg:dark:ring-white/10">
      <Table bleed className="max-sm:[&_tr>*]:px-2 max-sm:[&_tr>*:first-child]:pl-4 max-sm:[&_tr>*:last-child]:pr-4 max-sm:[&_table]:text-xs">
        <TableHead>
          <tr>
            {columns.map(({ key, label }) => (
              <TableHeader key={key} className={key === 'name' ? '' : 'text-right sm:w-36'}
                aria-sort={sort !== key ? 'none' : direction === 'asc' ? 'ascending' : 'descending'}>
                <SortButton label={label} isActive={sort === key} direction={direction}
                  align={key === 'name' ? 'left' : 'right'} onClick={() => toggle(key)} />
              </TableHeader>
            ))}
          </tr>
        </TableHead>
        <TableBody>
          {rows.map(row => {
            const { name, episodes, passages } = row
            const toggleExamples = () => setExpanded(expanded === name ? '' : name)
            const identity = (
              <>
                <EntityAvatar name={name} kind={row.kind} />
                <span className="min-w-0">
                  {name}
                  <span className="block text-xs font-normal text-zinc-500 dark:text-zinc-400">{row.kind}</span>
                </span>
              </>
            )
            return (
              <Fragment key={name}>
                <TableRow className="linked-row tap-tint font-medium tabular-nums">
                  <TableCell className="whitespace-normal wrap-anywhere">
                    {row.kind === 'Theme' ? (
                      <button className="row-target flex items-center gap-2 text-left sm:gap-3" aria-expanded={expanded === name}
                        onClick={toggleExamples}>{identity}</button>
                    ) : (
                      <a className="row-target flex items-center gap-2 sm:gap-3"
                        href={'/search/?in=transcripts&q=' + encodeURIComponent('"' + name + '"') +
                          (row.kind === 'Person' ? '&mentions=1' : '')}>
                        {identity}
                      </a>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{episodes.toLocaleString('en-US')}</TableCell>
                  <TableCell className="text-right">{passages.toLocaleString('en-US')}</TableCell>
                </TableRow>
                {row.examples && expanded === name && (
                  <TableRow>
                    <TableCell colSpan={3} className="whitespace-normal bg-zinc-950/3 dark:bg-white/3">
                      <ul aria-label={name + ' examples'}>
                        {row.examples.map(({episode, ms, excerpt}) => {
                          const item = directory.episodes.find(e => e.episodeId === episode)
                          if (!item) return null
                          return (
                            <li key={episode}>
                              <a className="tap-tint block rounded-lg p-3" href={item.pagePath + '?t=' + ms / 1000}>
                                <span className="font-medium">#{item.episodeNumber} {getEpisodeDisplayTitle(item.episodeNumber, item.title)} · {formatTimestamp(ms / 1000)}</span>
                                <p className="mt-1 text-zinc-600 dark:text-zinc-300">…{excerpt}</p>
                              </a>
                            </li>
                          )
                        })}
                      </ul>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
      <a href="/entities/credits.html" className="tap-tint block px-6 py-3 text-sm text-zinc-500 dark:text-zinc-400">Image credits</a>
    </section>
  )
}
