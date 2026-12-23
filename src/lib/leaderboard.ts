import directory from "../data/guests.generated.json";
import { statSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { episodeVttPath, readEpisodeVtt } from "./episodeVtt";
import { parseEnrichedVtt } from "./transcript";

const cachePath = ".cache/speaker-totals-v2.json";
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

function countSpeakers(vtt: string) {
  const totals: Record<string, Totals> = Object.create(null);
  for (const block of parseEnrichedVtt(vtt)) {
    const name = block.sourceSpeakerKey;
    if (!name) continue;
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
  // Builds always refresh the cache. Dev can skip reading unchanged transcripts.
  const cache: Cache = emit ? {} : await readCache();
  let changed = false;
  for (const episode of directory.episodes) {
    const published = Date.parse(episode.publishedAt) || 0;
    const { episodeId } = episode;
    const path = episodeVttPath(episodeId);
    const file = statSync(path);
    const source = [path, file.mtimeMs, file.size].join(":");
    if (cache[episodeId]?.source !== source) {
      const vtt = await readEpisodeVtt(episodeId);
      emit?.(`transcripts/${episodeId}.vtt`, vtt);
      cache[episodeId] = { source, totals: countSpeakers(vtt) };
      changed = true;
    }
    // A recorded clip or a transcript-only label does not confer guest credit.
    for (const speaker of [...hosts, ...episode.guests]) {
      const row = byId.get(speaker.speakerId);
      if (!row) continue;
      const total = cache[episodeId].totals[speaker.displayName];
      if (!total && row.roleBucket === "host") continue;
      row.episodesAppeared++;
      row.lastHeard = Math.max(row.lastHeard, published);
      if (!total) row.unscored++;
      else {
        row.minutesSpoken += total.minutes;
        row.wordsSpoken += total.words;
      }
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
