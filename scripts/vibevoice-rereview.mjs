import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const EPISODES_DIR = path.resolve(PROJECT_ROOT, "src/data/source/episodes");
const SPEAKERS_DIR = path.resolve(PROJECT_ROOT, "src/data/source/speakers");
const DEFAULT_OUTPUT_DIR = path.resolve(PROJECT_ROOT, "src/data/source/episode-labels");
const DEFAULT_CACHE_DIR = path.resolve(PROJECT_ROOT, ".cache/vibevoice");
const DEFAULT_QUEUE_FILE = path.resolve(DEFAULT_CACHE_DIR, "queue.json");

const args = process.argv.slice(2);
const options = {
  episodeIds: new Set(),
  limit: null,
  force: false,
  overwriteExisting: false,
  dryRun: false,
  chunkSeconds: 50 * 60,
  overlapSeconds: 75,
  parallel: 1,
  outputDir: DEFAULT_OUTPUT_DIR,
  cacheDir: DEFAULT_CACHE_DIR,
  queueFile: DEFAULT_QUEUE_FILE,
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

  if (arg === "--chunk-minutes") {
    options.chunkSeconds = Math.round(Number.parseFloat(args[index + 1]) * 60);
    index += 1;
    continue;
  }

  if (arg === "--overlap-seconds") {
    options.overlapSeconds = Math.round(Number.parseFloat(args[index + 1]));
    index += 1;
    continue;
  }

  if (arg === "--parallel") {
    options.parallel = Math.max(1, Number.parseInt(args[index + 1], 10));
    index += 1;
    continue;
  }

  if (arg === "--output-dir") {
    options.outputDir = path.resolve(PROJECT_ROOT, args[index + 1]);
    index += 1;
    continue;
  }

  if (arg === "--cache-dir") {
    options.cacheDir = path.resolve(PROJECT_ROOT, args[index + 1]);
    index += 1;
    continue;
  }

  if (arg === "--queue-file") {
    options.queueFile = path.resolve(PROJECT_ROOT, args[index + 1]);
    index += 1;
    continue;
  }

  if (arg === "--force") {
    options.force = true;
    continue;
  }

  if (arg === "--overwrite-existing") {
    options.overwriteExisting = true;
    continue;
  }

  if (arg === "--dry-run") {
    options.dryRun = true;
    continue;
  }

  if (arg === "--help") {
    printHelp();
    process.exit(0);
  }

  throw new Error(`Unknown argument: ${arg}`);
}

if (options.chunkSeconds <= options.overlapSeconds) {
  throw new Error("chunk duration must be greater than overlap");
}

const vibevoiceModel = process.env.VIBEVOICE_MODEL ?? "mlx-community/VibeVoice-ASR-4bit";
const maxTokens = Number.parseInt(process.env.VIBEVOICE_MAX_TOKENS ?? "32768", 10);
const customCommand = process.env.VIBEVOICE_COMMAND ?? null;

const speakerFiles = (await fs.readdir(SPEAKERS_DIR))
  .filter((fileName) => fileName.endsWith(".json"))
  .sort((left, right) => left.localeCompare(right));

const speakers = await Promise.all(
  speakerFiles.map(async (fileName) =>
    JSON.parse(await fs.readFile(path.join(SPEAKERS_DIR, fileName), "utf8")),
  ),
);

const speakerById = new Map(speakers.map((speaker) => [speaker.speakerId, speaker]));
const hostSpeakerIds = speakers
  .filter((speaker) => speaker.roleBucket === "host")
  .map((speaker) => speaker.speakerId);

const episodeFileNames = (await fs.readdir(EPISODES_DIR))
  .filter((fileName) => fileName.endsWith(".json"))
  .sort((left, right) => left.localeCompare(right));

const loadedEpisodes = await Promise.all(
  episodeFileNames.map(async (fileName) => {
    const filePath = path.join(EPISODES_DIR, fileName);
    const payload = JSON.parse(await fs.readFile(filePath, "utf8"));
    return {
      fileName,
      filePath,
      payload,
    };
  }),
);

