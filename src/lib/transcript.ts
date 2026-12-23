export type TranscriptCue = {
  startSeconds: number;
  endSeconds: number;
  text: string;
  sourceSpeakerKey?: string | null;
};

export type TranscriptBlock = {
  wordStartsMs?: number[];
  startSeconds: number;
  endSeconds: number;
  text: string;
  sourceSpeakerKey?: string | null;
};

function parseTimestamp(value: string) {
  const match = value.trim().match(
    /^(?<hours>\d{2}):(?<minutes>\d{2}):(?<seconds>\d{2})[,.](?<milliseconds>\d{3})$/,
  );
  if (!match?.groups) {
    return null;
  }

  const hours = Number.parseInt(match.groups.hours, 10);
  const minutes = Number.parseInt(match.groups.minutes, 10);
  const seconds = Number.parseInt(match.groups.seconds, 10);
  const milliseconds = Number.parseInt(match.groups.milliseconds, 10);

  return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
}

function normalizeCueText(text: string) {
  return text
    .replace(/\{\\an\d\}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSrt(srtText: string) {
  const normalized = srtText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [];
  }

  return normalized
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trimEnd());
      const timingLine = lines.find((line) => line.includes("-->"));
      if (!timingLine) {
        return null;
      }

      const [rawStart, rawEnd] = timingLine.split("-->").map((line) => line.trim());
      const startSeconds = parseTimestamp(rawStart);
      const endSeconds = parseTimestamp(rawEnd);
      if (startSeconds == null || endSeconds == null) {
        return null;
      }

      const timingIndex = lines.indexOf(timingLine);
      const payload = lines.slice(timingIndex + 1).join("\n");
      const voice = payload.match(/^<v ([^>]+)>/);
      const text = normalizeCueText(payload)
        .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
      if (!text) {
        return null;
      }

      return {
        startSeconds,
        endSeconds,
        text,
        ...(voice ? { sourceSpeakerKey: voice[1] } : {}),
      };
    })
    .filter((cue) => cue !== null);
}

export function cuesToBlocks(
  cues: TranscriptCue[],
  {
    maxGapSeconds = 2.5,
    maxCharacters = 360,
  }: {
    maxGapSeconds?: number;
    maxCharacters?: number;
  } = {},
) {
  const blocks: TranscriptBlock[] = [];

  for (const cue of cues) {
    const previous = blocks.at(-1);
    if (!previous) {
      blocks.push({
        startSeconds: cue.startSeconds,
        endSeconds: cue.endSeconds,
        text: cue.text,
        sourceSpeakerKey: cue.sourceSpeakerKey,
      });
      continue;
    }

    const gap = cue.startSeconds - previous.endSeconds;
    const projectedLength = previous.text.length + cue.text.length + 1;
    if (cue.sourceSpeakerKey === previous.sourceSpeakerKey && gap <= maxGapSeconds && projectedLength <= maxCharacters) {
      previous.endSeconds = cue.endSeconds;
      previous.text = `${previous.text} ${cue.text}`.trim();
      continue;
    }

    blocks.push({
      startSeconds: cue.startSeconds,
      endSeconds: cue.endSeconds,
      text: cue.text,
      sourceSpeakerKey: cue.sourceSpeakerKey,
    });
  }

  return blocks;
}

export function formatTimestamp(seconds: number) {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours > 0) {
    return [hours, minutes, remainingSeconds]
      .map((part, index) => String(part).padStart(index === 0 ? 1 : 2, "0"))
      .join(":");
  }

  return [minutes, remainingSeconds]
    .map((part, index) => String(part).padStart(index === 0 ? 1 : 2, "0"))
    .join(":");
}

// The published VTT uses a voice span per turn and an inline start for
// every word after the first. Keep cue ends intact so pauses stay silent.
export function parseEnrichedVtt(text: string): TranscriptBlock[] {
  const [header, ...cues] = text.trim().replace(/\r\n/g, "\n").split(/\n{2,}/);
  if (header !== "WEBVTT" || !cues.length) throw new Error("Expected a WebVTT transcript");
  let previousEnd = 0;
  return cues.map((cue, index) => {
    const match = /^(.+) --> (.+)\n<v ([^<>]+)>(.+)<\/v>$/.exec(cue);
    const invalid = new Error(`Invalid WebVTT cue ${index + 1}`);
    if (!match) throw invalid;
    const startSeconds = parseTimestamp(match[1]);
    const endSeconds = parseTimestamp(match[2]);
    if (startSeconds == null || endSeconds == null || startSeconds < previousEnd || endSeconds <= startSeconds) throw invalid;
    previousEnd = endSeconds;
    const wordStartsMs = [Math.round(startSeconds * 1000)];
    const words = match[4].split(" ").map((token, i) => {
      if (i === 0) {
        if (!/^[^<>\s]+$/.test(token)) throw invalid;
        return token;
      }
      const part = /^<([^>]+)>([^<>\s]+)$/.exec(token);
      if (!part) throw invalid;
      const time = parseTimestamp(part[1]);
      if (time == null || time >= endSeconds || Math.round(time * 1000) <= wordStartsMs[i - 1]) throw invalid;
      wordStartsMs.push(Math.round(time * 1000));
      return part[2];
    });
    return { startSeconds, endSeconds, wordStartsMs, sourceSpeakerKey: normalizeCueText(match[3]),
      text: normalizeCueText(words.join(" ")).replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&") };
  });
}

export function currentPassage(blocks: TranscriptBlock[], seconds: number) {
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (blocks[mid].startSeconds <= seconds) low = mid + 1;
    else high = mid;
  }
  const current = blocks[low - 1];
  return current && seconds < current.endSeconds ? low - 1 : -1;
}

export function currentWord(block: TranscriptBlock, seconds: number) {
  if (seconds < block.startSeconds || seconds >= block.endSeconds) return -1;
  return block.wordStartsMs?.findLastIndex((start) => start / 1000 <= seconds) ?? -1;
}

export async function loadTranscriptBlocks(url?: string | null) {
  if (!url) {
    return [];
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Transcript fetch failed: ${response.status} ${response.statusText}`);
  }

  const srtText = await response.text();
  if (srtText.startsWith("WEBVTT")) return parseEnrichedVtt(srtText);
  const cues = parseSrt(srtText);
  return cuesToBlocks(cues);
}

// Preserve individual cues for playback, selection and speaker corrections.
export function groupSpeakerTurns<T extends TranscriptBlock & { assignedSpeakerId: string }>(blocks: T[]) {
  const turns: { key: string; paragraphs: T[][] }[] = [];
  let length = 0;
  for (const block of blocks) {
    const key = block.assignedSpeakerId || block.sourceSpeakerKey || "";
    let turn = turns.at(-1);
    if (!turn || !key || turn.key !== key) {
      turn = { key, paragraphs: [[]] };
      turns.push(turn);
      length = 0;
    }
    const paragraph = turn.paragraphs.at(-1)!;
    const previous = paragraph.at(-1);
    if (previous && (block.startSeconds - previous.endSeconds >= 2 ||
      length >= 600 || (length >= 260 && /[.!?]["'”’)]?$/.test(previous.text)))) {
      turn.paragraphs.push([]);
      length = 0;
    }
    turn.paragraphs.at(-1)!.push(block);
    length += block.text.length + 1;
  }
  return turns;
}
