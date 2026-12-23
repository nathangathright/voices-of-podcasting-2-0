import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const SOURCE_ROOT = path.resolve(PROJECT_ROOT, "src/data/source");
const SPEAKERS_DIR = path.resolve(SOURCE_ROOT, "speakers");
const EPISODES_DIR = path.resolve(SOURCE_ROOT, "episodes");
const OUTPUT_PATH = path.resolve(PROJECT_ROOT, "src/data/guests.generated.json");

async function readJsonDirectory(directoryPath) {
  const entries = await fs.readdir(directoryPath, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));

  return Promise.all(
    files.map(async (fileName) => {
      const filePath = path.join(directoryPath, fileName);
      const payload = JSON.parse(await fs.readFile(filePath, "utf8"));
      return { fileName, filePath, payload };
    }),
  );
}

function dedupeSocialLinks(primaryProfileUrl, socialLinks = []) {
  const normalized = new Map();
  const candidates = [
    ...socialLinks,
    ...(primaryProfileUrl
      ? [
          {
            url: primaryProfileUrl,
            platform: "Link",
            label: primaryProfileUrl,
            primary: true,
          },
        ]
      : []),
  ];

  for (const link of candidates) {
    if (!link?.url) {
      continue;
    }

    const existing = normalized.get(link.url);
    normalized.set(link.url, {
      url: link.url,
      platform: existing?.platform ?? link.platform ?? "Link",
      label: existing?.label ?? link.label ?? link.platform ?? link.url,
      primary:
        existing?.primary === true ||
        link.primary === true ||
        link.url === primaryProfileUrl,
    });
  }

  return [...normalized.values()].sort((left, right) => {
    if (left.primary && !right.primary) {
      return -1;
    }
    if (!left.primary && right.primary) {
      return 1;
    }
    return left.label.localeCompare(right.label);
  });
}

function numericEpisodeSort(left, right) {
  return right.episodeNumber - left.episodeNumber;
}

function normalizeEpisodeTitle(episodeNumber, title) {
  const normalizedTitle = title.trim();
  const prefixedTitlePattern = new RegExp(`^Episode\\s+${episodeNumber}(?::\\s*|\\s*$)`, "i");

  return normalizedTitle.replace(prefixedTitlePattern, "").trim();
}

const speakerFiles = await readJsonDirectory(SPEAKERS_DIR);
const episodeFiles = await readJsonDirectory(EPISODES_DIR);

// Keep the original profile image URLs in the speaker records for future refreshes.
const avatars = new Map();
for (const file of await fs.readdir(path.join(PROJECT_ROOT, "public/speakers"))) {
  if (!/\.(jpe?g|png|webp|gif|avif)$/i.test(file)) continue;
  const id = path.parse(file).name;
  if (avatars.has(id)) throw new Error(`Multiple avatar files for ${id}`);
  avatars.set(id, `/speakers/${file}`);
}

const speakers = speakerFiles.map(({ fileName, payload }) => {
  if (!payload.speakerId) {
    throw new Error(`Missing speakerId in ${fileName}`);
  }

  if (!payload.displayName) {
    throw new Error(`Missing displayName in ${fileName}`);
  }

  const primaryProfileUrl = payload.primaryProfileUrl ?? null;
  const socialLinks = dedupeSocialLinks(primaryProfileUrl, payload.socialLinks);

  return {
    speakerId: payload.speakerId,
    displayName: payload.displayName,
    roleBucket: payload.roleBucket ?? "guest",
    avatarUrl: avatars.get(payload.speakerId) ?? payload.avatarUrl ?? null,
    primaryProfileUrl,
    socialLinks,
  };
});

const speakerById = new Map();
for (const speaker of speakers) {
  if (speakerById.has(speaker.speakerId)) {
    throw new Error(`Duplicate speakerId ${speaker.speakerId}`);
  }
  speakerById.set(speaker.speakerId, speaker);
}

const publicGuestSpeakers = speakers.filter((speaker) => speaker.roleBucket === "guest");

