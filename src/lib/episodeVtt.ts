import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

export function episodeVttPath(episodeId: string) {
  // Local corrections take priority over the release archive. R2 is a fallback.
  const corrected = `src/data/corrections/${episodeId}.vtt`;
  return existsSync(corrected) ? corrected : `.cache/vtt/output/${episodeId}.vtt`;
}

export async function readEpisodeVtt(episodeId: string, downloadUrl: string) {
  const local = await readFile(episodeVttPath(episodeId), "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  let text = local;
  if (text === null) {
    const response = await fetch(downloadUrl);
    if (!response.ok) throw new Error(`Failed to fetch ${downloadUrl} (${response.status})`);
    text = await response.text();
  }
  return text;
}
