import * as Headless from '@headlessui/react'
import clsx from 'clsx'
import type React from 'react'

export function Toggle({
  checked,
  onChange,
  className,
  ...props
}: {
  checked: boolean
  onChange: (checked: boolean) => void
} & Omit<React.ComponentPropsWithoutRef<typeof Headless.Switch>, 'checked' | 'onChange'>) {
  return (
    <Headless.Switch
      checked={checked}
      onChange={onChange}
      {...props}
      className={clsx(
        className,
        'group relative inline-flex h-6 w-10 shrink-0 cursor-default rounded-full p-[3px] ring-1 ring-inset ring-zinc-950/10 transition duration-200 ease-out data-[checked]:bg-zinc-950 data-[checked]:ring-zinc-950 dark:bg-white/5 dark:ring-white/10 dark:data-[checked]:bg-white dark:data-[checked]:ring-white'
      )}
    >
      <span
        aria-hidden="true"
        className="size-4 rounded-full bg-white shadow-sm ring-1 ring-zinc-950/10 transition duration-200 ease-out group-data-[checked]:translate-x-4 dark:bg-zinc-900 dark:ring-white/10 dark:group-data-[checked]:bg-zinc-950"
      />
    </Headless.Switch>
  )
}
