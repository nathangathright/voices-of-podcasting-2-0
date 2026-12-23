import {
  createColumnHelper,
  createTable,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
} from "@tanstack/table-core";

import "./style.css";

type ConfidenceBand = "high" | "medium" | "low";
type RoleBucket = "host" | "guest" | "substitute" | "unknown";
type ViewMode = "leaderboard" | "resolver";

type Speaker = {
  speakerId: string;
  displayName: string;
  roleBucket: RoleBucket;
  avatarUrl?: string | null;
  profileUrl?: string | null;
  profileLinks?: { label: string; url: string }[] | null;
};

type LeaderboardRow = Speaker & {
  minutesSpoken: number;
  wordsSpoken: number;
  episodesAppeared: number;
  reviewedEpisodeCount: number;
  autoScoredEpisodeCount: number;
  flaggedEpisodeCount: number;
  confidenceScore: number;
  confidenceBand: ConfidenceBand;
};

type Episode = {
  episodeId: string;
  episodeNumber: number;
  title: string;
  publishedAt?: string | null;
  link?: string | null;
  audioUrl?: string | null;
  transcriptUrl?: string | null;
  participants: Speaker[];
};

type Dataset = {
  generatedAt: string;
  leaderboard: LeaderboardRow[];
  episodes: Episode[];
};

type ResolverAnonymousSpeaker = {
  speaker: string;
  durationSeconds: number;
  share: number;
  segmentCount: number;
  firstStartSeconds?: number | null;
  suggestedSpeakerId?: string | null;
  existingSpeakerId?: string | null;
};

type ResolverTranscriptBlock = {
  anonymousSpeaker: string;
  startSeconds: number;
  endSeconds: number;
  text: string;
  cueCount: number;
};

type ResolverEpisode = Episode & {
  status?: string | null;
  hostConfidence?: string | null;
  guestConfidence?: string | null;
  note?: string | null;
  transcriptBlocks: ResolverTranscriptBlock[];
  anonymousSpeakers: ResolverAnonymousSpeaker[];
};

type ResolverDataset = {
  generatedAt: string;
  episodes: ResolverEpisode[];
};

type LabelDrafts = Record<string, Record<string, string>>;

const LABEL_DRAFT_STORAGE_KEY = "boardroom.labelResolverDrafts.v1";

const appNode = document.querySelector<HTMLDivElement>("#app");

if (!appNode) {
  throw new Error("App container not found.");
}

const app = appNode;
const columnHelper = createColumnHelper<LeaderboardRow>();

const state: {
  dataset: Dataset | null;
  resolverDataset: ResolverDataset | null;
  view: ViewMode;
  search: string;
  searchDraft: string;
  sorting: SortingState;
  resolverSelectedEpisodeId: string | null;
  labelDrafts: LabelDrafts;
  copyMessage: string | null;
} = {
  dataset: null,
  resolverDataset: null,
  view: getViewFromLocation(),
  search: "",
  searchDraft: "",
  sorting: [{ id: "minutesSpoken", desc: true }],
  resolverSelectedEpisodeId: null,
  labelDrafts: loadLabelDrafts(),
  copyMessage: null,
};

let searchCommitTimer: number | null = null;
let copyMessageTimer: number | null = null;

window.addEventListener("popstate", () => {
  const nextView = getViewFromLocation();
  if (state.view === nextView) {
    return;
  }
  state.view = nextView;
  state.copyMessage = null;
  render();
});

void bootstrap();

