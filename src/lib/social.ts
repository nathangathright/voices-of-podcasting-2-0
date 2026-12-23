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

export function formatLastHeard(timestamp: number, todayUtcDay: number) {
  const dayMs = 86_400_000;
  const start = new Date(timestamp);
  const today = new Date(todayUtcDay * dayMs);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  let months = (year - start.getUTCFullYear()) * 12 + month - start.getUTCMonth();

  // A Jan 31 appearance reaches one month on the last day of February.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (today.getUTCDate() < Math.min(start.getUTCDate(), lastDay)) months--;

  if (months < 1) return `${Math.max(0, todayUtcDay - Math.floor(timestamp / dayMs))}d`;
  if (months < 12) return `${months}mo`;
  const years = Math.floor(months / 12);
  return months % 12 ? `${years}y ${months % 12}mo` : `${years}y`;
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

export function formatMinutes(value: number) {
  if (value >= 100) {
    return `${value.toFixed(1)} min`;
  }
  return `${value.toFixed(2)} min`;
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
