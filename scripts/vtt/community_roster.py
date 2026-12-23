"""Additional participants heard in the audio but absent from guestAppearances."""

import json
from pathlib import Path

# Transcript-only identities. These do not create unreviewed leaderboard records.
EXTRA = {
    13: ["Dan Benjamin"],
    15: ["Jon Buda", "Justin Jackson"],
    17: ["James Cridland"],
    19: ["Martin Mouritzen"],
    21: ["Todd Cochrane", "Mike Dell"],
    24: ["David Norman"],
    31: ["Sam Sethi"],
    37: ["Alecks Gates", "Martin Mouritzen"],
    52: ["Nikolai"],
    56: ["Graham Krizek"],
    59: ["Oscar Merry"],
    90: ["Recorded audio"],
    91: [],
    161: ["Recorded audio"],
    186: ["Kyrin Down"],
    207: ["Sam Sethi"],
    221: ["Oscar Merry", "Dovydas Joksas"],
}
INTRO = {
    int(key.split("-")[1]): info["startSeconds"]
    for key, info in json.loads(
        Path("src/data/analysis/podcasting20_guest_focus_timestamps.json").read_text()
    )["episodes"].items()
}
INTRO.update(
    {
        13: 973,
        15: 997,
        17: 690,
        19: 1076,
        21: 1061,
        24: 1073,
        31: 1123,
        32: 95,
        37: 933,
        52: 1355,
        56: 1280,
        59: 1339,
        89: 3182,
        92: 2368,
        96: 1473,
        160: 102,
        186: 125,
        207: 294,
        221: 1807,
    }
)

# Centers of checked samples in the original audio, in seconds.
SAMPLES = {
    15: {"Jon Buda": [1273, 1278], "Justin Jackson": [1304, 1309]},
    32: {"Ryan Gentry": [652, 2013, 2749], "Dave Jones": [33, 53]},
    160: {"Kyrin Down": [2120,2124]},
    89: {"Josh Chen": [3208, 3503]},
    92: {"Steven Bell": [4662, 2762]},
    52: {"Dave Jones": [442, 3046, 3743]},
}

# Start-inclusive, end-exclusive ranges keyed to the existing VTT word starts.
# Voices in clips are distinct from guest appearances. The hosts pause playback
# twice, and the first "Okay" is a host response with a premature word timestamp.
RECORDINGS = {
    186: [(3261.15, 3362.1, "Recorded audio")],
    280: [
        (2500.595, 2522.215, "Nathan Gathright (recording)"),
        (2543.166, 2545.455, "Nathan Gathright (recording)"),
        (2546.695, 2671.063, "Nathan Gathright (recording)"),
    ],
}