async function bootstrap() {
  renderLoading();
  try {
    const [leaderboardResponse, resolverResponse] = await Promise.all([
      fetch("/data/podcasting20-leaderboard.json"),
      fetch("/data/podcasting20-label-resolver.json"),
    ]);

    if (!leaderboardResponse.ok) {
      throw new Error(`Failed to load dataset (${leaderboardResponse.status})`);
    }

    state.dataset = (await leaderboardResponse.json()) as Dataset;

    if (resolverResponse.ok) {
      state.resolverDataset = (await resolverResponse.json()) as ResolverDataset;
      state.resolverSelectedEpisodeId = state.resolverDataset.episodes[0]?.episodeId ?? null;
    } else {
      state.resolverDataset = { generatedAt: "", episodes: [] };
      state.resolverSelectedEpisodeId = null;
    }

    state.searchDraft = state.search;
    syncViewUrl(state.view, true);
    render();
  } catch (error) {
    renderError(error instanceof Error ? error.message : "Unknown error");
  }
}

function renderLoading() {
  app.innerHTML = `
    <main class="page-shell">
      <p class="status-message">Loading leaderboard data…</p>
    </main>
  `;
}

function renderError(message: string) {
  app.innerHTML = `
    <main class="page-shell">
      <section class="error-panel">
        <h1>Leaderboard unavailable</h1>
        <p>${escapeHtml(message)}</p>
        <p>Run <code>vp run generate:leaderboard</code> and reload the page.</p>
      </section>
    </main>
  `;
}

function render(options: { focusSearch?: boolean } = {}) {
  const dataset = state.dataset;
  if (!dataset) {
    renderLoading();
    return;
  }

  const resolverDataset = state.resolverDataset ?? { generatedAt: "", episodes: [] };
  const unresolvedCount = resolverDataset.episodes.length;
  const selectedResolverEpisode =
    state.view === "resolver" ? getSelectedResolverEpisode(resolverDataset) : null;
  const audioSnapshot = captureResolverAudioSnapshot();

  app.innerHTML = `
    <main class="page-shell">
      <header class="page-header">
        <div class="page-header-row">
          <div>
            <h1>Podcasting 2.0 leaderboard</h1>
            <p class="page-subtitle">Leaderboard and diarization label resolution</p>
          </div>
          <div class="view-toggle" role="tablist" aria-label="Views">
            <button class="view-toggle-button ${state.view === "leaderboard" ? "view-toggle-active" : ""}" type="button" data-view="leaderboard">
              Leaderboard
            </button>
            <button class="view-toggle-button ${state.view === "resolver" ? "view-toggle-active" : ""}" type="button" data-view="resolver">
              Resolve labels
              <span class="resolver-count">${unresolvedCount}</span>
            </button>
          </div>
        </div>
      </header>

      ${state.view === "leaderboard" ? renderLeaderboardView(dataset) : renderResolverView(resolverDataset, selectedResolverEpisode)}
    </main>
  `;

  bindControls();
  restoreResolverAudioSnapshot(audioSnapshot, selectedResolverEpisode);

  if (options.focusSearch) {
    const search = document.querySelector<HTMLInputElement>("#search");
    search?.focus();
    const cursor = state.searchDraft.length;
    search?.setSelectionRange(cursor, cursor);
  }
}

