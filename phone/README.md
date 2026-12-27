# Quiet Hand with a second camera

Use this optional, single-person companion if the Windows PC that runs SmartSpectra has no camera. A second device such as a Mac or phone provides the camera and display. The SDK runs **on your own PC**. The [desktop app](../README.md) is the simplest way to try the full drawing experiment. The [hosted simulator](https://kuma0128.github.io/quiet-hand/) needs neither a key nor a camera.

This version is for a short, supervised rehearsal. It has a Japanese interface, English instructions below, a live chart and cues. It omits the drawing task. There is no shared recording server or developer key.

## Before using a camera

- The person in view must be you, alone and at least 18. Use your own account, PC and phone. Keep breathing normally. Stop if uncomfortable. Never use this for diagnosis or treatment.
- The browser sends camera images of your face and upper chest through an email-restricted Cloudflare test tunnel. Each WebSocket uses a fresh TweetNaCl box for its binary payloads inside TLS. Cloudflare serves the page, handles email authentication and relays the session. It sees request details such as IP addresses and traffic timing. Only proceed if you trust that service and the PC. Close the tunnel when done.
- No microphone is requested. Frames are decoded in memory. The [worker](sdk-worker.mjs) calls SmartSpectra 3.5.0 with custom RGB input and requests chest movement and breathing rate only. It suppresses diagnostic telemetry. **Presage still receives measurements in the US and shares them with Anthropic for AI Insights.** The app supplies no prompt. Review the [SDK privacy policy](https://presagetech.com/legal/privacy-policy/#b) and [retention and access information](../README.md#consent-and-data-handling) before consenting. The SDK may create local caches. Live use consumes your own plan's units.
- The camera is off until you confirm both required boxes, press Start and grant the browser permission. Leaving the page, pressing Stop or reaching four minutes ends capture. A multiple-face alert also stops it. Switching apps before saving discards uncommitted work.
- The optional third checkbox allows a 24-second **chart** after calibration. Only a separate Save writes a local JSON file of relative time, normalized chart heights and cue events to `%LOCALAPPDATA%\QuietHand\Presage\Clips`. It contains no camera video, audio, raw SDK messages or keys. It still reveals a breathing pattern. Delete it when no longer needed. Saving gives no permission to publish. Neither the account file nor a session file belongs in source control.

## Run the private companion

Use a Windows x64 PC, PowerShell 7 (`pwsh`), Node.js 22.19+ and npm. Run `npm ci` in the repository root. Then, from that root, use a PowerShell window for the relay.

```powershell
Set-Location -LiteralPath .\phone
npm ci
npm test
npm run build
```

The tests use artificial timings. They need no account, device permission or network. They cover calibration at a simulated delivery delay, tap reset after a gap, consent, message exchange and chart-only output.

1. Get your own [Presage developer key](https://physiology.presagetech.com/) with breathing access. Never put a key in a command, URL or source file. In a **private PowerShell window**, use the masked prompt below to save the key for this Windows account only. Close that shell afterward. Skip this step if you have already provisioned the key.

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'QuietHand\Presage'
[void][IO.Directory]::CreateDirectory($dir)
$path = Join-Path $dir 'developer.clixml'
if (!(Test-Path -LiteralPath $path)) {
    $credential = Get-Credential -UserName 'Quiet Hand' -Message 'Enter your developer key as the password'
    if ($credential.UserName -ceq 'Quiet Hand') {
        $credential | Export-Clixml -LiteralPath $path -NoClobber
    }
}
```

PowerShell on Windows encrypts the password for this user on this PC. Other programs running as the same user may be able to use it. The private [reader](local-key.ps1) is for the worker's redirected pipe only. Never run it manually. Delete the credential file when finished and revoke the key in your developer account if it is no longer needed.

2. Start a fresh email-restricted tunnel to the dedicated loopback port. Use an address you control. Keep this terminal open. Do not use an unrestricted tunnel.

```powershell
$address = Read-Host 'Your email for the one-time login'
node .\node_modules\cf\bin\cf tunnels quick-start http://127.0.0.1:8155 --allowed-mail $address
```

3. Open the generated HTTPS address in a private browser window. It must go to Cloudflare sign-in **before** any app content is available. Stop if the sign-in page is missing or the tunnel allows another address. In a second PowerShell window in the repository root, run the commands below. Paste just the generated origin at the prompt. The relay accepts one origin, up to six starts and one active session at a time.

```powershell
Set-Location -LiteralPath .\phone
$env:QUIETHAND_ORIGIN = (Read-Host 'Your private HTTPS origin').Trim().TrimEnd('/')
$env:QUIETHAND_UNTIL = [DateTime]::UtcNow.AddHours(1).ToString('o')
npm start
```

4. Open that URL in Safari or Chrome on the device with the camera. On a wide screen, center yourself in the portrait preview. The preview shows the same crop the PC receives. Use the same email and the verification code from Cloudflare. Do not share the link or code. The local HTTP page is layout-only.
5. If you agree to the conditions and data handling above, check the two required **必須** boxes. Choose the optional **任意** box only if you want the option to save a chart. Wait for **PCと接続しました**, press **測定を始める** and allow camera access. The connection check and the live session share one socket. Reconnecting after a lost connection requires a new start and consent. Frame your face and upper chest in steady light.
6. When prompted, tap **息を吐き終えた** at the end of four natural out-breaths. Watch for the light. **光るタイミングを反転** reverses the phase and **4回やり直す** resets the taps. Only press **タイミングが合う** if the light matches the pause. The tone may be inaudible in silent mode.
7. Press **停止する** to stop at any time. If you opted in to a chart, the camera stops automatically after the 24-second window. Choose **ペアリングしたPCに波形を保存** to save or **保存せず破棄** to discard. The decision expires in two minutes. Close both terminals with Ctrl+C after use.

The [browser client](client.mjs) reuses the [same engine](../src/engine.js) and [sample mapper](../src/live-map.js) as the desktop app. An [isolated worker](sdk-worker.mjs) forwards only trace samples and status events to the [host](host.mjs). Recording starts after the user confirms calibration. The host aligns cue markers to the calibrated sample clock. Gaps and unstable values are omitted. It rejects flat or insufficient evidence. Real device latency, dropped frames and poor lighting can still prevent a usable recording.

## Terms and help

Quiet Hand's own terms govern this app. The original code is [MIT licensed](../LICENSE). The SDK remains subject to [Presage's terms](https://presagetech.com/legal/terms-of-service/). To the extent permitted by law, the developer and Presage disclaim warranties and liability for the app and Presage technology. Do not reverse engineer Presage technology or use it for diagnosis or treatment. Direct app questions to the [developer](https://github.com/kuma0128/quiet-hand/issues). Keep keys, personal details, traces and private URLs out of public issues.
