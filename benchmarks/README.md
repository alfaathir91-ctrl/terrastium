# Clip-selection benchmark

Reproducible quality measurement for moment discovery. It exists so claims
about clip quality are backed by numbers on real, authorized videos instead
of unit tests alone.

## Status

**Real-world benchmark: NOT EXECUTED.** No licensed long-form video with a
transcript and human labels is available in this environment, and the
Cloudflare AI pass needs production credentials. The runner is ready; no
result is invented. Synthetic manifests only check the protocol and are
reported separately, never as evidence of real-world quality.

## Windows quick start (PowerShell)

PowerShell 5 has no `&&`; run each line separately.

```powershell
npm install
npm run test:build
npm run benchmark:clips -- benchmarks\manifest.example.json
npm run benchmark:clips -- benchmarks\manifest.json --details
npm run benchmark:clips -- benchmarks\manifest.json --json > benchmark.json
```

The manifest path is optional (the example is used by default). `--details`
prints one line per selected moment with its trace; `--json` prints the same
data as machine-readable JSON.

## What is measured

Per system and per video:

| Metric | Definition |
|---|---|
| Precision | selections overlapping a human moment rated >= `minRating` / valid selections |
| Recall | distinct good human moments hit / good human moments |
| False-positive rate | selections hitting no good moment / valid selections (there is no full negative set, so this is a share, not a classical FPR) |
| Missed moments | good human moments no selection overlaps |
| Duplicates | pairs of overlapping selections + extra selections covering an already covered moment |
| Rubric means | hook / context / engagement / payoff / standalone / overall from the matched human labels, and from the AI assessment when supplied |

Invalid timestamps (negative, end <= start, past the media duration) are
counted as `invalidSelected`, never as hits.

## Human rubric (1-5)

| Score | Hook | Context | Engagement | Payoff | Standalone | Overall |
|---|---|---|---|---|---|---|
| 1 | flat opening | needs the rest of the video | boring | ends before the point | confusing alone | should not be a clip |
| 2 | weak | some missing setup | drags | vague ending | hard to follow | weak |
| 3 | okay | mostly clear | okay | partial answer | mostly clear | usable |
| 4 | strong | clear | holds attention | satisfying | clear alone | good |
| 5 | impossible to scroll past | fully self-contained | keeps attention throughout | delivers a real answer | clear without the source | genuinely excellent |

Label a sample of the video by hand: where the good moments are and the rubric
for each. Do not label only the clips a tool returned; that hides misses.

## Manifest format

```json
{
  "count": 5,
  "range": { "min": 15, "max": 45 },
  "minRating": 3,
  "videos": [
    {
      "id": "podcast-ep-1",
      "category": "podcast",
      "source": "authorized URL or local path (never read by the runner)",
      "synthetic": false,
      "duration": 3600,
      "transcript": [{ "start": 0, "end": 4.2, "text": "..." }],
      "human": [
        {
          "start": 612,
          "end": 649,
          "rating": 4,
          "rubric": { "hook": 5, "context": 4, "engagement": 4, "payoff": 5, "standalone": 4, "overall": 4 },
          "note": "best insight"
        }
      ],
      "systems": {
        "baseline": {
          "selected": [
            {
              "start": 610,
              "end": 650,
              "candidateId": 3,
              "reason": "old ranking",
              "aiAssessment": { "hook": 4, "payoff": 4, "overall": 4 }
            }
          ]
        },
        "current": { "selected": [] },
        "opusclip": { "selected": [] }
      }
    }
  ]
}
```

- `rating` is 1-5 (see the rubric).
- Systems: `baseline` (previous Terrastium output), `current` (defaults to the
  local production pipeline when omitted), `ai` (the production Cloudflare AI
  selection, pasted in) and `opusclip` (manually supplied).
  Paste real outputs from each tool; the runner never calls them.
  A system can also carry `latencyMs`, `tokens: { "input": 0, "output": 0 }`
  and the API's `discovery` diagnostics (`windowsTotal`, `windowsAnalyzed`,
  `windowsFailed`, ...) so latency, token cost and full-video coverage are
  reported next to quality. Every system row also reports `positions`:
  selections per quarter of the video, which exposes beginning-only discovery.
- Every selection can carry `candidateId`, `reason` and `aiAssessment` so a
  result is traceable to the source id, timestamp, candidate, human label and
  AI assessment.
- Mark a video `"synthetic": true` when it is made up. Synthetic rows are
  printed separately and the summary never mixes them with real videos.

## Adding a real video

Only use video you have the right to process. Paste the transcript from the
authorized source (or the app's own transcription), label a sample of moments
by hand, and add the entry to a copy of the manifest. Keep the source file out
of the repository.

## Exact data needed for the real-world evaluation

Five to ten authorized videos across gaming/livestream, podcast, educational,
interview and commentary, each with:

1. a transcript with timestamps (Whisper output is fine);
2. a duration and a stable source identifier;
3. 5-20 human-labelled moments with 1-5 ratings (and the rubric when possible);
4. optional outputs from baseline Terrastium and OpusClip for the same video.

With that, `npm run benchmark:clips -- <manifest>` produces real precision,
recall, false-positive, duplicate, miss and rubric numbers.

## Limits

- The local pipeline is the deterministic selector (`heuristicClips`); the
  Cloudflare AI pass is only measured when real outputs are pasted in.
- A few videos are directional, not a guarantee.
- The rubric is subjective: have the same person label a whole set, and
  re-label a sample later to check consistency.
