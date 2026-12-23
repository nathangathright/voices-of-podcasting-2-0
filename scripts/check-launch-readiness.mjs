import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const EPISODES_DIR = path.resolve(PROJECT_ROOT, "src/data/source/episodes");

const files = (await fs.readdir(EPISODES_DIR))
  .filter((fileName) => fileName.endsWith(".json"))
  .sort((left, right) => left.localeCompare(right));

const failures = [];

for (const fileName of files) {
  const payload = JSON.parse(await fs.readFile(path.join(EPISODES_DIR, fileName), "utf8"));
  const issues = [];

  if (!payload.audioUrl) {
    issues.push("missing audioUrl");
  }

  if (payload.transcriptStatus !== "mirrored") {
    issues.push(`transcriptStatus=${payload.transcriptStatus ?? "missing"}`);
  }

  if (!payload.transcriptMirrorUrl) {
    issues.push("missing transcriptMirrorUrl");
  }

  if (payload.transcriptMirrorUrl && !payload.transcriptMirrorUrl.endsWith(`/${payload.episodeId}.vtt`)) {
    issues.push("expected a WebVTT download URL");
  }
  if (payload.transcriptMirrorKey && !payload.transcriptMirrorKey.endsWith(`/${payload.episodeId}.vtt`)) {
    issues.push("expected a WebVTT object key");
  }
  if (!payload.transcriptMirrorKey) {
    issues.push("missing transcriptMirrorKey");
  }

  if (issues.length > 0) {
    failures.push(`${payload.episodeId}: ${issues.join(", ")}`);
  }
}

if (failures.length > 0) {
  console.error("Launch readiness failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(`Launch readiness passed for ${files.length} episode(s).`);
