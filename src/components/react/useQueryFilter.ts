import { startTransition, useDeferredValue, useEffect, useState } from 'react'

export function useQueryFilter(queryParam = 'q') {
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get(queryParam) ?? '')
  const deferredQuery = useDeferredValue(query)

  useEffect(() => {
    const syncFromUrl = () => {
      const url = new URL(window.location.href)
      const nextValue = url.searchParams.get(queryParam) ?? ''
      startTransition(() => {
        setQuery(nextValue)
      })
    }

    window.addEventListener('popstate', syncFromUrl)
    return () => window.removeEventListener('popstate', syncFromUrl)
  }, [queryParam])

  const updateQuery = (nextValue: string) => {
    setQuery(nextValue)
    const url = new URL(window.location.href)
    const trimmed = nextValue.trim()

    if (trimmed) {
      url.searchParams.set(queryParam, trimmed)
    } else {
      url.searchParams.delete(queryParam)
    }

    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }

  return {
    query,
    deferredQuery,
    setQuery: updateQuery,
  }
}
