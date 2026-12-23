import {
  siBluesky, siFacebook, siGithub, siInstagram, siMastodon,
  siPatreon, siThreads, siX, siYoutube,
} from 'simple-icons'
import { Link2 } from 'lucide-react'

const icons = new Map([
  ['Bluesky', siBluesky.path],
  ['Facebook', siFacebook.path],
  ['GitHub', siGithub.path],
  ['Instagram', siInstagram.path],
  // Simple Icons 11.15.0, before the LinkedIn mark was removed.
  ['LinkedIn', 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z'],
  ['Mastodon', siMastodon.path],
  ['Nostr', 'M2 22V7q0-3 4-3h2L7 1q2 0 4 3h2q8 0 9 8h-6q-4 0-4 5v5H8q0-7-2-13-1-2-1 0 1 6 1 13ZM16 8.5a1.6 1.6 0 1 0-3.2 0 1.6 1.6 0 0 0 3.2 0'],
  ['Patreon', siPatreon.path],
  ['Threads', siThreads.path],
  ['X', siX.path],
  ['YouTube', siYoutube.path],
])

export function PlatformIcon({ platform, className }: { platform: string; className: string }) {
  const path = icons.get(platform)
  if (!path) return <Link2 aria-hidden="true" className={className} />
  return (
    <svg viewBox="0 0 24 24"
      fill="currentColor" aria-hidden="true" className={className}>
      <path d={path} />
    </svg>
  )
}
