"""Rebuild the local label resolver using canonical credits and cached audio analysis."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/boardroom/tools/podcasting20_leaderboard"))
import generate as board

site = json.loads((ROOT / "src/data/guests.generated.json").read_text())
hosts = [s for s in site["speakers"] if s["roleBucket"] == "host"]
episodes = []
for item in site["episodes"]:
    guests = [{**g, "roleBucket": "guest"} for g in item["guests"]]
    cached = board.cached_transcript_path(item["episodeId"]).exists()
    episodes.append({
        **item,
        "title": f"Episode {item['episodeNumber']}: {item['title']}",
        "participants": hosts + guests,
        "link": item["episodeUrl"],
        "transcriptUrl": item["transcriptSourceUrl"]
        if cached and item["transcriptStatus"] != "missing" else None,
        "needsReview": any(g["reviewStatus"] == "unscored" for g in guests),
    })

if not board.DIARIZATION_CACHE.is_dir():
    sys.exit("No local diarization cache. Keeping the saved resolver dataset.")
result = board.build_label_resolver_dataset({"generatedAt": site["generatedAt"], "episodes": episodes})
board.write_resolver_output(result)
print(f"Prepared {len(result['episodes'])} episodes for speaker review.")