const selectedEpisodes = loadedEpisodes
  .filter(({ payload }) => options.episodeIds.size === 0 || options.episodeIds.has(payload.episodeId))
  .sort((left, right) => right.payload.episodeNumber - left.payload.episodeNumber)
  .slice(0, options.limit ?? undefined);

if (selectedEpisodes.length === 0) {
  console.log("No matching episodes.");
  process.exit(0);
}

await fs.mkdir(options.outputDir, { recursive: true });
await fs.mkdir(options.cacheDir, { recursive: true });
await fs.mkdir(path.dirname(options.queueFile), { recursive: true });

let written = 0;
let skipped = 0;
let failed = 0;
const totalSelected = selectedEpisodes.length;
const queuedEpisodes = [];
const queueState = {
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  status: options.dryRun ? "dry-run" : "running",
  totals: {
    selected: totalSelected,
    queued: 0,
    written: 0,
    skipped: 0,
    failed: 0,
  },
  options: {
    chunkMinutes: options.chunkSeconds / 60,
    overlapSeconds: options.overlapSeconds,
    parallel: options.parallel,
    outputDir: path.relative(PROJECT_ROOT, options.outputDir),
    cacheDir: path.relative(PROJECT_ROOT, options.cacheDir),
    overwriteExisting: options.overwriteExisting,
    force: options.force,
    model: vibevoiceModel,
    maxTokens,
  },
  episodes: [],
};

for (const [selectedIndex, { payload: episode }] of selectedEpisodes.entries()) {
  const outputPath = path.join(options.outputDir, `${episode.episodeId}.json`);
  const existingOutput = await fileExists(outputPath);
  const progressBase = `[${selectedIndex + 1}/${totalSelected}] ${episode.episodeId}`;
  const queueEntry = {
    episodeId: episode.episodeId,
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    index: selectedIndex + 1,
    outputPath: path.relative(PROJECT_ROOT, outputPath),
    status: "queued",
  };
  queueState.episodes.push(queueEntry);

  if (existingOutput && !options.overwriteExisting) {
    skipped += 1;
    queueEntry.status = "skipped";
    queueEntry.reason = "label file already exists";
    console.log(`${progressBase} skipping: label file already exists`);
    continue;
  }

  if (!episode.audioUrl) {
    skipped += 1;
    queueEntry.status = "skipped";
    queueEntry.reason = "missing audioUrl";
    console.log(`${progressBase} skipping: missing audioUrl`);
    continue;
  }

  const durationSeconds =
    episode.durationSeconds ??
    (typeof episode.transcriptMinutes === "number" ? Math.round(episode.transcriptMinutes * 60) : null);

  if (!durationSeconds || durationSeconds <= 0) {
    skipped += 1;
    queueEntry.status = "skipped";
    queueEntry.reason = "missing duration metadata";
    console.log(`${progressBase} skipping: missing duration metadata`);
    continue;
  }

  queueEntry.durationSeconds = durationSeconds;
  queueEntry.chunkCount = buildChunkPlan(durationSeconds, options.chunkSeconds, options.overlapSeconds).length;

  if (options.dryRun) {
    const chunkPlan = buildChunkPlan(durationSeconds, options.chunkSeconds, options.overlapSeconds);
    queueEntry.status = "dry-run";
    console.log(
      `${progressBase} dry-run: ${Math.round(durationSeconds / 60)}m audio, ${chunkPlan.length} chunk(s), parallel=${options.parallel}, output ${path.relative(PROJECT_ROOT, outputPath)}`,
    );
    continue;
  }

  queuedEpisodes.push({ episode, durationSeconds, outputPath, selectedIndex, queueEntry });
}

queueState.totals.queued = queuedEpisodes.length;
queueState.totals.skipped = skipped;
await writeQueueState(options.queueFile, queueState);