function renderLeaderboardView(dataset: Dataset) {
  const filteredRows = dataset.leaderboard.filter((row) => {
    const query = state.search.trim().toLowerCase();
    if (!query) {
      return true;
    }
    return row.displayName.toLowerCase().includes(query);
  });

  const table = createLeaderboardTable(filteredRows);
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const rows = table.getRowModel().rows;

  return `
    <div class="search-block">
      <div class="search-input-wrap">
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M13.75 13.75L18 18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          <circle cx="8.75" cy="8.75" r="5.75" stroke="currentColor" stroke-width="1.5"/>
        </svg>
        <input id="search" type="search" value="${escapeHtml(state.searchDraft)}" placeholder="Search speakers..." />
      </div>
    </div>

    <section class="table-shell">
      <table>
        <thead>
          <tr>
            ${headers.map((header) => renderHeaderCell(header.column.id, String(header.column.columnDef.header ?? header.column.id))).join("")}
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((row) => {
              const speaker = row.original;
              return `
                <tr>
                  ${row
                    .getVisibleCells()
                    .map((cell) => renderBodyCell(cell.column.id, speaker))
                    .join("")}
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </section>
  `;
}

function renderResolverView(
  resolverDataset: ResolverDataset,
  selectedEpisode: ResolverEpisode | null,
) {
  const filteredEpisodes = getFilteredResolverEpisodes(resolverDataset);
  return `
    <div class="search-block">
      <div class="search-input-wrap">
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M13.75 13.75L18 18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          <circle cx="8.75" cy="8.75" r="5.75" stroke="currentColor" stroke-width="1.5"/>
        </svg>
        <input id="search" type="search" value="${escapeHtml(state.searchDraft)}" placeholder="Search episodes or speakers..." />
      </div>
    </div>

    <section class="resolver-shell">
      <aside class="resolver-sidebar">
        <div class="resolver-episode-list">
          ${filteredEpisodes.length > 0 ? filteredEpisodes.map((episode) => renderResolverEpisodeButton(episode, episode.episodeId === selectedEpisode?.episodeId)).join("") : '<p class="resolver-empty">No unresolved episodes match the current search.</p>'}
        </div>
      </aside>
      <section class="resolver-detail">
        ${selectedEpisode ? renderResolverEpisodeDetail(selectedEpisode) : '<div class="resolver-empty-panel"><p>Select an episode to start assigning guest labels.</p></div>'}
      </section>
    </section>
  `;
}

function renderResolverEpisodeButton(episode: ResolverEpisode, active: boolean) {
  const readyCount = episode.anonymousSpeakers.filter((speaker) =>
    getResolverAssignment(episode, speaker),
  ).length;
  return `
    <button class="resolver-episode-button ${active ? "resolver-episode-active" : ""}" type="button" data-resolver-episode="${episode.episodeId}">
      <strong>${escapeHtml(episode.title)}</strong>
      <span class="resolver-episode-participants">${escapeHtml(episode.participants.map((participant) => participant.displayName).join(", "))}</span>
      <div class="resolver-episode-meta">
        <span class="resolver-episode-status">${readyCount}/${episode.anonymousSpeakers.length} assigned</span>
      </div>
    </button>
  `;
}

function renderResolverEpisodeDetail(episode: ResolverEpisode) {
  const patch = buildEpisodeLabelPatch(episode);
  const hasAudio = Boolean(episode.audioUrl);

  return `
    <div class="resolver-detail-header">
      <div>
        <h2>${escapeHtml(episode.title)}</h2>
        <p class="resolver-note">${escapeHtml(episode.note ?? "Assign each anonymous speaker to a known participant, then copy the JSON patch into podcasting20_diarization_labels.json.")}</p>
      </div>
      <div class="resolver-actions">
        <button class="resolver-action-button" type="button" data-copy-episode="${episode.episodeId}">
          Copy episode patch
        </button>
        <button class="resolver-action-button resolver-action-secondary" type="button" data-copy-all="true">
          Copy all drafts
        </button>
      </div>
    </div>

    <div class="resolver-links">
      ${episode.link ? `<a href="${escapeHtml(episode.link)}" target="_blank" rel="noreferrer">Episode page</a>` : ""}
      ${episode.audioUrl ? `<a href="${escapeHtml(episode.audioUrl)}" target="_blank" rel="noreferrer">Audio</a>` : ""}
      ${episode.transcriptUrl ? `<a href="${escapeHtml(episode.transcriptUrl)}" target="_blank" rel="noreferrer">Transcript</a>` : ""}
    </div>

    ${
      episode.audioUrl
        ? `
          <section class="resolver-audio-panel">
            <audio
              class="resolver-audio-player"
              data-resolver-audio="true"
              controls
              preload="metadata"
              src="${escapeHtml(episode.audioUrl)}"
            ></audio>
          </section>
        `
        : ""
    }
    <div class="resolver-grid">
      ${episode.anonymousSpeakers
        .slice()
        .sort(
          (left, right) =>
            (left.firstStartSeconds ?? Number.MAX_SAFE_INTEGER) -
            (right.firstStartSeconds ?? Number.MAX_SAFE_INTEGER),
        )
        .map((speaker) => renderResolverSpeakerCard(episode, speaker, hasAudio))
        .join("")}
    </div>

    <section class="resolver-transcript-panel">
      <div class="resolver-transcript-header">
        <h3>Transcript</h3>
        <p>Each reassignment updates every block tied to the same diarized speaker.</p>
      </div>
      <div class="resolver-transcript-list">
        ${episode.transcriptBlocks.length > 0 ? episode.transcriptBlocks.map((block) => renderTranscriptBlock(episode, block, hasAudio)).join("") : '<p class="resolver-empty">Transcript blocks are unavailable for this episode.</p>'}
      </div>
    </section>

    <section class="resolver-patch">
      <div class="resolver-patch-header">
        <h3>Labels patch</h3>
        ${state.copyMessage ? `<p class="resolver-copy-message">${escapeHtml(state.copyMessage)}</p>` : ""}
      </div>
      <pre>${escapeHtml(patch)}</pre>
    </section>
  `;
}

function renderTranscriptBlock(
  episode: ResolverEpisode,
  block: ResolverTranscriptBlock,
  hasAudio: boolean,
) {
  const currentSpeakerId = getResolverAssignment(episode, {
    speaker: block.anonymousSpeaker,
    durationSeconds: 0,
    share: 0,
    segmentCount: 0,
  });
  const displayName = currentSpeakerId
    ? renderSpeakerIdLabel(episode, currentSpeakerId)
    : formatAnonymousSpeakerLabel(block.anonymousSpeaker);

  return `
    <article class="resolver-transcript-block">
      <div class="resolver-transcript-meta">
        <div class="resolver-transcript-meta-row">
          <span class="resolver-transcript-speaker">${escapeHtml(displayName)}</span>
          <span class="resolver-transcript-anon">${escapeHtml(block.anonymousSpeaker)}</span>
          ${formatResolverFirstSpeaks(block.startSeconds, hasAudio)}
        </div>
        <label class="resolver-inline-field">
          <span>Assign speaker</span>
          <select data-assignment-select="true" data-episode-id="${episode.episodeId}" data-anon-speaker="${block.anonymousSpeaker}">
            <option value="">Unassigned</option>
            ${episode.participants
              .map(
                (participant) =>
                  `<option value="${escapeHtml(participant.speakerId)}" ${participant.speakerId === currentSpeakerId ? "selected" : ""}>${escapeHtml(participant.displayName)}</option>`,
              )
              .join("")}
          </select>
        </label>
      </div>
      <p class="resolver-transcript-text">${escapeHtml(block.text)}</p>
    </article>
  `;
}

function renderResolverSpeakerCard(
  episode: ResolverEpisode,
  speaker: ResolverAnonymousSpeaker,
  hasAudio: boolean,
) {
  const selectedValue = getResolverAssignment(episode, speaker);
  const suggestedValue = speaker.suggestedSpeakerId ?? "";
  const firstSpeaks = formatResolverFirstSpeaks(speaker.firstStartSeconds, hasAudio);

  return `
    <article class="resolver-speaker-card">
      <div class="resolver-speaker-header">
        <div>
          <h3>${escapeHtml(speaker.speaker)}</h3>
          <p>${formatMinutes(speaker.durationSeconds / 60)} · ${formatPercent(speaker.share)} · ${speaker.segmentCount} segments · First speaks ${firstSpeaks}</p>
        </div>
      </div>

      <label class="resolver-field">
        <span>Assign to</span>
        <select data-assignment-select="true" data-episode-id="${episode.episodeId}" data-anon-speaker="${speaker.speaker}">
          <option value="">Unassigned</option>
          ${episode.participants
            .map(
              (participant) =>
                `<option value="${escapeHtml(participant.speakerId)}" ${participant.speakerId === selectedValue ? "selected" : ""}>${escapeHtml(participant.displayName)}</option>`,
            )
            .join("")}
        </select>
        <div class="resolver-hints">
          ${speaker.existingSpeakerId ? `<p>Existing label: <code>${escapeHtml(renderSpeakerIdLabel(episode, speaker.existingSpeakerId))}</code></p>` : ""}
          ${suggestedValue && suggestedValue !== speaker.existingSpeakerId ? `<p>Suggested label: <code>${escapeHtml(renderSpeakerIdLabel(episode, suggestedValue))}</code></p>` : ""}
        </div>
      </label>
    </article>
  `;
}

function createLeaderboardTable(data: LeaderboardRow[]) {
  const columns = [
    columnHelper.accessor("displayName", {
      id: "displayName",
      header: "Speaker",
    }),
    columnHelper.accessor("minutesSpoken", {
      id: "minutesSpoken",
      header: "Minutes",
    }),
    columnHelper.accessor("wordsSpoken", {
      id: "wordsSpoken",
      header: "Words",
    }),
    columnHelper.accessor("episodesAppeared", {
      id: "episodesAppeared",
      header: "Episodes",
    }),
  ];

  return createTable({
    data,
    columns,
    state: {
      sorting: state.sorting,
      columnPinning: {
        left: [],
        right: [],
      },
    },
    onStateChange: () => {},
    renderFallbackValue: "",
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
}

function bindControls() {
  const search = document.querySelector<HTMLInputElement>("#search");
  search?.addEventListener("input", () => {
    state.searchDraft = search.value;
    if (searchCommitTimer !== null) {
      window.clearTimeout(searchCommitTimer);
    }
    searchCommitTimer = window.setTimeout(() => {
      searchCommitTimer = null;
      if (state.search === state.searchDraft) {
        return;
      }
      state.search = state.searchDraft;
      render({ focusSearch: true });
    }, 120);
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-sort]")) {
    button.addEventListener("click", () => {
      cycleSort(button.dataset.sort ?? "");
      render();
    });
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    button.addEventListener("click", () => {
      snapshotResolverAudioState();
      state.view = (button.dataset.view as ViewMode) ?? "leaderboard";
      syncViewUrl(state.view);
      state.copyMessage = null;
      render();
    });
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-resolver-episode]")) {
    button.addEventListener("click", () => {
      snapshotResolverAudioState();
      state.resolverSelectedEpisodeId = button.dataset.resolverEpisode ?? null;
      state.copyMessage = null;
      render();
    });
  }

  for (const select of document.querySelectorAll<HTMLSelectElement>("[data-assignment-select]")) {
    select.addEventListener("change", () => {
      snapshotResolverAudioState();
      const episodeId = select.dataset.episodeId;
      const anonymousSpeaker = select.dataset.anonSpeaker;
      if (!episodeId || !anonymousSpeaker) {
        return;
      }
      if (!state.labelDrafts[episodeId]) {
        state.labelDrafts[episodeId] = {};
      }
      if (select.value) {
        state.labelDrafts[episodeId][anonymousSpeaker] = select.value;
      } else {
        delete state.labelDrafts[episodeId][anonymousSpeaker];
      }
      if (Object.keys(state.labelDrafts[episodeId]).length === 0) {
        delete state.labelDrafts[episodeId];
      }
      persistLabelDrafts();
      render();
    });
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-seek-seconds]")) {
    button.addEventListener("click", async () => {
      const seconds = Number(button.dataset.seekSeconds);
      if (!Number.isFinite(seconds)) {
        return;
      }

      const player = document.querySelector<HTMLAudioElement>("[data-resolver-audio]");
      if (!player) {
        return;
      }

      const seekAndPlay = async () => {
        player.currentTime = seconds;
        try {
          await player.play();
        } catch {
          // Ignore autoplay failures after a successful seek.
        }
      };

      if (player.readyState >= HTMLMediaElement.HAVE_METADATA) {
        await seekAndPlay();
        return;
      }

      const onLoadedMetadata = () => {
        void seekAndPlay();
      };

      player.addEventListener("loadedmetadata", onLoadedMetadata, { once: true });
      player.load();
    });
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy-episode]")) {
    button.addEventListener("click", async () => {
      const episodeId = button.dataset.copyEpisode;
      const episode = state.resolverDataset?.episodes.find((item) => item.episodeId === episodeId);
      if (!episode) {
        return;
      }
      await copyText(buildEpisodeLabelPatch(episode), `Copied patch for ${episode.title}.`);
    });
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy-all]")) {
    button.addEventListener("click", async () => {
      await copyText(buildAllLabelPatches(), "Copied all drafted patches.");
    });
  }

  bindAvatarFallbacks();
}

function cycleSort(columnId: string) {
  if (!columnId) {
    return;
  }

  const current = state.sorting[0];
  const defaultDesc = columnId !== "displayName";

  if (!current || current.id !== columnId) {
    state.sorting = [{ id: columnId, desc: defaultDesc }];
    return;
  }

  if (current.desc) {
    state.sorting = [{ id: columnId, desc: false }];
    return;
  }

  state.sorting = [];
}

function renderHeaderCell(columnId: string, label: string) {
  const current = state.sorting[0];
  const sorted = current?.id === columnId ? (current.desc ? "desc" : "asc") : null;
  const indicator = sorted === "desc" ? " ↓" : sorted === "asc" ? " ↑" : "";
  const isNumeric =
    columnId === "minutesSpoken" || columnId === "wordsSpoken" || columnId === "episodesAppeared";
  return `
    <th class="${isNumeric ? "numeric" : ""}">
      <button class="sort-button" type="button" data-sort="${columnId}">
        ${escapeHtml(label)}${indicator}
      </button>
    </th>
  `;
}

function renderBodyCell(columnId: string, row: LeaderboardRow) {
  if (columnId === "displayName") {
    return `<td>${renderSpeakerCell(row)}</td>`;
  }
  if (columnId === "minutesSpoken") {
    return `<td class="numeric">${escapeHtml(formatMinutes(row.minutesSpoken))}</td>`;
  }
  if (columnId === "wordsSpoken") {
    return `<td class="numeric">${escapeHtml(compactNumber(row.wordsSpoken))}</td>`;
  }
  if (columnId === "episodesAppeared") {
    return `<td class="numeric">${row.episodesAppeared}</td>`;
  }
  return "<td></td>";
}

function renderSpeakerCell(row: Speaker) {
  const initials = escapeHtml(getInitials(row.displayName));
  const avatar = row.avatarUrl
    ? `
      <span class="speaker-avatar-frame">
        <img
          class="speaker-avatar"
          src="${escapeHtml(row.avatarUrl)}"
          alt=""
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          data-avatar-image="true"
        />
        <span class="speaker-avatar speaker-avatar-fallback speaker-avatar-hidden" aria-hidden="true" data-avatar-fallback="true">${initials}</span>
      </span>
    `
    : `<span class="speaker-avatar speaker-avatar-fallback" aria-hidden="true">${initials}</span>`;
  const platform = row.profileUrl ? getPlatformIcon(row.profileUrl) : null;
  const platformIcon = platform
    ? `<img class="speaker-platform-icon" src="${escapeHtml(platform.src)}" alt="${escapeHtml(platform.label)}" loading="lazy" decoding="async" />`
    : "";
  const name = row.profileUrl
    ? `<a class="speaker-link" href="${escapeHtml(row.profileUrl)}" target="_blank" rel="noreferrer">${escapeHtml(row.displayName)}${platformIcon}</a>`
    : `<span class="speaker-name">${escapeHtml(row.displayName)}</span>`;
  return `
    <div class="speaker-cell">
      ${avatar}
      ${name}
    </div>
  `;
}

function bindAvatarFallbacks() {
  for (const image of document.querySelectorAll<HTMLImageElement>("[data-avatar-image]")) {
    image.addEventListener(
      "error",
      () => {
        const frame = image.closest<HTMLElement>(".speaker-avatar-frame");
        const fallback = frame?.querySelector<HTMLElement>("[data-avatar-fallback]");
        image.classList.add("speaker-avatar-hidden");
        fallback?.classList.remove("speaker-avatar-hidden");
      },
      { once: true },
    );
  }
}

function getPlatformIcon(profileUrl: string) {
  try {
    const host = new URL(profileUrl).hostname.toLowerCase();
    if (host === "github.com" || host.endsWith(".github.com")) {
      return { src: "/social/github.svg", label: "GitHub" };
    }
    if (host === "x.com" || host.endsWith(".x.com")) {
      return { src: "/social/x.svg", label: "X" };
    }
  } catch {
    return null;
  }

  return { src: "/social/mastodon.svg", label: "Mastodon" };
}

function getResolverAssignment(episode: ResolverEpisode, speaker: ResolverAnonymousSpeaker) {
  return (
    state.labelDrafts[episode.episodeId]?.[speaker.speaker] ??
    speaker.existingSpeakerId ??
    speaker.suggestedSpeakerId ??
    ""
  );
}

function getFilteredResolverEpisodes(resolverDataset: ResolverDataset) {
  const query = state.search.trim().toLowerCase();
  return resolverDataset.episodes.filter((episode) => {
    if (!query) {
      return true;
    }
    const haystack = [
      episode.title,
      ...episode.participants.map((participant) => participant.displayName),
      ...episode.transcriptBlocks.map((block) => block.text),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

function getSelectedResolverEpisode(resolverDataset: ResolverDataset) {
  const filteredEpisodes = getFilteredResolverEpisodes(resolverDataset);
  return (
    filteredEpisodes.find((episode) => episode.episodeId === state.resolverSelectedEpisodeId) ??
    filteredEpisodes[0] ??
    null
  );
}

function renderSpeakerIdLabel(episode: ResolverEpisode, speakerId: string) {
  return (
    episode.participants.find((participant) => participant.speakerId === speakerId)?.displayName ??
    speakerId
  );
}

function formatAnonymousSpeakerLabel(label: string) {
  if (label.startsWith("SPEAKER_")) {
    const suffix = label.split("_", 2)[1];
    const numeric = Number.parseInt(suffix, 10);
    if (Number.isFinite(numeric)) {
      return `SPEAKER ${String(numeric + 1).padStart(2, "0")}`;
    }
  }
  return label.replaceAll("_", " ");
}

function buildEpisodeLabelPatch(episode: ResolverEpisode) {
  const assignments = Object.fromEntries(
    episode.anonymousSpeakers
      .map((speaker) => [speaker.speaker, getResolverAssignment(episode, speaker)] as const)
      .filter((entry) => Boolean(entry[1])),
  );

  return JSON.stringify(
    {
      episodes: {
        [episode.episodeId]: assignments,
      },
    },
    null,
    2,
  );
}

function buildAllLabelPatches() {
  const episodes = state.resolverDataset?.episodes ?? [];
  const mergedEpisodes = Object.fromEntries(
    episodes
      .map((episode) => {
        const assignments = Object.fromEntries(
          episode.anonymousSpeakers
            .map((speaker) => [speaker.speaker, getResolverAssignment(episode, speaker)] as const)
            .filter((entry) => Boolean(entry[1])),
        );
        return [episode.episodeId, assignments] as const;
      })
      .filter((entry) => Object.keys(entry[1]).length > 0),
  );

  return JSON.stringify({ episodes: mergedEpisodes }, null, 2);
}

async function copyText(value: string, message: string) {
  try {
    await navigator.clipboard.writeText(value);
    setCopyMessage(message);
  } catch {
    setCopyMessage("Clipboard write failed. Copy from the patch block instead.");
  }
}

function setCopyMessage(message: string) {
  state.copyMessage = message;
  if (copyMessageTimer !== null) {
    window.clearTimeout(copyMessageTimer);
  }
  copyMessageTimer = window.setTimeout(() => {
    state.copyMessage = null;
    render();
  }, 2500);
  render();
}

function loadLabelDrafts(): LabelDrafts {
  try {
    const raw = window.localStorage.getItem(LABEL_DRAFT_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as LabelDrafts) : {};
  } catch {
    return {};
  }
}

function persistLabelDrafts() {
  window.localStorage.setItem(LABEL_DRAFT_STORAGE_KEY, JSON.stringify(state.labelDrafts));
}

function getInitials(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function formatMinutes(value: number) {
  if (value >= 1000) {
    return `${value.toFixed(0)} min`;
  }
  if (value >= 100) {
    return `${value.toFixed(1)} min`;
  }
  return `${value.toFixed(2)} min`;
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", {
    notation: value >= 1000 ? "compact" : "standard",
    maximumFractionDigits: value >= 1000 ? 1 : 0,
  }).format(value);
}

function formatPercent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function formatTimestamp(value?: number | null) {
  if (value === null || value === undefined) {
    return "unknown";
  }
  const totalSeconds = Math.floor(value);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatResolverFirstSpeaks(value?: number | null, hasAudio = false) {
  const timestamp = formatTimestamp(value);
  if (!hasAudio || value === null || value === undefined) {
    return escapeHtml(timestamp);
  }
  return `<button class="resolver-timestamp-button" type="button" data-seek-seconds="${value}">${escapeHtml(timestamp)}</button>`;
}

function getViewFromLocation(): ViewMode {
  const url = new URL(window.location.href);
  const view = url.searchParams.get("view");
  return view === "review" || view === "resolver" ? "resolver" : "leaderboard";
}

function syncViewUrl(view: ViewMode, replace = false) {
  const url = new URL(window.location.href);
  if (view === "resolver") {
    url.searchParams.set("view", "review");
  } else {
    url.searchParams.delete("view");
  }

  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) {
    return;
  }

  if (replace) {
    window.history.replaceState({}, "", nextUrl);
    return;
  }

  window.history.pushState({}, "", nextUrl);
}

type ResolverAudioSnapshot = {
  episodeId: string;
  currentTime: number;
  playing: boolean;
};

function captureResolverAudioSnapshot(): ResolverAudioSnapshot | null {
  const player = document.querySelector<HTMLAudioElement>("[data-resolver-audio]");
  if (!player || !state.resolverSelectedEpisodeId) {
    return null;
  }
  return {
    episodeId: state.resolverSelectedEpisodeId,
    currentTime: player.currentTime,
    playing: !player.paused,
  };
}

function snapshotResolverAudioState() {
  return captureResolverAudioSnapshot();
}

function restoreResolverAudioSnapshot(
  snapshot: ResolverAudioSnapshot | null,
  episode: ResolverEpisode | null,
) {
  const player = document.querySelector<HTMLAudioElement>("[data-resolver-audio]");
  if (!player || !snapshot || !episode || snapshot.episodeId !== episode.episodeId) {
    return;
  }

  const restore = async (attempt = 0) => {
    if (!player.isConnected) {
      return;
    }

    try {
      player.currentTime = snapshot.currentTime;
    } catch {
      if (attempt < 20) {
        window.setTimeout(() => {
          void restore(attempt + 1);
        }, 100);
      }
      return;
    }

    if (Math.abs(player.currentTime - snapshot.currentTime) > 0.5 && attempt < 20) {
      window.setTimeout(() => {
        void restore(attempt + 1);
      }, 100);
      return;
    }

    if (snapshot.playing) {
      try {
        await player.play();
      } catch {
        // Ignore autoplay rejections after a user interaction.
      }
    }
  };

  if (player.readyState >= HTMLMediaElement.HAVE_METADATA) {
    void restore();
    return;
  }

  player.addEventListener(
    "loadedmetadata",
    () => {
      void restore();
    },
    { once: true },
  );
  player.load();
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
