import { themeIcons } from '../../lib/themeIcons'
import images from '../../data/entity-images.json'
import { SpeakerAvatar } from './SpeakerAvatar'
import directory from '../../data/guests.generated.json'

const knownSpeakers = new Map(directory.speakers.map(s => [s.displayName, s]))
const entityImages = new Map<string, { src: string; contain: boolean; outline?: boolean }>(Object.entries(images))

export function EntityAvatar({ name, kind, size = "entity" }: { name: string; kind: string; size?: "entity" | "card" }) {
  const Icon = kind === 'Theme' ? themeIcons.get(name) : undefined
  const portrait = kind === 'Person' ? knownSpeakers.get(name)?.avatarUrl : undefined
  const image = entityImages.get(name)
  const outline = image?.outline ? image.src : undefined
  const iconSize = size === 'card' ? 'size-9' : 'size-5 sm:size-6'
  const mark = outline && (
    <span aria-hidden="true" className={`${iconSize} bg-current`} style={{ mask: `url("${outline}") center / contain no-repeat` }} />
  )
  return <SpeakerAvatar size={size} contain={!portrait && image?.contain}
    fallback={mark || (Icon && <Icon aria-hidden="true" className={size === 'card' ? 'size-8' : 'size-4 sm:size-5'} />)}
    speaker={{ displayName: name, avatarUrl: portrait || (outline ? undefined : image?.src) }} />
}
