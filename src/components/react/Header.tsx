import clsx from 'clsx'
import { ChartColumn, Podcast } from 'lucide-react'
import { githubRepositoryUrl, siteTitle } from '../../lib/site'
import { PlatformIcon } from './PlatformIcon'

export function Header({ path }: { path: string }) {
  const navItems = [
    { href: '/', label: 'Leaderboard', active: path === '/', icon: ChartColumn },
    { href: '/episodes/', label: 'Episodes', active: path.startsWith('/episodes/'), icon: Podcast },
  ]
  return (
    <header className="border-b border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-2 py-3 text-sm font-medium sm:px-6">
        <a href="/" aria-label={siteTitle}
          className="inline-flex items-center justify-self-start gap-2 rounded-lg p-1 text-lg font-semibold tracking-tight lg:-ml-1">
          <span className="hidden lg:inline">Voices of</span>
          <img src="/pc20.svg" width="32" height="32" alt="" className="size-7 dark:invert sm:size-8" />
        </a>
        <nav aria-label="Main" className="flex items-center gap-1 max-[350px]:text-xs">
          {navItems.map(({icon: Icon, ...item}) => (
            <a key={item.href} href={item.href} aria-current={item.active ? "page" : undefined}
              className={clsx("inline-flex items-center gap-1.5 rounded-lg px-2 py-2 transition-colors max-[350px]:gap-1 max-[350px]:px-1.5 sm:gap-2 sm:px-3",
                item.active ? "bg-zinc-100 text-zinc-950 dark:bg-white/10 dark:text-white" :
                "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5")}>
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <a href={githubRepositoryUrl} target="_blank" rel="noreferrer"
          className="inline-flex items-center justify-self-end gap-2 rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 lg:px-3 dark:text-zinc-300 dark:hover:bg-white/5">
          <PlatformIcon platform="github" className="size-4 shrink-0" />
          <span className="max-lg:sr-only">GitHub</span>
        </a>
      </div>
    </header>
  )
}
