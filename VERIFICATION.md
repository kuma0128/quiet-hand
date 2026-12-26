# What does the cue measure?

A good time to finish breathing out, a good time to start a brush stroke and the lowest point on a measured curve may be three different moments. Quiet Hand treats those as separate questions.

## Synthetic timing

[The generator](study/bench.mjs) writes a schedule of rise, possible hold, fall and rest on a physical clock. It then makes an imperfect signal with its own clock, direction, noise, drift and delivery delays. The answer is fixed before the scheduler runs. A cue succeeds if the wall time when the app would issue it falls between the scheduled end of the fall and the next rise. Device and sound output latency are outside this test.

Each set has 14 scenarios × 20 cases with 60 seconds of scoring per case. All cases count, including those with no cues. Development and second-set parameters and seeds differ. The second set has now been inspected and is available for regression checks. These are pooled counts of correlated events on invented signals.

| Second set | Starts in a rest | Entire tone inside | Complete rests reached |
| --- | ---: | ---: | ---: |
| Fixed tempo from four taps | 1,930 / 3,514 (54.9%) | — | 1,875 / 3,472 (54.0%) |
| Original threshold rule | 1,132 / 2,472 (45.8%) | 328 / 2,472 (13.3%) | 942 / 3,472 (27.1%) |
| Settled-point rule | 2,166 / 2,329 (93.0%) | 2,060 / 2,329 (88.4%) | 1,960 / 3,472 (56.5%) |

**The cost of waiting is silence.** The revised scheduler missed 1,512 of the 3,472 complete rest intervals. It gave no cue in 52 of 280 cases. A metronome filtered to moments when the engine was ready still landed 1,216 of 2,124 starts (57.3%). A case with short cycles contributes more opportunities than a case with long cycles. The two denominators measure different things. The first counts cue starts. The last counts complete rests with at least one successful start.

On the development set the original rule landed 1,175 of 2,863 starts. The revision landed 2,582 of 2,721 and reached 2,360 of 3,733 complete rests.

### What changed

The first scheduler started near the 15% height crossing. The signal may still be on a slope there. A tap, however, was matched to a later point. Now both use the same landmark. The tracker advances from the crossing by 70% of the time it took to go from half height to that crossing, capped at the end of the low region.

The scheduler uses the median lag from the last six usable full points to that landmark, reserves margin for both slopes and aims inside the pause. It requires fresh evidence of another full point for the next prediction. A cue lasts 0.12 to 0.55 seconds. The comparison replaces this group of scheduling decisions together. It cannot assign the gain to a single constant.

### Where it fails

- Only 230 of 280 second-set cases calibrated. The engine rejected 17 ambiguous, 22 unmatched and 11 scattered sets of taps. Two accepted cases picked the wrong direction. The harness gives one attempt without the app’s interactive direction review. In ten cases it tries a tap before the interface would accept it.
- On short rests, 73.4% of starts landed and only 47.2% of entire tones fit. On erratic timing, 80.7% of starts landed. None of the 20 flat-start cases produced cues. A fault may begin before the trace reflects it.
- The live display checks the cue against the same measured trace, using the calibrated low region. It cannot observe the generated ground truth used in this experiment. It leaves incomplete checks pending.

### Reproduce

Run from the project directory. The benchmark uses only Node.js and local code. Compare parsed JSON to the saved files, excluding run-time cost if present.

| Command | Result |
| --- | --- |
| `node study/bench.mjs --threshold` | [Development, original](study/threshold.json) |
| `node study/bench.mjs` | [Development, revised](study/settled.json) |
| `node study/bench.mjs --holdout --threshold` | [Second set, original](study/holdout-threshold.json) |
| `node study/bench.mjs --holdout` | [Second set, revised](study/holdout.json) |

## Integration checks

Windows x64, Node 26.15.1, SmartSpectra Node SDK 3.5.0 and Electron 43.8.1. Both bundles built. All 64 tests passed under `node --disallow-code-generation-from-strings --test "test/*.test.js"`. All four benchmark summaries reproduced. The desktop window opened at **Camera off**.

- [Live integration tests](test/live.test.js) exercise session events, errors and shutdown with test doubles and a camera-failure path. [Protobuf tests](test/protobuf.test.js) use the installed package and generated input. These checks cannot verify a working key, sensor quality, native camera permissions or live network traffic.
- Browser checks during development covered simulated tapping, direction reversal, visual cues, refusal under framing loss or unstable samples, recovery after disconnection, a narrow layout and the stroke interface. A local practice clip produced a silent 1280 × 720 WebM. The rehearsal was explicitly simulated.
- [Timing tests](test/engine.test.js) include both polarities, delays, gaps, stale data, changes in calibration, the silent preview and later verification for both drawing conditions. [Stroke tests](test/proof.test.js) check scoring and comparisons. The statistic measures perpendicular residuals from a fitted line after resampling 64 points at equal arc distances. It describes a stroke on this screen in pixels. It is sensitive to the pointer, display and pace.

**There is no human result in these experiments.** Neither the simulator nor the binary fixtures establish how accurately a camera follows a person, whether a cue fits their breathing or whether it improves handwork.

## Live check for a consenting adult

Follow [the data notice and setup](README.md#run-it) first. If you choose to proceed, check that the lamp coincides with natural pauses, the stop control releases the camera and a fresh start requires consent again. Stop if the timing is wrong. Never bring a bystander into view to test a fault. Use the simulator to exercise failures.

Sources for the integration include [SDK data types](https://github.com/Presage-Security/SmartSpectra/blob/main/docs/data-types.md), [limitations](https://github.com/Presage-Security/SmartSpectra/blob/main/docs/model-cards-and-limitations.md), [telemetry](https://github.com/Presage-Security/SmartSpectra/blob/main/docs/telemetry-and-privacy.md), [privacy](https://presagetech.com/legal/privacy-policy) and [terms](https://presagetech.com/legal/terms-of-service/).
