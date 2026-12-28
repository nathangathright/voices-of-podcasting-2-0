export type TranscriptBlock = {
  wordStartsMs?: number[];
  startSeconds: number;
  endSeconds: number;
  text: string;
  sourceSpeakerKey?: string | null;
};

/** A reader's decision about who the words in a time range name. Null means no speaker. */
export type MentionTag = { startMs: number; endMs: number; speakerId: string | null };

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
  const [header, ...parts] = text.trim().replace(/\r\n/g, "\n").split(/\n{2,}/);
  const cues = parts.filter((part) => !part.startsWith("NOTE "));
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

// Mention tags travel with the transcript as comments, which other players ignore.
export function parseMentionTags(text: string): MentionTag[] {
  return Array.from(text.matchAll(/^NOTE Mention (\S+) (\S+) (\S+)\r?$/gm), ([, start, end, id]) => ({
    startMs: Math.round(parseTimestamp(start)! * 1000),
    endMs: Math.round(parseTimestamp(end)! * 1000),
    speakerId: id === "none" ? null : id,
  }));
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
