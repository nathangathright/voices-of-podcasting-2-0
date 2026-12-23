# Podcasting 2.0 Guests

This repo now contains a small Astro site that renders `podcasting20_guests.json` into a guest directory using default Tailwind styling.

## Local development

```bash
nvm use
corepack pnpm install
corepack pnpm dev
```

Use an LTS Node runtime. The repo includes an `.nvmrc` pinned to Node 24.
`pnpm` is the supported package manager for this repo.

## Cloudflare Pages

Use the standard Astro static deployment settings in Cloudflare Pages:

- Framework preset: `Astro`
- Build command: `pnpm build`
- Build output directory: `dist`

For a local Cloudflare-style preview after building:

```bash
corepack pnpm build
corepack pnpm preview
```

## Data files

- `podcasting20_episodes.json` is the source of truth for episode history.
- `podcasting20_guests.json` is derived from the episode file and used directly by the Astro site.

## Guest schema

Each guest object includes:

- `name`
- `mastodon_link`
- `img_url`
- `episodes`
- `episode_count`

Each guest episode entry includes:

- `episode_number`
- `title`
- `link`
- `transcript_url`

## Updating the archive

1. Replace `episodes-api-response.json` with a fresh PodcastIndex API response.
2. Run:

```bash
python3 update_from_api_response.py
```

This will append new episodes, backfill missing episode metadata when available, and rebuild `podcasting20_guests.json`.