const episodes = episodeFiles
  .map(({ fileName, payload }) => {
    if (!payload.episodeId) {
      throw new Error(`Missing episodeId in ${fileName}`);
    }

    if (typeof payload.episodeNumber !== "number") {
      throw new Error(`Missing numeric episodeNumber in ${fileName}`);
    }

    if (typeof payload.title !== "string") {
      throw new Error(`Missing title string in ${fileName}`);
    }

    if (!Array.isArray(payload.guestAppearances)) {
      throw new Error(`Missing guestAppearances array in ${fileName}`);
    }

    const guestAppearances = payload.guestAppearances.map((appearance, index) => {
      const speaker = speakerById.get(appearance.speakerId);
      if (!speaker) {
        throw new Error(
          `Unknown speakerId ${appearance.speakerId} in ${fileName} guestAppearances[${index}]`,
        );
      }

      return {
        speakerId: speaker.speakerId,
        displayName: speaker.displayName,
        avatarUrl: speaker.avatarUrl,
        profileUrl: speaker.primaryProfileUrl,
        socialLinks: speaker.socialLinks,
        minutesSpoken: appearance.minutesSpoken ?? 0,
        wordsSpoken: appearance.wordsSpoken ?? 0,
        reviewStatus: appearance.reviewStatus ?? "auto",
      };
    });

    const title = normalizeEpisodeTitle(payload.episodeNumber, payload.title);

    return {
      episodeId: payload.episodeId,
      episodeNumber: payload.episodeNumber,
      title,
      publishedAt: payload.publishedAt ?? null,
      episodeUrl: payload.episodeUrl ?? null,
      audioUrl: payload.audioUrl ?? null,
      transcriptOrigin: payload.transcriptOrigin,
      transcriptSourceUrl: payload.transcriptSourceUrl ?? null,
      transcriptMirrorKey: payload.transcriptMirrorKey ?? null,
      transcriptMirrorUrl: payload.transcriptMirrorUrl ?? null,
      transcriptStatus: payload.transcriptStatus ?? "missing",
      durationSeconds: payload.durationSeconds ?? null,
      transcriptMinutes: payload.transcriptMinutes ?? null,
      transcriptWords: payload.transcriptWords ?? 0,
      guestAppearances,
    };
  })
  .sort(numericEpisodeSort);

const appearancesBySpeakerId = new Map(
  speakers.map((speaker) => [
    speaker.speakerId,
    [],
  ]),
);

for (const episode of episodes) {
  for (const appearance of episode.guestAppearances) {
    appearancesBySpeakerId.get(appearance.speakerId)?.push({
      episodeId: episode.episodeId,
      episodeNumber: episode.episodeNumber,
      title: episode.title,
      publishedAt: episode.publishedAt,
      episodeUrl: episode.episodeUrl,
      minutesSpoken: appearance.minutesSpoken,
      wordsSpoken: appearance.wordsSpoken,
      reviewStatus: appearance.reviewStatus,
    });
  }
}

const guests = publicGuestSpeakers
  .map((speaker) => {
    return {
      speakerId: speaker.speakerId,
      displayName: speaker.displayName,
      roleBucket: speaker.roleBucket,
      avatarUrl: speaker.avatarUrl,
      primaryProfileUrl: speaker.primaryProfileUrl,
      socialLinks: speaker.socialLinks,
    };
  })
  .sort((left, right) => left.displayName.localeCompare(right.displayName));

const episodeIndex = episodes.map((episode) => ({
  episodeId: episode.episodeId,
  episodeNumber: episode.episodeNumber,
  title: episode.title,
  pagePath: `/episodes/${episode.episodeId}/`,
  publishedAt: episode.publishedAt,
  episodeUrl: episode.episodeUrl,
  audioUrl: episode.audioUrl,
  transcriptOrigin: episode.transcriptOrigin,
  transcriptSourceUrl: episode.transcriptSourceUrl,
  transcriptMirrorUrl: episode.transcriptMirrorUrl,
  transcriptStatus: episode.transcriptStatus,
  durationSeconds: episode.durationSeconds,
  transcriptMinutes: episode.transcriptMinutes,
  transcriptWords: episode.transcriptWords,
  guestCount: episode.guestAppearances.length,
  guests: episode.guestAppearances.map((appearance) => ({
    speakerId: appearance.speakerId,
    displayName: appearance.displayName,
    avatarUrl: appearance.avatarUrl,
    profileUrl: appearance.profileUrl,
    socialLinks: appearance.socialLinks,
    minutesSpoken: appearance.minutesSpoken,
    wordsSpoken: appearance.wordsSpoken,
    reviewStatus: appearance.reviewStatus,
  })),
}));

const output = {
  generatedAt: new Date().toISOString(),
  source: {
    speakersDir: "src/data/source/speakers",
    episodesDir: "src/data/source/episodes",
  },
  summary: {
    speakerCount: speakers.length,
    guestCount: guests.length,
    episodeCount: episodeIndex.length,
  },
  speakers,
  guests,
  episodes: episodeIndex,
};

await fs.writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2) + "\n");
console.log(`Wrote ${path.relative(PROJECT_ROOT, OUTPUT_PATH)}`);
