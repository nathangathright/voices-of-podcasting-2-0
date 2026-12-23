import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const EPISODES_DIR = path.resolve(PROJECT_ROOT, "src/data/source/episodes");
const WRANGLER_BIN = path.resolve(PROJECT_ROOT, "node_modules/.bin/wrangler");

const bucket = process.env.R2_TRANSCRIPTS_BUCKET;
const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL;
const prefix = process.env.R2_TRANSCRIPTS_PREFIX ?? "transcripts";

if (!bucket) {
  console.error("Missing required env var: R2_TRANSCRIPTS_BUCKET");
  process.exit(1);
}

const args = process.argv.slice(2);
const options = {
  episodeIds: new Set(),
  force: false,
  limit: null,
  dryRun: false,
};

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--episode-id") {
    options.episodeIds.add(args[index + 1]);
    index += 1;
    continue;
  }
  if (arg === "--limit") {
    options.limit = Number.parseInt(args[index + 1], 10);
    index += 1;
    continue;
  }
  if (arg === "--force") {
    options.force = true;
    continue;
  }
  if (arg === "--dry-run") {
    options.dryRun = true;
    continue;
  }
  throw new Error(`Unknown argument: ${arg}`);
}

function normalizePublicBaseUrl(url) {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

function validateVtt(text, episodeId) {
  const [header, ...cues] = text.trimEnd().split("\n\n");
  const pattern = /^(\d{2}:[0-5]\d:[0-5]\d\.\d{3}) --> (\d{2}:[0-5]\d:[0-5]\d\.\d{3})\n<v ([^<>\n]+)>(.+)<\/v>$/;
  if (header !== "WEBVTT" || !cues.length) throw new Error(`Empty or invalid WebVTT for ${episodeId}`);
  let previousEnd = "00:00:00.000";
  for (const [index, cue] of cues.entries()) {
    const match = pattern.exec(cue);
    if (!match || !match[3].trim() || match[1] < previousEnd || match[1] >= match[2]) {
      throw new Error(`Invalid word or speaker in ${episodeId}, cue ${index + 1}`);
    }
    const [first, ...rest] = match[4].split(" ");
    if (!/^[^<>\s]+$/.test(first)) throw new Error(`Invalid first word in ${episodeId}, cue ${index + 1}`);
    let time = match[1];
    for (const token of rest) {
      const word = /^<(\d{2}:[0-5]\d:[0-5]\d\.\d{3})>[^<>\s]+$/.exec(token);
      if (!word || word[1] <= time || word[1] >= match[2]) {
        throw new Error(`Invalid inline timestamp in ${episodeId}, cue ${index + 1}`);
      }
      time = word[1];
    }
    previousEnd = match[2];
  }
}

function runWrangler(argumentsList) {
  const result = spawnSync(WRANGLER_BIN, argumentsList, {
    cwd: PROJECT_ROOT,
    stdio: "inherit",
    env: process.env,
  });

  if (result.status !== 0) {
    throw new Error(`Wrangler command failed: ${argumentsList.join(" ")}`);
  }
}

if (!options.dryRun) runWrangler(["whoami"]);

const episodeFileNames = (await fs.readdir(EPISODES_DIR))
  .filter((fileName) => fileName.endsWith(".json"))
  .sort((left, right) => left.localeCompare(right));

const selected = [];
for (const fileName of episodeFileNames) {
  const filePath = path.join(EPISODES_DIR, fileName);
  const payload = JSON.parse(await fs.readFile(filePath, "utf8"));
  if (options.episodeIds.size > 0 && !options.episodeIds.has(payload.episodeId)) {
    continue;
  }
  const sameDestination =
    (!payload.transcriptMirrorBucket || payload.transcriptMirrorBucket === bucket) &&
    payload.transcriptMirrorKey === `${prefix}/${payload.episodeId}.vtt`;
  if (!options.force && payload.transcriptStatus === "mirrored" && sameDestination) {
    continue;
  }
  if (!payload.transcriptOrigin && !payload.transcriptSourceUrl) continue;
  if (payload.transcriptStatus === "missing" && !options.force && !options.episodeIds.has(payload.episodeId)) {
    continue;
  }
  selected.push({ filePath, payload });
}

const queue = options.limit == null ? selected : selected.slice(0, options.limit);
const baseUrl = publicBaseUrl ? normalizePublicBaseUrl(publicBaseUrl) : null;
let mirrored = 0;

for (const { filePath, payload } of queue) {
  const filename = `${payload.episodeId}.vtt`;
  const corrected = path.join(PROJECT_ROOT, "src/data/corrections", filename);
  const file = existsSync(corrected) ? corrected : path.join(PROJECT_ROOT, ".cache/vtt/output", filename);
  validateVtt(await fs.readFile(file, "utf8"), payload.episodeId);
  const key = `${prefix}/${filename}`;
  if (!options.dryRun) {
    runWrangler(["r2", "object", "put", `${bucket}/${key}`, "--remote", "--file", file,
      "--content-type", "text/vtt; charset=utf-8"]);
  }

  payload.transcriptMirrorBucket = bucket;
  payload.transcriptMirrorKey = key;
  payload.transcriptMirrorUrl = baseUrl ? `${baseUrl}/${key}` : null;
  payload.transcriptStatus = "mirrored";

  if (!options.dryRun) {
    await fs.writeFile(filePath, JSON.stringify(payload, null, 2) + "\n");
  }

  mirrored += 1;
  console.log(`${options.dryRun ? "Prepared" : "Mirrored"} ${payload.episodeId} -> ${key}`);
}

console.log(`${options.dryRun ? "Prepared" : "Mirrored"} ${mirrored} transcript(s).`);
