import { siGithub, siMastodon, siX } from 'simple-icons'

const icons = { github: siGithub, mastodon: siMastodon, x: siX }

export function PlatformIcon({ platform, className }: {
  platform: keyof typeof icons
  className: string
}) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d={icons[platform].path} />
    </svg>
  )
}

export function getPlatform(url: string) {
  const host = new URL(url).hostname.toLowerCase()

  if (host === 'github.com' || host.endsWith('.github.com')) {
    return 'github'
  }

  if (host === 'x.com' || host.endsWith('.x.com')) {
    return 'x'
  }

  return 'mastodon'
}
