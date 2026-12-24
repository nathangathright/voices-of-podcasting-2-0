import {
  Asterism, BadgeDollarSign, Star, ChartNoAxesCombined,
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

// Lucide BrainCircuit with its filled nodes redrawn as round-capped strokes.
const BrainCircuitDots = createLucideIcon('BrainCircuitDots', [
  ['path', { d: 'M12 13h4', key: 'line0' }],
  ['path', { d: 'M12 18h6a2 2 0 0 1 2 2v1', key: 'line1' }],
  ['path', { d: 'M12 8h8', key: 'line2' }],
  ['path', { d: 'M12 9a4.17 4.17 0 0 1-3 4', key: 'line3' }],
  ['path', { d: 'M16 8V5a2 2 0 0 1 2-2', key: 'line4' }],
  ['path', { d: 'M6 18a4 4 0 0 1-2-7.465', key: 'line5' }],
  ['path', { d: 'M6.004 5.125a4 4 0 0 0-2.526 5.77', key: 'line6' }],
  ['path', { d: 'M6.294 6.294A3 3 0 1 1 12 5v13a4 4 0 1 1-7.967-.518', key: 'line7' }],
  ['path', { d: 'M16 13h0M18 3h0M20 21h0M20 8h0', strokeWidth: 3, key: 'nodes' }],
])

// Round commit points stay legible at the leaderboard's 16px size.
const GitDiamond = createLucideIcon('GitDiamond', [
  ['rect', { x: 4.5, y: 4.5, width: 15, height: 15, rx: 2, transform: 'rotate(45 12 12)', key: 'frame' }],
  ['path', { d: 'M8 5.4l8 8M11.5 8.9v7.2', key: 'branch' }],
  ['path', { d: 'M11.5 8.9h0M11.5 16.1h0M16 13.4h0', strokeWidth: 3.6, key: 'commits' }],
])

const Podping = createLucideIcon('Podping', [
  ['path', { d: 'M1.5 12 6.75 3h10.5L22.5 12l-5.25 9H6.75Z', key: 'hexagon' }],
  ['path', { d: 'M4 7.7A13 13 0 0 1 20 16M5.4 12a9 9 0 0 1 10.8 5.5M6.5 16a5 5 0 0 1 5.6 3', key: 'waves' }],
])

const BitcoinGlyph = createLucideIcon('BitcoinGlyph', [
  ['path', { d: 'M5 5h8.8a3.5 3.5 0 0 1 0 7H7.5h7.2a3.5 3.5 0 0 1 0 7H5M7.5 5v14M10 5V2m4 3V2m-4 20v-3m4 3v-3', key: 'glyph' }],
])

export const themeIcons = new Map<string, LucideIcon>([
  ['Value for Value', HeartHandshake],
  ['Podcast economics', ChartNoAxesCombined],
  ['Listening apps and platforms', Headphones],
  ['Podcast hosting', Server],
  ['Podcast advertising', BadgeDollarSign],
  ['Bitcoin and digital currencies', BitcoinGlyph],
  ['Music and artists', Music],
  ['RSS publishing', Rss],
  ['Software and infrastructure', GitDiamond],
  ['Video distribution', FileVideo],
  ['Podcast namespace and tags', CodeXml],
  ['Artificial intelligence', BrainCircuitDots],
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
