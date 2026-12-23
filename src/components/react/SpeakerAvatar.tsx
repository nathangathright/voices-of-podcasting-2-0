import { useState, type ReactNode } from 'react'
import { getInitials } from '../../lib/social'

type Props = {
  speaker: { displayName: string; avatarUrl?: string | null }
  fallback?: ReactNode
  stacked?: boolean
  contain?: boolean
  size?: keyof typeof sizes
}

const sizes = {
  entity: 'size-8 text-xs sm:size-10 sm:text-sm',
  default: 'size-10 text-sm',
  leaderboard: 'size-14 text-lg sm:max-lg:size-16 sm:max-lg:text-xl',
  card: 'size-16 text-xl',
  episode: 'size-18 text-2xl sm:size-20',
}

export function SpeakerAvatar({ speaker, fallback, contain = false, stacked = false, size = 'default' }: Props) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const src = speaker.avatarUrl
  const avatarStyle = stacked
    ? 'size-8 text-xs outline-white dark:outline-zinc-900'
    : `${sizes[size]} outline-black/10 dark:outline-white/10`

  return (
    <span className={`inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-100 font-medium text-zinc-700 outline -outline-offset-1 dark:bg-zinc-800 dark:text-zinc-300 ${avatarStyle}`}>
      {src && failedUrl !== src ? (
        <img
          src={src}
          alt={stacked ? speaker.displayName : ''}
          loading="lazy"
          referrerPolicy="no-referrer"
          className={`aspect-square size-full ${contain ? 'bg-white object-contain p-1.5' : 'object-cover'}`}
          onError={() => setFailedUrl(src)}
        />
      ) : fallback ?? getInitials(speaker.displayName)}
    </span>
  )
}
