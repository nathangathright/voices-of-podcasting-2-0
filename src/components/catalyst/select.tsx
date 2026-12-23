import clsx from 'clsx'
import type React from 'react'

export function Select({
  className,
  ...props
}: React.ComponentPropsWithoutRef<'select'>) {
  return (
    <div className="relative">
      <select
        {...props}
        className={clsx(
          className,
          'block w-full appearance-none rounded-lg border-0 bg-zinc-100 px-3 py-2 pr-10 text-sm font-medium text-zinc-900 ring-1 ring-inset ring-zinc-950/10 transition focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:bg-white/5 dark:text-white dark:ring-white/10 dark:focus:ring-white'
        )}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="currentColor"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-zinc-500 dark:text-zinc-400"
      >
        <path
          fillRule="evenodd"
          d="M4.22 6.22a.75.75 0 0 1 1.06 0L8 8.94l2.72-2.72a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L4.22 7.28a.75.75 0 0 1 0-1.06Z"
          clipRule="evenodd"
        />
      </svg>
    </div>
  )
}
