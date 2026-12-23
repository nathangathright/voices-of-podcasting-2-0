export type SocialLink = {
  url: string;
  platform: string;
  label: string;
  primary?: boolean;
};

export function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function formatAppearances(count: number) {
  return `${count} ${count === 1 ? "appearance" : "appearances"}`;
}

export function formatSpeakingTime(minutes: number) {
  const total = Math.round(minutes);
  const days = Math.floor(total / (24 * 60));
  const hours = Math.floor(total / 60) % 24;
  const remaining = total % 60;
  return [days && `${days}d`, hours && `${hours}h`, remaining && `${remaining}m`]
    .filter(Boolean)
    .join(" ") || "0m";
}

const compactWords = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

export function formatCompactWords(value: number) {
  return compactWords.format(value).replace("K", "k");
}

export function formatWords(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatDate(value?: string | null) {
  if (!value) {
    return "Unknown date";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

export function formatDuration(value?: number | null) {
  if (!value || value <= 0) {
    return "Unknown";
  }

  return formatSpeakingTime(value / 60);
}
