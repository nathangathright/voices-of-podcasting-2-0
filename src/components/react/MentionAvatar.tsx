import { useState } from 'react'
import { getInitials } from '../../lib/social'

/**
 * An avatar before a speaker's name in a transcript. Corrections and word timing measure the
 * transcript's text, so the initials are drawn with CSS instead of adding any.
 */
export function MentionAvatar({ speaker }: { speaker: { displayName: string; avatarUrl?: string | null } }) {
  const [failed, setFailed] = useState(false)
  return (
    <a href={`/search/?q=${encodeURIComponent(speaker.displayName)}`} aria-label={speaker.displayName} title={speaker.displayName}
      draggable={false} data-initials={getInitials(speaker.displayName)} onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      className={`mr-1 inline-flex size-[1.25em] select-none items-center justify-center overflow-hidden rounded-full bg-zinc-100 align-[-0.25em] outline -outline-offset-1 outline-black/10 hover:outline-2 hover:outline-blue-500 focus-visible:outline-2 focus-visible:outline-blue-500 dark:bg-zinc-800 dark:outline-white/10 ${failed || !speaker.avatarUrl ? 'before:text-[0.5em] before:font-medium before:content-[attr(data-initials)]' : ''}`}>
      {speaker.avatarUrl && !failed && (
        <img src={speaker.avatarUrl} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer"
          className="size-full object-cover" onError={() => setFailed(true)} />
      )}
    </a>
  )
}
