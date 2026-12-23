export function normalizeEpisodeTitle(episodeNumber: number, title: string) {
  const normalizedTitle = title.trim();
  const prefixedTitlePattern = new RegExp(`^Episode\\s+${episodeNumber}(?::\\s*|\\s*$)`, "i");

  return normalizedTitle.replace(prefixedTitlePattern, "").trim();
}

export function getEpisodeDisplayTitle(episodeNumber: number, title: string) {
  const normalizedTitle = normalizeEpisodeTitle(episodeNumber, title);
  return normalizedTitle || `Episode ${episodeNumber}`;
}

export function getEpisodeFullTitle(episodeNumber: number, title: string) {
  const normalizedTitle = normalizeEpisodeTitle(episodeNumber, title);
  return normalizedTitle ? `Episode ${episodeNumber}: ${normalizedTitle}` : `Episode ${episodeNumber}`;
}