const batchStartedAt = Date.now();
if (queuedEpisodes.length > 0) {
  console.log(
    `Starting VibeVoice batch: ${queuedEpisodes.length} episode(s) queued, ${skipped} skipped, parallel=${options.parallel}, chunk=${Math.round(options.chunkSeconds / 60)}m, overlap=${options.overlapSeconds}s`,
  );
  console.log(`Queue state: ${path.relative(PROJECT_ROOT, options.queueFile)}`);
}

await mapWithConcurrency(queuedEpisodes, options.parallel, async ({ episode, durationSeconds, outputPath, selectedIndex, queueEntry }) => {
  const startedAt = Date.now();
  const progressLabel = `[${selectedIndex + 1}/${totalSelected}] ${episode.episodeId}`;
  queueEntry.status = "running";
  queueEntry.startedAt = new Date(startedAt).toISOString();
  await writeQueueState(options.queueFile, queueState);
  console.log(
    `${progressLabel} start: ${Math.round(durationSeconds / 60)}m audio, output ${path.relative(PROJECT_ROOT, outputPath)}`,
  );

  try {
    const reviewLabel = await buildEpisodeReview({
      episode,
      durationSeconds,
      hostSpeakerIds,
      speakerById,
      cacheDir: options.cacheDir,
      chunkSeconds: options.chunkSeconds,
      overlapSeconds: options.overlapSeconds,
      force: options.force,
      dryRun: options.dryRun,
      model: vibevoiceModel,
      maxTokens,
      customCommand,
    });

    await fs.writeFile(outputPath, JSON.stringify(reviewLabel, null, 2) + "\n");
    written += 1;
    queueEntry.status = "written";
    queueEntry.completedAt = new Date().toISOString();
    queueEntry.elapsedSeconds = roundNumber((Date.now() - startedAt) / 1000, 3);
    queueEntry.transcriptBlockCount = reviewLabel.transcriptBlocks.length;
    queueEntry.anonymousSpeakerCount = reviewLabel.anonymousSpeakers.length;

    console.log(
      `${progressLabel} done: ${formatElapsed(queueEntry.elapsedSeconds)}, ${reviewLabel.transcriptBlocks.length} blocks, ${reviewLabel.anonymousSpeakers.length} clusters`,
    );
  } catch (error) {
    failed += 1;
    queueEntry.status = "failed";
    queueEntry.completedAt = new Date().toISOString();
    queueEntry.elapsedSeconds = roundNumber((Date.now() - startedAt) / 1000, 3);
    queueEntry.error = error instanceof Error ? error.message : String(error);
    console.error(`${progressLabel} failed after ${formatElapsed(queueEntry.elapsedSeconds)}: ${queueEntry.error}`);
  }

  queueState.totals.written = written;
  queueState.totals.skipped = skipped;
  queueState.totals.failed = failed;
  await writeQueueState(options.queueFile, queueState);
  logBatchProgress({ totalSelected, written, skipped, failed, batchStartedAt });
});

queueState.status = options.dryRun ? "dry-run-completed" : failed > 0 ? "completed-with-failures" : "completed";
queueState.completedAt = new Date().toISOString();
queueState.totals.written = written;
queueState.totals.skipped = skipped;
queueState.totals.failed = failed;
await writeQueueState(options.queueFile, queueState);

console.log(
  `Complete. Wrote ${written} label file(s); skipped ${skipped}; failed ${failed}; batch elapsed ${formatElapsed((Date.now() - batchStartedAt) / 1000)}.`,
);

