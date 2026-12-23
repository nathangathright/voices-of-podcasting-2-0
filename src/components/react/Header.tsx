import { useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { SiteSearch } from './useSiteSearch'
import { githubRepositoryUrl, siteTitle } from '../../lib/site'
import { PlatformIcon } from './PlatformIcon'

export function Header({ search }: { search?: SiteSearch }) {
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState('')
  const query = search?.query ?? draft
  const setQuery = search?.update ?? setDraft

  return (
    <header className="border-b border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900">
      <div className="grid grid-cols-[minmax(2.5rem,1fr)_minmax(0,36rem)_minmax(2.5rem,1fr)] items-center gap-2 px-2 py-3 text-sm font-medium sm:px-6">
        <a href="/" aria-label={siteTitle}
          className="inline-flex items-center justify-self-start gap-2 rounded-lg p-1 text-lg font-semibold tracking-tight lg:-ml-1">
          <span className="hidden lg:inline">Voices of</span>
          <img src="/pc20.svg" width="32" height="32" alt="" className="size-7 dark:invert sm:size-8" />
        </a>
        <form role="search" action="/search/" className="relative min-w-0"
          onSubmit={search ? event => {
            event.preventDefault()
            if (!search.active) search.update('')
            input.current?.blur()
          } : undefined}>
          <button type="submit" aria-label="Search" className="tap-tint absolute inset-y-0 left-0 grid w-10 place-items-center rounded-lg text-zinc-500 dark:text-zinc-400">
            <Search aria-hidden="true" className="size-4" />
          </button>
          <input ref={input} type="search" name="q" aria-label="Search episodes, speakers and transcripts"
            placeholder="Search" autoComplete="off" maxLength={160}
            className="block w-full rounded-lg border border-zinc-950/10 bg-zinc-50 px-10 py-2 text-base font-normal sm:text-sm dark:border-white/10 dark:bg-white/5 [&::-webkit-search-cancel-button]:appearance-none"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query && (
            <button type="button" aria-label="Clear search"
              className="tap-tint absolute inset-y-0 right-0 grid w-10 place-items-center rounded-lg text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
              onClick={() => {
                setQuery('')
                input.current?.focus()
              }}>
              <X aria-hidden="true" className="size-4" />
            </button>
          )}
        </form>
        <a href={githubRepositoryUrl} target="_blank" rel="noreferrer"
          className="inline-flex items-center justify-self-end gap-2 rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 lg:px-3 dark:text-zinc-300 dark:hover:bg-white/5">
          <PlatformIcon platform="GitHub" className="size-4 shrink-0" />
          <span className="max-lg:sr-only">GitHub</span>
        </a>
      </div>
    </header>
  )
}
