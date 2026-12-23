import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

export function episodeVttPath(episodeId: string) {
  // Local corrections take priority over the cached R2 baseline.
  const corrected = `src/data/corrections/${episodeId}.vtt`;
  return existsSync(`src/data/corrections/${episodeId}.json`) ? corrected : `.cache/vtt/output/${episodeId}.vtt`;
}

export function readEpisodeVtt(episodeId: string) {
  return readFile(episodeVttPath(episodeId), "utf8");
}