async function buildEpisodeReview({
  episode,
  durationSeconds,
  hostSpeakerIds,
  speakerById,
  cacheDir,
  chunkSeconds,
  overlapSeconds,
  force,
  dryRun,
  model,
  maxTokens,
  customCommand,
}) {
  const episodeCacheDir = path.join(cacheDir, episode.episodeId);
  const audioCacheDir = path.join(episodeCacheDir, "audio");
  const chunkDir = path.join(episodeCacheDir, "chunks");
  const transcriptDir = path.join(episodeCacheDir, "transcripts");

  if (!dryRun) {
    await fs.mkdir(audioCacheDir, { recursive: true });
    await fs.mkdir(chunkDir, { recursive: true });
    await fs.mkdir(transcriptDir, { recursive: true });
  }

  const archivedAudio = path.join(PROJECT_ROOT, "tools/boardroom/.cache/podcasting20/audio", `${episode.episodeId}.mp3`);
  const audioPath = !force && await fileExists(archivedAudio)
    ? archivedAudio
    : path.join(audioCacheDir, `${episode.episodeId}.mp3`);
  if (!dryRun && (force || !(await fileExists(audioPath)))) {
    console.log(`Downloading ${episode.episodeId} audio`);
    await downloadFile(episode.audioUrl, audioPath);
  }

  const chunkPlan = buildChunkPlan(durationSeconds, chunkSeconds, overlapSeconds);
  const context = buildContext(episode, hostSpeakerIds, speakerById);
  const mergedSegments = [];
  let nextGlobalSpeakerId = 0;

  for (const chunk of chunkPlan) {
    const chunkAudioPath = path.join(chunkDir, `${episode.episodeId}-chunk-${String(chunk.index).padStart(2, "0")}.mp3`);
    const transcriptBasePath = path.join(
      transcriptDir,
      `${episode.episodeId}-chunk-${String(chunk.index).padStart(2, "0")}`,
    );
    const transcriptJsonPath = `${transcriptBasePath}.json`;

    if (!dryRun && (force || !(await fileExists(chunkAudioPath)))) {
      console.log(
        `Chunking ${episode.episodeId} ${formatClock(chunk.startSeconds)}-${formatClock(chunk.endSeconds)}`,
      );
      sliceAudio(audioPath, chunkAudioPath, chunk.startSeconds, chunk.durationSeconds);
    }

    let rawSegments = [];
    let needsTranscription = force || !(await fileExists(transcriptJsonPath));

    if (!dryRun && !needsTranscription) {
      rawSegments = parseTranscriptSegments(await fs.readFile(transcriptJsonPath, "utf8"));
      if (rawSegments.length === 0) {
        console.log(
          `Re-transcribing ${episode.episodeId} chunk ${chunk.index + 1}/${chunkPlan.length}: cached transcript has no segments`,
        );
        needsTranscription = true;
      }
    }

    if (!dryRun && needsTranscription) {
      console.log(
        `Transcribing ${episode.episodeId} chunk ${chunk.index + 1}/${chunkPlan.length} with ${model}`,
      );
      runTranscription({
        audioPath: chunkAudioPath,
        outputBasePath: transcriptBasePath,
        context,
        model,
        maxTokens,
        customCommand,
      });
      rawSegments = parseTranscriptSegments(await fs.readFile(transcriptJsonPath, "utf8"));
    }

    if (!dryRun && rawSegments.length === 0) {
      throw new Error(
        `VibeVoice produced no transcript segments for ${episode.episodeId} chunk ${chunk.index + 1}/${chunkPlan.length}`,
      );
    }

    const localSpeakerIds = new Set(rawSegments.map((segment) => String(segment.speakerId)));
    const speakerMapping = new Map();

    if (mergedSegments.length > 0) {
      const votes = collectSpeakerVotes(mergedSegments, rawSegments, chunk.startSeconds, overlapSeconds);
      for (const localSpeakerId of localSpeakerIds) {
        const rankedVotes = [...(votes.get(localSpeakerId)?.entries() ?? [])].sort((left, right) => right[1] - left[1]);
        if (rankedVotes.length > 0) {
          speakerMapping.set(localSpeakerId, rankedVotes[0][0]);
        }
      }
    }

    for (const localSpeakerId of localSpeakerIds) {
      if (!speakerMapping.has(localSpeakerId)) {
        speakerMapping.set(localSpeakerId, nextGlobalSpeakerId);
        nextGlobalSpeakerId += 1;
      }
    }

    for (const segment of rawSegments) {
      const globalSpeakerId = speakerMapping.get(String(segment.speakerId));
      const normalized = {
        text: segment.text,
        startSeconds: clampSeconds(segment.startSeconds + chunk.startSeconds),
        endSeconds: clampSeconds(segment.endSeconds + chunk.startSeconds),
        speakerId: globalSpeakerId,
      };

      if (normalized.endSeconds <= normalized.startSeconds) {
        continue;
      }

      if (isDuplicateSegment(mergedSegments, normalized)) {
        continue;
      }

      mergedSegments.push(normalized);
    }
  }

  mergedSegments.sort((left, right) => {
    if (left.startSeconds !== right.startSeconds) {
      return left.startSeconds - right.startSeconds;
    }
    return left.endSeconds - right.endSeconds;
  });

  const speakerSummary = summarizeSpeakers(mergedSegments);
  const totalCoveredDuration = speakerSummary.reduce((sum, speaker) => sum + speaker.durationSeconds, 0);

  return {
    episodeId: episode.episodeId,
    note: [
      "Auto-generated from local VibeVoice-ASR chunked diarization.",
      `Chunks: ${chunkPlan.length}; window ${Math.round(chunkSeconds / 60)}m with ${overlapSeconds}s overlap.`,
      "Speaker IDs were aligned across chunks heuristically and must be reviewed before promotion.",
    ].join(" "),
    anonymousSpeakers: speakerSummary.map((speaker) => ({
      sourceSpeakerKey: formatSpeakerKey(speaker.speakerId),
      durationSeconds: roundNumber(speaker.durationSeconds, 3),
      share: totalCoveredDuration > 0 ? roundNumber(speaker.durationSeconds / totalCoveredDuration, 6) : 0,
      segmentCount: speaker.segmentCount,
      firstStartSeconds: roundNumber(speaker.firstStartSeconds, 3),
      suggestedSpeakerId: null,
      existingSpeakerId: null,
    })),
    transcriptBlocks: mergedSegments.map((segment) => ({
      sourceSpeakerKey: formatSpeakerKey(segment.speakerId),
      startSeconds: roundNumber(segment.startSeconds, 3),
      endSeconds: roundNumber(segment.endSeconds, 3),
      text: segment.text,
    })),
  };
}

