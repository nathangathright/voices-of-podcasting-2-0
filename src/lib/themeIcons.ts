import {
  Asterism, BadgeDollarSign, Star, Bitcoin, BrainCircuit, ChartNoAxesCombined,
  FileVideo, Fingerprint, Headphones, HeartHandshake,
  FileText, Music, Newspaper, Radio,
  RadioTower, Rss, Server, CodeXml, Zap,
  createLucideIcon, type LucideIcon,
} from 'lucide-react'

// Lucide MessageCircle with the CloudLightning bolt shifted up five units.
const MessageCircleLightning = createLucideIcon('MessageCircleLightning', [
  ['path', { d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719', key: 'bubble' }],
  ['path', { d: 'm13 7-3 5h4l-3 5', key: 'bolt' }],
])

// Solid commit points stay legible at the leaderboard's 16px size.
const GitDiamond = createLucideIcon('GitDiamond', [
  ['rect', { x: 4.5, y: 4.5, width: 15, height: 15, rx: 2, transform: 'rotate(45 12 12)', key: 'frame' }],
  ['path', { d: 'M8 5.4l8 8M11.5 8.9v7.2', key: 'branch' }],
  ['circle', { cx: 11.5, cy: 8.9, r: 1.8, fill: 'currentColor', stroke: 'none', key: 'fork' }],
  ['circle', { cx: 11.5, cy: 16.1, r: 1.8, fill: 'currentColor', stroke: 'none', key: 'base' }],
  ['circle', { cx: 16, cy: 13.4, r: 1.8, fill: 'currentColor', stroke: 'none', key: 'tip' }],
])

const Podping = createLucideIcon('Podping', [
  ['path', { d: 'M1.5 12 6.75 3h10.5L22.5 12l-5.25 9H6.75Z', key: 'hexagon' }],
  ['path', { d: 'M4 7.7A13 13 0 0 1 20 16M5.4 12a9 9 0 0 1 10.8 5.5M6.5 16a5 5 0 0 1 5.6 3', key: 'waves' }],
])

export const themeIcons = new Map<string, LucideIcon>([
  ['Value for Value', HeartHandshake],
  ['Podcast economics', ChartNoAxesCombined],
  ['Listening apps and platforms', Headphones],
  ['Podcast hosting', Server],
  ['Podcast advertising', BadgeDollarSign],
  ['Bitcoin and digital currencies', Bitcoin],
  ['Music and artists', Music],
  ['RSS publishing', Rss],
  ['Software and infrastructure', GitDiamond],
  ['Video distribution', FileVideo],
  ['Podcast namespace and tags', CodeXml],
  ['Artificial intelligence', BrainCircuit],
  ['Wallets and the Lightning Network', Zap],
  ['Feed identifiers and indexing', Fingerprint],
  ['Live streams and chat', Radio],
  ['Boostagrams', MessageCircleLightning],
  ['Fediverse', Asterism],
  ['Broadcast radio', RadioTower],
  ['Podping', Podping],
  ['Chapters and transcripts', FileText],
  ['Podnews and industry coverage', Newspaper],
  ['TrueFans', Star],
])
