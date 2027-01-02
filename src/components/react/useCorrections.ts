import { useEffect, useRef, useState } from 'react'
import { parseEnrichedVtt, type TranscriptBlock } from '../../lib/transcript'
import type { Correction } from '../../lib/transcriptSelection'

/** True when the dev or preview server can save to project files. */
export const isLocalSite = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

export function useCorrections(episodeId: string, key: string, transcript: TranscriptBlock[]) {
  const [changes, setChanges] = useState<Correction[]>([])
  const [base, setBase] = useState(transcript)
  // A draft in this browser that could be saved to project files.
  const [unsaved, setUnsaved] = useState(false)
  const [busy, setBusy] = useState(true)
  const revision = useRef('')
  const local = useRef(false)
  const endpoint = '/__corrections/' + episodeId

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      let saved: Correction[] = []
      try {
        const draft = JSON.parse(localStorage.getItem(key) ?? '[]')
        if (Array.isArray(draft)) saved = draft
      } catch { /* Storage may be disabled. */ }
      local.current = isLocalSite()
      if (local.current) {
        try {
          const response = await fetch(endpoint, {signal:controller.signal})
          if (!response.ok) throw Error()
          const data = await response.json()
          if (controller.signal.aborted) return
          revision.current = data.revision
          if (data.base) {
            setBase(parseEnrichedVtt(data.base))
            saved = data.changes
          } else setUnsaved(saved.length > 0)
        } catch {
          if (controller.signal.aborted) return
        }
      }
      setChanges(saved)
      setBusy(false)
    }
    void load()
    return () => controller.abort()
  }, [key, endpoint])

  /** Resolves to true once the changes are saved. */
  async function store(next: Correction[]) {
    if (busy) return false
    if (local.current) {
      setBusy(true)
      try {
        if (!revision.current) throw Error()
        const response = await fetch(endpoint, {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({revision:revision.current, changes:next}),
        })
        // The file changed since it was loaded.
        if (response.status === 409) return false
        if (!response.ok) throw Error()
        revision.current = (await response.json()).revision
        setUnsaved(false)
        try { localStorage.removeItem(key) } catch { /* Disk is authoritative. */ }
      } catch {
        setUnsaved(true)
        setChanges(next)
        try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* In memory only. */ }
        return false
      } finally { setBusy(false) }
    } else {
      try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* In memory only. */ }
    }
    setChanges(next)
    return true
  }
  return {base, changes, store, busy, unsaved}
}
