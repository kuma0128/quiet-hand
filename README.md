# Quiet Hand

[Try the simulator](https://kuma0128.github.io/quiet-hand/) · [Timing experiments and limits](VERIFICATION.md) · [Report an issue](https://github.com/kuma0128/quiet-hand/issues)

Imagine bringing a brush to the waterline of a model boat. You want to hear the cue without looking up. Quiet Hand follows the movement of your upper chest, estimates when the next out-breath will finish, then plays a short tone and lights a circle. It stays quiet when the timing is uncertain.

**Does that moment actually suit you?** Try ten short strokes. The app shuffles five cues near a predicted pause and five during movement. It hides the assignment, checks each cue against the next breath and shows the traces side by side. A result can favor either group or be too close to call.

The hosted version runs a simulation. Live measurements use the [Presage SmartSpectra Node SDK](https://github.com/Presage-Security/SmartSpectra/tree/main/nodejs) on a computer. Start with the simulation if you want to avoid sharing measurements. For a Windows PC without a webcam, the [optional browser companion](phone/README.md) streams images from a second device, such as a Mac or phone, to that PC for the cue demonstration.

## Run it

Use Node.js 22.12 or later and npm. The locked dependencies include SmartSpectra Node SDK 3.5.0, Electron 43.8.1 and esbuild. Installation fetches native SDK packages. Electron can download its runtime on first launch.

```sh
git clone https://github.com/kuma0128/quiet-hand.git
cd quiet-hand
npm ci
npm test
npm run demo
```

In the demo, choose **Try the demo** and tap **Empty** each time the illustrated chest stops shrinking, or choose **Skip**. Try **Start talking**, **Normal**, then **Unplug the camera**. The inputs, readings and faults are simulated. Desktop demo mode blocks camera permission and skips the SDK. No sign-in or key is needed.

For live use, close the demo and run `npm start`. You need a [Presage developer key](https://physiology.presagetech.com) with breathing access, internet, a camera and a [supported platform](https://github.com/Presage-Security/SmartSpectra/blob/main/nodejs/README.md). Check your Presage plan and usage before starting. Never put a key in a URL, source file, terminal command or issue.

1. Read the data notice below. If you agree, choose **Use my camera**, enter your key in the app, set a time limit and complete both required confirmations. Only the person in view can agree. Camera access is for one consenting adult aged 18 or older.
2. Select **Turn on camera**. Sit still with your face and upper chest in view. Allow about 30 seconds for the first readings. Keep breathing normally throughout. Never stretch or hold a breath to match a cue.
3. Tap **Empty** or press Space once at the end of each of four out-breaths. Check the silent light. If it stays dark or points to the wrong end of a breath, try the other direction or tap again. Confirm only if it matches.
4. A tone and light now mark an estimated pause. Press M to mute. Open **The tone feels off** to adjust timing in 0.1-second steps, flip direction or recalibrate.
5. For **Test it on me**, hold a pointer, pen or finger on the left dot. When invited, draw across to the right dot. A missed or unconfirmed cue is retried. The drawing exercise needs a pointer. The rest of the app has keyboard controls.

**Stop with Esc or the top button.** A time limit, minimize, OS suspend or lock event, or a multiple-face warning from the SDK also ends a live session. Any retry requires a fresh key and consent. Hiding the camera preview leaves processing on.

## Where the signal goes

- [The Electron shell](main.cjs) connects the native bridge when a live-capable window opens. [The permission policy](policy.cjs) limits media requests to video from the local app page. Renderer network requests are blocked. The SDK communicates separately.
- [The entry point](src/live-entry.js) loads the renderer after consent. [The session](src/live-source.js) requests only `CHEST_BREATHING` and `BREATHING_RATE`, with accumulated output off. It uses `decodeMetrics` on the binary events. [The mapper](src/live-map.js) reads `breathing.upperTrace` in microseconds, converts times to seconds and checks stability. Rate and confidence are displayed separately. The rate alone never times a tone.
- [The tracker](src/breath.js) smooths the trace, locates turns and measures the low-motion region around each calibrated end of an out-breath. [The scheduler](src/engine.js) matches taps to both directions, estimates the delay, predicts from recent cycles and later checks cues against completed cycles. The app’s count measures agreement with its own trace. See [independent synthetic timing results](VERIFICATION.md) for a different check.
- [The stroke comparison](src/proof.js) measures deviations from a fitted line and enumerates all 252 balanced splits. Pace, practice, selection of repeat trials and awareness of your own breathing can influence the result. Ten strokes cannot establish a benefit.

## Consent and data handling

These instructions describe the desktop camera. The optional [browser companion](phone/README.md#before-using-a-camera) has an extra data path and separate consent. It sends encrypted frames through an email-restricted Cloudflare test tunnel to the paired Windows PC. The PC runs the same SDK. The browser never receives a developer key.

**Live use sends derived measurements to Presage and onward to Anthropic for AI Insights.** The [Presage SDK privacy policy](https://presagetech.com/legal/privacy-policy/#b) explains that Presage also receives session identifiers and request metadata. Quiet Hand supplies no prompt, requests no AI advice and displays none. Turning off diagnostic telemetry does not switch off this processing.

- With a desktop camera, the images stay on that computer. The SDK does not send video to Presage. Quiet Hand never records camera footage or asks for microphone access. The SDK also uses the network for authentication, device and usage records, and model delivery. Optional [diagnostic telemetry](https://github.com/Presage-Security/SmartSpectra/blob/main/docs/telemetry-and-privacy.md) defaults to off in this app.
- Quiet Hand keeps the key, trace and strokes in memory for the session. Stopping releases the tracks and clears the session. **Done** clears the remaining summary and any optional in-app clip. The SDK can create its cache before consent when the desktop bridge loads. Electron keeps its usual local profile. The hosted page is served by GitHub Pages, which receives ordinary web requests.
- Presage processes data in the US. Its policy describes keeping Insights requests and responses while the developer account is active and deleting them within 60 days of closure. Usage, telemetry and ordinary logs can last 365 days, security and audit records up to seven years, and backups up to 90 days. Legal exceptions apply. De-identified aggregates may be kept indefinitely. Stopping cannot recall data already sent.
- For access or deletion, contact support@presagetech.com. The developer may need to help identify the session. Keep keys and personal information out of public issues.

### Optional local chart clip

Only `npm run showcase` adds a desktop recording option. Rehearse with **Rehearse a chart clip** to see a clearly labelled simulation. For live capture, the additional unchecked **Optional local clip** box is independent of telemetry. After timing confirmation, the [presenter](presentation/chart.js) records a separate chart canvas for 24 seconds, then ends the session. Esc during recording discards the take.

The WebM contains the trace, cue indicator, elapsed time and cue counts. It excludes camera video, microphone, desktop, typed text and key. **It still reveals a breathing pattern.** Review privately. Only **Save WebM to this computer** writes a file. The app never uploads it. Delete saved copies yourself. Recording controls are absent from normal desktop launches and the public simulator.

### Optional browser capture

On Windows, the [private bridge](phone/README.md) can save a 24-second chart after a separate opt-in and save decision. It writes normalized heights and cue times to a local JSON file, which can reveal a breathing pattern. No video or microphone recording is made. This version demonstrates the live cue only. Try the desktop app or simulator for the ten-stroke experiment.

## Limits and license

For craft and general wellness only. Estimates can be wrong. Never use this for medical decisions, diagnosis, treatment, monitoring or safety-critical work. Read [Presage’s terms](https://presagetech.com/legal/terms-of-service/).

The original code is [MIT licensed](LICENSE). The proprietary SDK is installed separately and remains subject to Presage’s terms. Keep generated bundles including `dist/live.js` out of the repository. Development included AI-assisted programming and review with Codex and Claude Code.