function buildContext(episode, hostSpeakerIds, speakerById) {
  const speakerNames = new Set(["Podcasting 2.0", episode.title]);

  for (const speakerId of hostSpeakerIds) {
    const speaker = speakerById.get(speakerId);
    if (speaker?.displayName) {
      speakerNames.add(speaker.displayName);
    }
  }

  for (const appearance of episode.guestAppearances ?? []) {
    const speaker = speakerById.get(appearance.speakerId);
    if (speaker?.displayName) {
      speakerNames.add(speaker.displayName);
    }
  }

  return [...speakerNames].join(", ");
}

function buildChunkPlan(durationSeconds, chunkSeconds, overlapSeconds) {
  const chunks = [];
  let startSeconds = 0;
  let index = 0;

  while (startSeconds < durationSeconds) {
    const endSeconds = Math.min(durationSeconds, startSeconds + chunkSeconds);
    chunks.push({
      index,
      startSeconds,
      endSeconds,
      durationSeconds: endSeconds - startSeconds,
    });

    if (endSeconds >= durationSeconds) {
      break;
    }

    startSeconds = endSeconds - overlapSeconds;
    index += 1;
  }

  return chunks;
}

async function mapWithConcurrency(items, concurrency, worker) {
  if (items.length === 0) {
    return;
  }

  let index = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (index < items.length) {
        const currentIndex = index;
        index += 1;
        await worker(items[currentIndex], currentIndex);
      }
    }),
  );
}

function sliceAudio(inputPath, outputPath, startSeconds, durationSeconds) {
  runProcess("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(startSeconds),
    "-t",
    String(durationSeconds),
    "-i",
    inputPath,
    "-vn",
    "-c:a",
    "copy",
    outputPath,
  ]);
}

