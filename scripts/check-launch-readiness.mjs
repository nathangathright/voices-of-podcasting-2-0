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

  if (payload.pendingCredits?.length) issues.push("unreviewed credits");
  if (payload.transcriptStatus !== "mirrored" || !payload.transcriptSha256) issues.push("missing verified R2 baseline");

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
