"""Discover recurring discussions in the corrected transcript index."""
import json
import re
import sys
from itertools import groupby
import sqlite3
from pathlib import Path

import numpy as np
from sklearn.cluster import KMeans
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.preprocessing import normalize

ROOT = Path(__file__).resolve().parents[2]
STOP = ENGLISH_STOP_WORDS.union("""
yeah yes right okay ok just like know going gonna got want think say said saying
thing things really little ve ll don didn doesn isn actually kind maybe
look let doing way good mean time stuff lot sort bit did make sure come went
use used using need great talking talk guy guys people wanna uh um oh
podcast podcasts podcasting dave adam curry jones new probably pretty
does getting hey man wow nice cool guess thank thanks tell
point interesting love different bad day week today work working exactly
believe basically totally blah obviously somebody
""".split())

# Reviewed cluster labels keyed by the two most characteristic terms.
# A new fit can split or merge clusters. Require review before publishing.
LABELS = {
    'chapters chapter': 'Chapters and transcripts',
    'social index': 'Fediverse',
    'wallet send': 'Wallets and the Lightning Network',
    'pod verse': 'Listening apps and platforms',
    'rss feed': 'RSS publishing',
    'donate org': 'Boostagrams',
    'value value value': 'Value for Value',
    'feed id': 'Feed identifiers and indexing',
    'activity pub': 'Fediverse',
    'booster grams': 'Boostagrams',
    'node lightning': 'Wallets and the Lightning Network',
    'bitcoin lightning': 'Bitcoin and digital currencies',
    'ai model': 'Artificial intelligence',
    'live stream': 'Live streams and chat',
    'ping pod ping': 'Podping',
    'radio station': 'Broadcast radio',
    'video youtube': 'Video distribution',
    'boost boost boost': 'Boostagrams',
    'music song': 'Music and artists',
    'news pod news': 'Podnews and industry coverage',
    'code server': 'Software and infrastructure',
    'hosting companies': 'Podcast hosting',
    'open open source': 'Software and infrastructure',
    'ad ads': 'Podcast advertising',
    'says boost': 'Boostagrams',
    'app apple': 'Listening apps and platforms',
    'money spotify': 'Podcast economics',
    'fans true fans': 'TrueFans',
    'tag namespace': 'Podcast namespace and tags',
}


# Include explicit mentions even when the surrounding discussion falls in another cluster.
THEME_TERMS = {
    'Podping': re.compile(r'\b(?:pod\s*pings?|feed\s+updates?)\b', re.I),
    'Bitcoin and digital currencies': re.compile(r'\bbitcoin\b', re.I),
    'Boostagrams': re.compile(r'\bsuper\s*chats?\b', re.I),
    'Wallets and the Lightning Network': re.compile(r'\blightning\s+network\b', re.I),
    'Fediverse': re.compile(
        r'\b(?:fediverse|mastodon|activity\s*pub|podcast\s*index(?:\s+dot\s+|[.\s]+)social)\b', re.I),
}


def windows(db):
    # Cross speaker changes to retain context. Never cross episodes or drop a short tail.
    rows = db.execute('SELECT episode,body,times FROM passages ORDER BY rowid')
    for episode, turns in groupby(rows, key=lambda row: row[0]):
        words, starts = [], []
        for _, body, times in turns:
            words.extend(body.split())
            starts.extend(map(int, times.split(',')))
        assert len(words) == len(starts)
        for indices in np.array_split(np.arange(len(words)), max(1, round(len(words) / 220))):
            a, b = int(indices[0]), int(indices[-1]) + 1
            yield episode, starts[a:b], ' '.join(words[a:b])


def main():
    db = sqlite3.connect(f"file:{ROOT}/.cache/search.sqlite?mode=ro", uri=True)
    docs = sorted(windows(db))
    print(len(docs), 'windows', flush=True)
    vectorizer = TfidfVectorizer(stop_words=sorted(STOP), token_pattern=r'(?u)\b[a-zA-Z][a-zA-Z]+\b',
                                 ngram_range=(1, 2), min_df=14, max_df=.35, sublinear_tf=True)
    features = vectorizer.fit_transform(d[2] for d in docs)
    terms = vectorizer.get_feature_names_out()
    vectors = normalize(TruncatedSVD(n_components=96, random_state=42).fit_transform(features))
    model = KMeans(n_clusters=36, random_state=42, n_init=8).fit(vectors)
    scores = vectors @ normalize(model.cluster_centers_).T
    groups = {}
    centers = {}
    seen = []
    for i in range(len(model.cluster_centers_)):
        members = np.flatnonzero(model.labels_ == i)
        center = np.asarray(features[members].mean(axis=0)).ravel()
        top = center.argsort()[::-1][:10]
        key = ' '.join(terms[top[:2]])
        name = LABELS.get(key)
        print(name or 'Unassigned', ', '.join(terms[top]))
        if not name:
            continue
        seen.append(key)
        centers[i] = center
        selected = members[scores[members, i] >= .50]
        groups.setdefault(name, []).append(selected[np.argsort(-scores[selected, i])])

    # Each window belongs to one cluster. Combine related clusters before
    # counting episodes and ranking examples against their original centers.
    themes = []
    for name, clusters in groups.items():
        selected = set(np.concatenate(clusters))
        if pattern := THEME_TERMS.get(name):
            selected.update(j for j, (_, _, text) in enumerate(docs) if pattern.search(text))
        examples = []
        # Take one example from each of the largest clusters before repeating.
        clusters.sort(key=len, reverse=True)
        candidates = (cluster[rank] for rank in range(max(map(len, clusters)))
                      for cluster in clusters if rank < len(cluster))
        for j in candidates:
            center = centers[model.labels_[j]]
            episode, starts, text = docs[j]
            if any(e['episode'] == episode for e in examples):
                continue
            # Choose a representative excerpt within the window and link its first word.
            words = text.split()
            offsets = list(range(0, max(1, len(words) - 31), 4))
            snippets = [' '.join(words[k:k+32]) for k in offsets]
            similarity = vectorizer.transform(snippets) @ center
            best = int(similarity.argmax())
            examples.append(dict(episode=episode, ms=starts[offsets[best]], excerpt=snippets[best] + '…'))
            if len(examples) == 3:
                break
        themes.append(dict(name=name, passages=len(selected), episodes=len({docs[j][0] for j in selected}),
                           examples=examples))
    if '--publish' in sys.argv:
        if sorted(seen) != sorted(LABELS):
            raise SystemExit(f'Review cluster labels before publishing. Missing {LABELS.keys() - set(seen)}')
        result = dict(episodes=len({d[0] for d in docs}), windows=len(docs),
                      themes=sorted(themes, key=lambda row: -row['passages']))
        (ROOT / 'src/data/topics.generated.json').write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    main()
