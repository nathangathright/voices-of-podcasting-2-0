import { SpeakerAvatar } from './SpeakerAvatar'
import type { EpisodeGuest } from './types'

export function AvatarStack({ guests, maxVisible = 4 }: { guests: EpisodeGuest[]; maxVisible?: number }) {
  const visibleGuests = guests.slice(0, maxVisible)
  const overflowCount = Math.max(guests.length - maxVisible, 0)

  return (
    <div className="flex items-center">
      <div className="flex -space-x-3">
        {visibleGuests.map((guest) => (
          <span key={guest.speakerId} title={guest.displayName} aria-label={guest.displayName} className="relative inline-flex aspect-square rounded-full">
            <SpeakerAvatar speaker={guest} stacked />
          </span>
        ))}
      </div>
      {overflowCount > 0 && <span className="ml-3 text-xs font-medium text-zinc-500 dark:text-zinc-400">+{overflowCount}</span>}
    </div>
  )
}
