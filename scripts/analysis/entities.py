"""Extract recurring proper-name candidates for review with a subscription CLI."""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
import sqlite3

from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS

root = Path(__file__).resolve().parents[2]
db = sqlite3.connect(f'file:{root}/.cache/search.sqlite?mode=ro', uri=True)

names = Counter()
episodes = defaultdict(set)
word = r"[A-Z][a-zA-Z0-9]+"
for episode, body in db.execute('SELECT episode, body FROM passages'):
    for match in re.finditer(rf'\b{word}(?: {word}){{0,3}}\b', body):
        name = match.group()
        if not match.start() or body[match.start()-1] != ' ':
            continue
        if len(name) < 3 or any(w.lower() in ENGLISH_STOP_WORDS for w in name.split()):
            continue
        names[name] += 1
        episodes[name].add(episode)
candidates = [n for n,_ in names.most_common() if len(episodes[n]) >= 5][:600]
print(json.dumps(dict(enumerate(candidates))))
