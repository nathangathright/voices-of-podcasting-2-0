// Bare "mint" and "arch" have unrelated meanings in the transcripts.
const linuxTerms = [
  'linux', 'ubuntu', 'debian', 'fedora', 'raspbian', 'raspberry pi os', 'nixos', 'nix os',
  'pop os', 'red hat enterprise linux', 'rhel', 'centos', 'gentoo', 'manjaro', 'opensuse',
  'arch linux', 'linux mint', 'omarchy',
  // Omarchy spellings verified in the transcripts.
  'omarchi', 'omarchie', 'omarci', 'amarchi', 'homarchi', 'ohmarchi', 'ohmarchy',
  'omarchi4', 'marchy', 'marchi', 'marchie',
]
const linuxAliases = new Set([...linuxTerms, 'pop!_os', 'pop! os', 'red hat', 'oh marchy'])
const linuxMatch = [
  ...linuxTerms, 'running mint', 'mint running', 'ran red hat', 'red hat 5', 'red hat 6',
].map(term => `"${term}"`).join(' OR ')

const podpingTerms = ['podping', 'podpings', 'pod ping', 'pod pings', 'feed update', 'feed updates']

const fediverseTerms = [
  'fediverse', 'mastodon', 'activitypub', 'activity pub', 'podcast index social',
  'podcastindex social', 'podcast index dot social', 'podcastindex dot social',
]
const fediverseAliases = new Set([...fediverseTerms, 'podcastindex.social', 'podcast index social network'])

// Bare "meta" usually means self-referential or metadata. Count only verified company references.
const metaTerms = [
  'facebook', 'instagram', 'whatsapp', 'google and meta', 'meta and google', 'tiktok and meta',
  'anti meta', 'somebody at meta', 'meta added', 'meta is dead', 'meta says', 'meta filed',
  'meta will only', 'meta ai', 'to a meta yeah', "meta that's a disgusting",
]

export function topicKey(name: string) {
  const key = name.toLowerCase()
  if (key === 'bitcoin') return 'bitcoin and digital currencies'
  if (key === 'facebook' || key === 'instagram' || key === 'whatsapp') return 'meta'
  if (key === 'venmo') return 'paypal'
  if (key === 'aws') return 'amazon'
  if (key === 'pod verse') return 'podverse'
  if (/^true fans?$/.test(key)) return 'truefans'
  if (key === 'pocket cast' || key === 'pocketcasts') return 'pocket casts'
  if (key === 'tik tok' || key === 'tick tock') return 'tiktok'
  if (key === 'lightning network') return 'wallets and the lightning network'
  if (podpingTerms.includes(key) || key === 'podping and feed updates') return 'podping'
  if (fediverseAliases.has(key)) return 'fediverse'
  if (linuxAliases.has(key)) return 'linux'
  if (['chrome', 'gmail', 'google reader', 'android', 'gemini'].includes(key)) return 'google'
  if (['mac', 'macintosh', 'apple pay', 'app store', 'safari'].includes(key)) return 'apple'
  if (key === 'birmingham') return 'alabama'
  if (key === 'miami') return 'florida'
  if (key === 'houston' || key === 'dallas' || key === 'austin') return 'texas'
  if (/^super ?chats?$/.test(key)) return 'boostagrams'
  if (key === 'windows' || key === 'excel') return 'microsoft'
  if (key === 'brooklyn') return 'new york'
  if (key === 'america') return 'united states'
  if (key === 'amsterdam' || key === 'holland' || key === 'the netherlands') return 'netherlands'
  return key
}

// One FTS query counts overlapping turns once. Texas already matches Texas Hill Country.
export function groupedTopicMatch(name: string) {
  switch (topicKey(name)) {
    case 'united states': return '"United States" OR "America"'
    case 'netherlands': return '"Netherlands" OR "Holland" OR "Amsterdam"'
    case 'new york': return '("New York" NOT ("New York Times" OR "New York Time")) OR "Brooklyn"'
    case 'bitcoin and digital currencies': return '"Bitcoin"'
    case 'meta': return metaTerms.map(term => `"${term}"`).join(' OR ')
    case 'paypal': return '"PayPal" OR "Venmo"'
    case 'amazon': return '"Amazon" OR "AWS"'
    case 'podverse': return '"Podverse" OR "Pod Verse"'
    // Skip the general idea of 1,000 true fans.
    case 'truefans': return '"TrueFans" OR ("True Fans" NOT ("1000 True Fans" OR "Thousand True Fans" OR "your True Fans can"))'
    case 'pocket casts': return '"Pocket Casts" OR "Pocket Cast" OR "PocketCasts"'
    case 'tiktok': return '"TikTok" OR "Tik Tok" OR "Tick Tock"'
    case 'wallets and the lightning network': return '"Lightning Network"'
    case 'podping': return podpingTerms.map(term => `"${term}"`).join(' OR ')
    case 'fediverse': return fediverseTerms.map(term => `"${term}"`).join(' OR ')
    case 'linux': return linuxMatch
    case 'google': return '"Google" OR "Chrome" OR "Gmail" OR "Android" OR "Gemini"'
    case 'apple': return '"Apple" OR "Mac" OR "Macintosh" OR "App Store" OR "Safari"'
    case 'microsoft': return '"Microsoft" OR "Windows" OR ("Excel" NOT ("really excel" OR "be excel" OR "going to excel"))'
    case 'boostagrams': return '"Boostagrams" OR "Boostagram" OR "Super Chat" OR "Super Chats" OR "Superchat" OR "Superchats"'
    case 'alabama': return '"Alabama" OR "Birmingham"'
    case 'florida': return '"Florida" OR "Miami"'
    case 'texas': return '"Texas" OR "Fredericksburg" OR "Houston" OR "Dallas" OR "Austin"'
  }
}

export function topicMatch(name: string) {
  return groupedTopicMatch(name) ?? '"' + name.replaceAll('"', '""') + '"'
}
