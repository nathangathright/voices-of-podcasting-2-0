"""Build the episode 96 trial from Parakeet words and two pyannote passes."""

import json
import re
from pathlib import Path
from render import render

root = Path(".cache/parakeet/pc20-96")
chunks = sorted(
    (json.loads(p.read_text()) for p in root.glob("chunk-*.json")),
    key=lambda c: c["start"],
)
rows = []
last = 0
for chunk in chunks:
    assert last == chunk["start"]
    last = chunk["end"]
    for word in chunk["words"]:
        start = round(chunk["start"] + word["t0Ms"])
        end = round(chunk["start"] + word["t1Ms"])
        text = word["text"]
        text = re.sub(r"^Boom[iy]\b", "Bumi", text)
        text = re.sub(r"^ALBI\b", "Alby", text)
        if 1512000 <= start < 1513000 and text == "IV":
            text = "Alby"
        # The unprompted audio at 1:19:33 and the publisher both say
        # "Michael and Moritz". The vocabulary-biased pass inserted a surname.
        if 4773500 <= start <= 4773600 and text == "Bumann?":
            rows.extend([[4773600, 4773680, "and"], [4773680, 4774240, "Moritz?"]])
        else:
            rows.append([start, end, text])
assert abs(last - 5750000) < 10
for row, following in zip(rows, rows[1:]):
    if following[0] - row[1] <= 320:
        row[1] = following[0]
render(96, trial_words=rows)
