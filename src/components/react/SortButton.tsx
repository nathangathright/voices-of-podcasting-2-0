import { Icon } from '@iconify/react'

export function SortButton({
  label,
  isActive,
  direction,
  onClick,
  align = 'left',
}: {
  label: string
  isActive: boolean
  direction: 'asc' | 'desc'
  onClick: () => void
  align?: 'left' | 'right'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex w-full items-center gap-1.5 font-medium transition hover:text-zinc-950 dark:hover:text-white ${
        align === 'right' ? 'justify-end text-right' : 'justify-start text-left'
      }`}
    >
      <span>{label}</span>
      {isActive ? (
        <Icon
          icon={direction === 'desc' ? 'hugeicons:arrow-down-02' : 'hugeicons:arrow-up-02'}
          className="size-4"
        />
      ) : null}
    </button>
  )
}
