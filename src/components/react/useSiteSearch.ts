import { useEffect, useState } from 'react'

function readLocation() {
  const params = new URLSearchParams(location.search)
  const path = location.pathname.replace(/\/+$/, '') + '/'
  const scope = params.get('in')
  return {
    scope: scope === 'episodes' || scope === 'transcripts' ? scope : '',
    active: path === '/search/' || path === '/episodes/',
    query: params.get('q') ?? '',
    mentions: params.get('mentions') ?? '',
    speaker: params.get('speaker') ?? '',
  }
}

export function useSiteSearch() {
  const [state, setState] = useState(readLocation)

  useEffect(() => {
    const sync = () => setState(readLocation())
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  function href(scope: string, { query, mentions, speaker } = state) {
    const url = new URL('/search/', location.origin)
    if (scope) url.searchParams.set('in', scope)
    if (query.trim()) url.searchParams.set('q', query.trim())
    if (mentions) url.searchParams.set('mentions', mentions)
    if (speaker) url.searchParams.set('speaker', speaker)
    return url.pathname + url.search
  }

  function update(query: string, mentions = '', speaker = '') {
    const url = href(state.scope, { ...state, query, mentions, speaker })
    // Back returns to the originating leaderboard in a single step.
    if (state.active) history.replaceState(null, '', url)
    else history.pushState(null, '', url)
    setState({ ...state, active: true, query, mentions, speaker })
  }

  return {
    ...state,
    update,
    href,
    select(href: string) {
      history.replaceState(null, '', href)
      setState(readLocation())
    },
    clearSpeaker: () => update(state.query, state.mentions),
  }
}

export type SiteSearch = ReturnType<typeof useSiteSearch>
