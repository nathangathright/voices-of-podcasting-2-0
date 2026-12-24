import { formatWords } from '../../lib/social'

const container = 'mx-auto flex max-w-md gap-1 rounded-xl p-1 text-sm font-medium'
const standalone = 'bg-zinc-100 max-lg:my-4 max-sm:mx-4 lg:mb-6 dark:bg-white/5'
const segment = 'flex-1 rounded-lg py-2 text-center text-zinc-600 hover:text-zinc-950 aria-current:bg-white aria-current:text-zinc-950 aria-current:shadow-sm dark:text-zinc-400 dark:hover:text-white dark:aria-current:bg-zinc-700 dark:aria-current:text-white'

type Props = {
  label: string
  items: { label: string; href: string; count?: number }[]
  current: string
  onSelect?: (href: string) => void
  /** Replaces the background and margins used outside a card. */
  className?: string
}

export function Segments({ label, items, current, onSelect, className = standalone }: Props) {
  return (
    <nav aria-label={label} className={`${container} ${className}`}>
      {items.map(item => (
        <a key={item.href} href={item.href} aria-current={item.href === current || undefined} className={segment}
          onClick={onSelect && (event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
            event.preventDefault()
            onSelect(item.href)
          })}>
          {item.label}
          {item.count !== undefined && (
            <span className="ml-1.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{formatWords(item.count)}</span>
          )}
        </a>
      ))}
    </nav>
  )
}
