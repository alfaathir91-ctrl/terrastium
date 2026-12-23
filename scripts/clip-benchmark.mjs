#!/usr/bin/env node
/**
 * Clip-selection benchmark runner.
 *
 * Input: a manifest of authorized source videos (transcript + human labels)
 * and, optionally, precomputed selections per system (baseline, current,
 * OpusClip). The "current" system falls back to the local production pipeline
 * when no manual selection is supplied.
 *
 * Output: precision / recall / false-positive rate / duplicate pairs /
 * missed moments / human and AI rubric means per system, paired deltas, and a
 * per-selection trace (source id, timestamps, candidate id, human and AI
 * assessment, selection reason).
 *
 * Nothing is invented: a video without a transcript is reported as missing
 * and, when no real video has run, the benchmark says NOT EXECUTED. Synthetic
 * videos are reported separately and never counted as real-world evidence.
 *
 * Usage:
 *   npm run test:build
 *   npm run benchmark:clips -- [manifest.json] [--details] [--json]
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import {
  coveragePercent,
  delta,
  evaluateSelections,
  meanMetric,
  pct,
  positionDistribution,
  validateManifest,
} from "./benchmarkMetrics.mjs";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const withDetails = args.includes("--details");
const manifestArg = args.find((arg) => !arg.startsWith("--"));
const manifestPath = manifestArg
  ? resolve(manifestArg)
  : fileURLToPath(new URL("../benchmarks/manifest.example.json", import.meta.url));

const manifest = JSON.parse(
  readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, "")
);
const count = Number(manifest?.count) || 5;
const range = manifest?.range || { min: 15, max: 45 };
const minRating = Number(manifest?.minRating) || 3;
const systems = ["baseline", "current", "ai", "opusclip"];

const validation = validateManifest(manifest);
if (validation.errors.length) {
  console.error("Manifest is incomplete or invalid:");
  for (const error of validation.errors) console.error(`  - ${error}`);
  process.exit(2);
}

let localSelector = null;
async function getLocalSelector() {
  if (localSelector) return localSelector;
  try {
    const worker = await import(
      pathToFileURL(
        fileURLToPath(new URL("../.test-build/worker.mjs", import.meta.url))
      ).href
    );
    localSelector = (video, duration) =>
      worker.heuristicClips(video.transcript, duration, count, range).map(
        (clip, index) => ({
          candidateId: index + 1,
          start: clip.start,
          end: clip.end,
          reason: `local heuristic: score ${clip.virality}, signals ${(clip.signals || []).join("/") || "none"}`,
          aiAssessment: clip.subScores
            ? {
                hook: clip.subScores.hook,
                context: clip.subScores.flow,
                engagement: clip.subScores.value,
                payoff: clip.subScores.flow,
                standalone: clip.subScores.flow,
                overall: clip.virality,
              }
            : undefined,
        })
      );
  } catch {
    console.error(
      "Missing .test-build/worker.mjs (needed for local selections). Run `npm run test:build` first."
    );
    process.exit(2);
  }
  return localSelector;
}

const rows = [];
for (const entry of validation.videos) {
  const video = entry.video;
  if (entry.status !== "ready") {
    rows.push({
      id: entry.id,
      category: entry.category,
      synthetic: entry.synthetic,
      status: "missing-source",
      reason: "no transcript: not executed",
    });
    continue;
  }
  const duration =
    Number(video.duration) || video.transcript[video.transcript.length - 1].end;
  const manual = video.systems || {};
  const results = {};
  for (const name of systems) {
    const given = manual?.[name]?.selected;
    let selection = null;
    if (Array.isArray(given)) {
      selection = { source: "manual", selected: given };
    } else if (name === "current") {
      const select = await getLocalSelector();
      selection = { source: "local", selected: select(video, duration) };
    }
    if (!selection) continue;
    const meta = manual?.[name] || {};
    results[name] = {
      source: selection.source,
      latencyMs: Number.isFinite(Number(meta.latencyMs))
        ? Number(meta.latencyMs)
        : null,
      tokens:
        meta.tokens && typeof meta.tokens === "object" ? meta.tokens : null,
      // Where in the video the selections landed: 4 equal quarters.
      position: positionDistribution(selection.selected, duration),
      ...(meta.discovery
        ? {
            discovery: meta.discovery,
            coverage: coveragePercent(meta.discovery),
          }
        : {}),
      ...evaluateSelections({
        selected: selection.selected,
        human: video.human || [],
        duration,
        minRating,
      }),
    };
  }
  rows.push({
    id: entry.id,
    category: entry.category,
    synthetic: entry.synthetic,
    status: "measured",
    duration,
    source: video.source ?? null,
    results,
  });
}

const measured = rows.filter((row) => row.status === "measured");
const real = measured.filter((row) => !row.synthetic);
const synthetic = measured.filter((row) => row.synthetic);

const summarise = (group) => {
  const summary = {};
  for (const name of systems) {
    const results = group
      .map((row) => row.results[name])
      .filter(Boolean);
    if (!results.length) continue;
    summary[name] = {
      videos: results.length,
      precision: meanMetric(results, "precision"),
      recall: meanMetric(results, "recall"),
      falsePositiveRate: meanMetric(results, "falsePositiveRate"),
      duplicates: results.reduce((sum, r) => sum + r.duplicates, 0),
      hitRate: results.reduce((sum, r) => sum + r.truePositives, 0),
      humanOverall: meanMetric(
        results.map((r) => ({ v: r.humanRubric.overall })),
        "v"
      ),
    };
  }
  return summary;
};
const summary = { real: summarise(real), synthetic: summarise(synthetic) };

const pairwise = [];
for (const [group, groupRows] of [
  ["real", real],
  ["synthetic", synthetic],
]) {
  for (let i = 0; i < systems.length; i++) {
    for (let j = i + 1; j < systems.length; j++) {
      const a = groupRows.map((row) => row.results[systems[i]]).filter(Boolean);
      const b = groupRows.map((row) => row.results[systems[j]]).filter(Boolean);
      if (!a.length || !b.length) continue;
      const meanA = {
        precision: meanMetric(a, "precision"),
        recall: meanMetric(a, "recall"),
      };
      const meanB = {
        precision: meanMetric(b, "precision"),
        recall: meanMetric(b, "recall"),
      };
      pairwise.push({
        group,
        a: systems[i],
        b: systems[j],
        precisionDelta: delta(meanA, meanB, "precision"),
        recallDelta: delta(meanA, meanB, "recall"),
      });
    }
  }
}

const payload = {
  manifest: manifestPath,
  config: { count, range, minRating },
  realVideosMeasured: real.length,
  syntheticVideosMeasured: synthetic.length,
  realWorldBenchmark:
    real.length > 0 ? "measured" : "NOT EXECUTED (no authorized real video)",
  rows,
  summary,
  pairwise,
};

if (asJson) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log(`# Clip-selection benchmark`);
  console.log(`# manifest: ${manifestPath}`);
  console.log(
    `# count=${count}, range=${range.min}-${range.max}s, minRating=${minRating} (human scale 1-5)`
  );
  for (const row of rows) {
    const kind = row.synthetic ? "SYNTHETIC" : "REAL";
    if (row.status !== "measured") {
      console.log(`${row.id} [${row.category}] (${kind}) -> MISSING SOURCE: ${row.reason}`);
      continue;
    }
    console.log(`\n${row.id} [${row.category}] (${kind}, ${Math.round(row.duration)}s)`);
    for (const name of systems) {
      const result = row.results[name];
      if (!result) continue;
      console.log(
        `  ${name} (${result.source}): precision ${pct(result.precision)}, recall ${pct(result.recall)}, false-positive ${pct(result.falsePositiveRate)}, duplicates ${result.duplicates}, missed ${result.missed.length}` +
          `, rubric hook/context/engagement/payoff/standalone/overall ${[
            "hook",
            "context",
            "engagement",
            "payoff",
            "standalone",
            "overall",
          ]
            .map((key) =>
              result.humanRubric[key] === null ? "n/a" : result.humanRubric[key]
            )
            .join("/")}` +
          (result.latencyMs !== null ? `, latency ${result.latencyMs}ms` : "") +
          (result.tokens
            ? `, tokens in/out ${result.tokens.input ?? "?"}/${result.tokens.output ?? "?"}`
            : "") +
          (result.coverage !== undefined && result.coverage !== null
            ? `, coverage ${pct(result.coverage)}`
            : "") +
          `, positions ${result.position.join("/")}`
      );
      if (withDetails) {
        for (const item of result.details) {
          const human = item.human
            ? `human ${item.human.start}-${item.human.end}s rating ${item.human.rating}`
            : "no human label";
          const ai = item.ai ? `AI ${JSON.stringify(item.ai)}` : "no AI rubric";
          const verdict = item.human && item.human.rating >= minRating ? "KEEP" : "REJECT";
          console.log(
            `    #${item.candidateId ?? "-"} ${item.start}-${item.end}s -> ${verdict} (${human}; ${ai})` +
              (item.reason ? ` reason: ${item.reason}` : "")
          );
        }
        for (const miss of result.missed) {
          console.log(`    MISSED ${miss.start}-${miss.end}s rating ${miss.rating}`);
        }
      }
    }
  }
  if (pairwise.length) {
    console.log("\nPaired deltas (A - B):");
    for (const pair of pairwise) {
      console.log(
        `  [${pair.group}] ${pair.a} - ${pair.b}: precision ${pair.precisionDelta === null ? "n/a" : pair.precisionDelta.toFixed(2)}, recall ${pair.recallDelta === null ? "n/a" : pair.recallDelta.toFixed(2)}`
      );
    }
  }
  if (!real.length) {
    console.log(
      "\nREAL-WORLD BENCHMARK: NOT EXECUTED - no authorized real video with a transcript and human labels." +
        (synthetic.length
          ? " Synthetic runs below/above are protocol checks, not evidence of real-world quality."
          : "")
    );
  }
  if (synthetic.length) {
    console.log(
      `\nSYNTHETIC protocol check: ${synthetic.length} video(s) - do not report as real-world quality.`
    );
  }
}
