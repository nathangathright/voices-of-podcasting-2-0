"""Rebuild the local label resolver using canonical credits and cached audio analysis."""
import json
import sys
from pathlib import Path

from analysis import generate as analysis

ROOT = Path(__file__).resolve().parents[1]

site = json.loads((ROOT / "src/data/guests.generated.json").read_text())
hosts = [s for s in site["speakers"] if s["roleBucket"] == "host"]
episodes = []
for item in site["episodes"]:
    guests = [{**g, "roleBucket": "guest"} for g in item["guests"]]
    cached = analysis.cached_transcript_path(item["episodeId"]).exists()
    episodes.append({
        **item,
        "title": f"Episode {item['episodeNumber']}: {item['title']}",
        "participants": hosts + guests,
        "link": item["episodeUrl"],
        "transcriptUrl": item["transcriptSourceUrl"]
        if cached and item["transcriptStatus"] != "missing" else None,
        "needsReview": any(g["reviewStatus"] == "unscored" for g in guests),
    })

if not analysis.DIARIZATION_CACHE.is_dir():
    sys.exit("No local diarization cache. Keeping the saved resolver dataset.")
result = analysis.build_label_resolver_dataset({"generatedAt": site["generatedAt"], "episodes": episodes})
analysis.write_resolver_output(result)
print(f"Prepared {len(result['episodes'])} episodes for speaker review.")
