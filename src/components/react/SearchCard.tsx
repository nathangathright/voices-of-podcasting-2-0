import { formatCompactWords, formatSpeakingTime, formatWords } from '../../lib/social'
import { PlatformIcon } from './PlatformIcon'
import { SpeakerAvatar } from './SpeakerAvatar'
import type { LeaderboardRow } from './types'
import { EntityAvatar } from './EntityAvatar'
import { findRanking } from '../../lib/rankings'

export function SearchCard({ speaker, name }: { speaker?: LeaderboardRow; name: string }) {
  const ranking = speaker ? undefined : findRanking(name)
  if (!speaker && !ranking) return null
  const title = speaker?.displayName ?? ranking?.name
  const scored = speaker && speaker.episodesAppeared > speaker.unscored
  return (
    <section aria-label={title}
      className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-b border-zinc-950/10 bg-zinc-100/60 px-6 py-5 dark:border-white/10 dark:bg-white/5">
      <div className="flex items-center gap-3">
        {speaker && <SpeakerAvatar speaker={speaker} size="card" />}
        {ranking && <EntityAvatar name={ranking.name} kind={ranking.kind} size="card" />}
        <div>
          <div className="flex flex-wrap items-center gap-1">
            <h2 className="font-semibold text-zinc-950 dark:text-white">{title}</h2>
            {speaker?.socialLinks.map(link => (
              <a key={link.url} href={link.url} target="_blank" rel="noreferrer"
                aria-label={`${speaker.displayName} on ${link.platform}`} title={link.platform}
                className="tap-tint inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white">
                <PlatformIcon platform={link.platform} className="size-4" />
              </a>
            ))}
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {speaker?.title ?? ranking?.kind}
          </p>
        </div>
      </div>
      <dl className="ml-auto flex w-full justify-between gap-2 text-sm font-medium tabular-nums sm:w-auto sm:gap-6 sm:text-right lg:gap-8 [&_dt]:text-xs [&_dt]:font-normal [&_dt]:text-zinc-500 dark:[&_dt]:text-zinc-400">
        {ranking && (
          <>
            <div>
              <dt>Episodes</dt>
              <dd>{formatWords(ranking.episodes)}</dd>
            </div>
            <div>
              <dt>Mentions</dt>
              <dd>{formatWords(ranking.passages)}</dd>
            </div>
          </>
        )}
        {speaker && (
          <>
            <div>
              <dt>Time</dt>
              <dd>{scored ? formatSpeakingTime(speaker.minutesSpoken) : '—'}</dd>
            </div>
            <div>
              <dt>Words</dt>
              <dd title={scored ? formatWords(speaker.wordsSpoken) : undefined}>
                {scored ? formatCompactWords(speaker.wordsSpoken) : '—'}
              </dd>
            </div>
            <div>
              <dt>WPM</dt>
              <dd>{speaker.wpm ?? '—'}</dd>
            </div>
          </>
        )}
      </dl>
    </section>
  )
}
