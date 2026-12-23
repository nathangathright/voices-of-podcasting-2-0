import { Skeleton, SkeletonBox } from 'skullet/react'
import directory from '../../data/guests.generated.json'
import EpisodesTable from './EpisodesTable'
import LeaderboardTable from './LeaderboardTable'

// Only measure a screenful. Sample values never enter the live tables.
const sample = directory.speakers.slice(0, 12).map((speaker, i) => ({
  ...speaker, avatarUrl: '/pc20.svg', lastHeard: Date.now(), unscored: 0,
  minutesSpoken: 75 + i, wordsSpoken: 12000 + i, wpm: 160, episodesAppeared: 2,
}))

export function DirectoryLoading({ episodes }: { episodes: boolean }) {
  return (
    <Skeleton loading label={episodes ? 'Loading episodes' : 'Loading leaderboard'}>
      {episodes
        ? <EpisodesTable speakers={sample} episodes={directory.episodes.slice(0, 16)} />
        : <LeaderboardTable leaderboard={sample} builtAt={Date.now()} />}
    </Skeleton>
  )
}

export function TranscriptLoading({ count }: { count: number }) {
  const preview = (
    <div className="mx-auto max-w-3xl">
      <div className="-mx-2 flex overflow-hidden pt-5 pb-6">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="flex w-28 shrink-0 flex-col items-center gap-2 sm:w-36">
            <SkeletonBox width="var(--avatar)" height="var(--avatar)" className="aspect-square [--avatar:4.5rem] sm:[--avatar:5rem]" radius="50%" />
            <SkeletonBox width={88} height={14} />
            <SkeletonBox width={60} height={11} />
          </div>
        ))}
      </div>
      {[5, 3, 6].map(lines => (
        <div key={lines} className="pt-7">
          <div className="flex items-center gap-3">
            <SkeletonBox className="aspect-square" width={32} height={32} radius="50%" />
            <SkeletonBox width={126} height={15} />
          </div>
          <div className="mt-3 flex flex-col gap-3 pl-11 sm:pl-12">
            {Array.from({ length: lines }, (_, i) => (
              <SkeletonBox key={i} width={i === lines - 1 ? '54%' : i % 2 ? '94%' : '100%'} height={16} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
  return <><span role="status" className="sr-only">Loading transcript</span><Skeleton loading skeleton={preview}>{null}</Skeleton></>
}