function runTranscription({ audioPath, outputBasePath, context, model, maxTokens, customCommand }) {
  if (customCommand) {
    const command = interpolateCommand(customCommand, {
      audio: audioPath,
      output: outputBasePath,
      context,
      model,
      maxTokens: String(maxTokens),
    });
    runProcess(process.env.SHELL ?? "zsh", ["-lc", command]);
    return;
  }

  runProcess("uv", [
    "run",
    "--with",
    "mlx-audio",
    "mlx_audio.stt.generate",
    "--model",
    model,
    "--audio",
    audioPath,
    "--output-path",
    outputBasePath,
    "--format",
    "json",
    "--max-tokens",
    String(maxTokens),
    "--context",
    context,
    "--verbose",
  ]);
}

function runProcess(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: PROJECT_ROOT,
    stdio: "inherit",
    env: process.env,
  });

  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${commandArgs.join(" ")}`);
  }
}

function parseTranscriptSegments(rawJsonText) {
  const payload = JSON.parse(rawJsonText);
  const rawSegments = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.segments)
      ? payload.segments
      : Array.isArray(payload.transcription)
        ? payload.transcription
        : [];

  return rawSegments
    .map((segment) => {
      const text = String(segment.text ?? segment.Content ?? "").trim();
      const startSeconds = Number(segment.start ?? segment.Start ?? segment.start_time ?? 0);
      const endSeconds = Number(segment.end ?? segment.End ?? segment.end_time ?? startSeconds);
      const speakerId = segment.speaker_id ?? segment.Speaker ?? segment.speakerId ?? 0;

      if (!text) {
        return null;
      }

      return {
        text: text.replace(/\s+/g, " ").trim(),
        startSeconds,
        endSeconds,
        speakerId,
      };
    })
    .filter((segment) => segment !== null);
}

function collectSpeakerVotes(existingSegments, rawSegments, chunkStartSeconds, overlapSeconds) {
  const votes = new Map();
  const overlapWindowEnd = chunkStartSeconds + overlapSeconds;
  const previousWindowStart = chunkStartSeconds - overlapSeconds;
  const previousWindow = existingSegments.filter(
    (segment) => segment.endSeconds >= previousWindowStart && segment.startSeconds <= overlapWindowEnd,
  );

  for (const rawSegment of rawSegments) {
    const currentAbsoluteSegment = {
      text: rawSegment.text,
      startSeconds: rawSegment.startSeconds + chunkStartSeconds,
      endSeconds: rawSegment.endSeconds + chunkStartSeconds,
      speakerId: rawSegment.speakerId,
    };

    if (currentAbsoluteSegment.startSeconds > overlapWindowEnd) {
      continue;
    }

    for (const previousSegment of previousWindow) {
      if (!areLikelySameSegment(previousSegment, currentAbsoluteSegment)) {
        continue;
      }

      const localSpeakerKey = String(rawSegment.speakerId);
      if (!votes.has(localSpeakerKey)) {
        votes.set(localSpeakerKey, new Map());
      }

      const counts = votes.get(localSpeakerKey);
      counts.set(previousSegment.speakerId, (counts.get(previousSegment.speakerId) ?? 0) + 1);
    }
  }

  return votes;
}

function areLikelySameSegment(left, right) {
  const startDelta = Math.abs(left.startSeconds - right.startSeconds);
  const endDelta = Math.abs(left.endSeconds - right.endSeconds);
  if (startDelta > 4 || endDelta > 4) {
    return false;
  }

  const leftText = normalizeComparisonText(left.text);
  const rightText = normalizeComparisonText(right.text);
  if (!leftText || !rightText) {
    return false;
  }

  return leftText === rightText || leftText.includes(rightText) || rightText.includes(leftText);
}

function isDuplicateSegment(existingSegments, candidateSegment) {
  const recentSegments = existingSegments.slice(-120);
  return recentSegments.some(
    (existingSegment) =>
      existingSegment.speakerId === candidateSegment.speakerId &&
      areLikelySameSegment(existingSegment, candidateSegment),
  );
}

function summarizeSpeakers(segments) {
  const summary = new Map();

  for (const segment of segments) {
    if (!summary.has(segment.speakerId)) {
      summary.set(segment.speakerId, {
        speakerId: segment.speakerId,
        durationSeconds: 0,
        segmentCount: 0,
        firstStartSeconds: segment.startSeconds,
      });
    }

    const bucket = summary.get(segment.speakerId);
    bucket.durationSeconds += segment.endSeconds - segment.startSeconds;
    bucket.segmentCount += 1;
    bucket.firstStartSeconds = Math.min(bucket.firstStartSeconds, segment.startSeconds);
  }

  return [...summary.values()].sort((left, right) => {
    if (right.durationSeconds !== left.durationSeconds) {
      return right.durationSeconds - left.durationSeconds;
    }
    return left.speakerId - right.speakerId;
  });
}

async function downloadFile(url, outputPath) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(arrayBuffer));
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function writeQueueState(queueFile, queueState) {
  queueState.updatedAt = new Date().toISOString();
  const temporaryPath = `${queueFile}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(queueState, null, 2) + "\n");
  await fs.rename(temporaryPath, queueFile);
}

