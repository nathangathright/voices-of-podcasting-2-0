import { search } from '../../src/lib/search'

type Database = {
  prepare(sql: string): {
    bind(...values: (string | number)[]): { all<T>(): Promise<{ results: T[] }> }
  }
}

export function onRequestGet({request, env}: {request: Request; env: {SEARCH: Database}}) {
  return search(new URL(request.url).searchParams, async <T>(sql: string, values: (string | number)[]) =>
    (await env.SEARCH.prepare(sql).bind(...values).all<T>()).results)
}
