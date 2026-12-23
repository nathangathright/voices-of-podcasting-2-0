import directory from "../data/guests.generated.json";
import { statSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { episodeVttPath, readEpisodeVtt } from "./episodeVtt";
import { parseEnrichedVtt } from "./transcript";

const cachePath = ".cache/host-totals-v1.json";
type Totals = { words: number; minutes: number };
type Cache = Record<string, { source: string; totals: Record<string, Totals> }>;

async function readCache(): Promise<Cache> {
  try {
    return JSON.parse(await readFile(cachePath, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

function countHosts(vtt: string, hosts: Set<string>) {
  const totals: Record<string, Totals> = {};
  for (const block of parseEnrichedVtt(vtt)) {
    const name = block.sourceSpeakerKey;
    if (!name || !hosts.has(name)) continue;
    const total = totals[name] ??= { words: 0, minutes: 0 };
    total.minutes += (block.endSeconds - block.startSeconds) / 60;
    total.words += block.wordStartsMs?.length ?? block.text.trim().split(/\s+/).length;
  }
  return totals;
}

export async function buildLeaderboard(emit?: (path: string, text: string) => void) {
  const hosts = directory.speakers.filter(speaker => speaker.roleBucket === "host");
  const rows = [...directory.guests, ...hosts].map(speaker => ({
    ...speaker, lastHeard: 0, minutesSpoken: 0, wordsSpoken: 0, episodesAppeared: 0, unscored: 0,
  }));
  const byId = new Map(rows.map(row => [row.speakerId, row]));
  const hostsByName = new Map(rows.filter(row => row.roleBucket === "host").map(row => [row.displayName, row]));

  // Builds always refresh the cache. Dev can skip reading unchanged transcripts.
  const cache: Cache = emit ? {} : await readCache();
  const names = new Set(hostsByName.keys());
  const roster = JSON.stringify([...names]);
  let changed = false;
  for (const episode of directory.episodes) {
    const published = Date.parse(episode.publishedAt) || 0;
    for (const guest of episode.guests) {
      const row = byId.get(guest.speakerId);
      if (!row || row.roleBucket === "host") continue;
      if (guest.reviewStatus === "unscored") row.unscored++;
      row.minutesSpoken += guest.minutesSpoken;
      row.wordsSpoken += guest.wordsSpoken;
      row.episodesAppeared++;
      row.lastHeard = Math.max(row.lastHeard, published);
    }

    // Hosts are labeled in the transcripts but have no guest appearance records.
    if (!episode.transcriptMirrorUrl?.endsWith(".vtt")) continue;
    const { episodeId, transcriptMirrorUrl } = episode;
    const path = episodeVttPath(episodeId);
    const file = statSync(path, { throwIfNoEntry: false });
    const source = roster + (file ? [path, file.mtimeMs, file.size].join(":") : transcriptMirrorUrl);
    if (cache[episodeId]?.source !== source) {
      const vtt = await readEpisodeVtt(episodeId, transcriptMirrorUrl);
      emit?.(`transcripts/${episodeId}.vtt`, vtt);
      cache[episodeId] = { source, totals: countHosts(vtt, names) };
      changed = true;
    }
    for (const [name, total] of Object.entries(cache[episodeId].totals)) {
      const host = hostsByName.get(name)!;
      host.episodesAppeared++;
      host.lastHeard = Math.max(host.lastHeard, published);
      host.minutesSpoken += total.minutes;
      host.wordsSpoken += total.words;
    }
  }

  if (changed) {
    await mkdir(".cache", { recursive: true });
    const temp = `${cachePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(cache));
    await rename(temp, cachePath);
  }

  return rows.map(row => ({
    ...row,
    wpm: row.minutesSpoken > 0 && row.unscored < row.episodesAppeared
      ? Math.round(row.wordsSpoken / row.minutesSpoken)
      : null,
    minutesSpoken: Number(row.minutesSpoken.toFixed(2)),
  }));
}