function logBatchProgress({ totalSelected, written, skipped, failed, batchStartedAt }) {
  const completed = written + skipped + failed;
  const remaining = Math.max(0, totalSelected - completed);
  const batchElapsedSeconds = (Date.now() - batchStartedAt) / 1000;
  const attempted = written + failed;
  const averagePerAttemptSeconds = attempted > 0 ? batchElapsedSeconds / attempted : 0;
  const etaSeconds = averagePerAttemptSeconds > 0 ? averagePerAttemptSeconds * remaining : 0;

  console.log(
    `Batch progress: ${completed}/${totalSelected} complete, ${written} written, ${skipped} skipped, ${failed} failed, elapsed ${formatElapsed(batchElapsedSeconds)}, eta ${formatElapsed(etaSeconds)}`,
  );
}

function normalizeComparisonText(value) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatSpeakerKey(speakerId) {
  return `SPEAKER_${String(speakerId).padStart(2, "0")}`;
}

function clampSeconds(value) {
  return Math.max(0, value);
}

function roundNumber(value, digits) {
  return Number(value.toFixed(digits));
}

function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [hours, minutes, remainder].map((part) => String(part).padStart(2, "0")).join(":");
}

function formatElapsed(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${remainder}s`;
  }

  if (minutes > 0) {
    return `${minutes}m ${remainder}s`;
  }

  return `${remainder}s`;
}

function interpolateCommand(template, values) {
  return template
    .replaceAll("{audio}", shellEscape(values.audio))
    .replaceAll("{output}", shellEscape(values.output))
    .replaceAll("{context}", shellEscape(values.context))
    .replaceAll("{model}", shellEscape(values.model))
    .replaceAll("{maxTokens}", shellEscape(values.maxTokens));
}

function shellEscape(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

function printHelp() {
  console.log(`Usage: npm run vibevoice-rereview -- [options]

Options:
  --episode-id <id>         Restrict to one or more episode IDs
  --limit <n>               Process only the first N selected episodes
  --chunk-minutes <n>       Chunk size in minutes (default: 50)
  --overlap-seconds <n>     Overlap between chunks in seconds (default: 75)
  --parallel <n>            Episode-level parallelism (default: 1)
  --output-dir <path>       Label output directory (default: src/data/source/episode-labels)
  --cache-dir <path>        Cache directory (default: .cache/vibevoice)
  --queue-file <path>       Queue state file (default: .cache/vibevoice/queue.json)
  --force                   Re-download, re-chunk, and re-transcribe cached artifacts
  --overwrite-existing      Replace existing episode-label files
  --dry-run                 Show what would be prepared without writing labels
  --help                    Show this message

Environment:
  VIBEVOICE_MODEL           Model repo or path (default: mlx-community/VibeVoice-ASR-4bit)
  VIBEVOICE_MAX_TOKENS      Max generation tokens (default: 32768)
  VIBEVOICE_COMMAND         Optional custom shell template

Default transcription command:
  uv run --with mlx-audio mlx_audio.stt.generate \\
    --model {model} --audio {audio} --output-path {output} \\
    --format json --max-tokens {maxTokens} --context {context} --verbose
`);
}
