# Launcher 1.9.1 / Player integration

The Launcher reuses Player's existing private `connect:user:<uid>` room and exact protocol-v1 command/state/ACK messages. It registers a controller-only `player_devices` row using the signed-in session. It does not create a second Player, stream music itself, or change backend policies.

## Player-side package (prepared, not deployed)

Source inspected: `TSK999/Rubix-player-IOS`, `codex/v0.5.0-connected`. The running Player and repository remote have **not** been changed. This package contains:

- `player-integration.patch`: changes to existing Tauri setup, Connect runtime, capabilities and command validation.
- `local_connect.rs`: add as `src-tauri/src/local_connect.rs`.
- `localConnect.ts`: add as `src/services/rubix/localConnect.ts`.
- `launcherLibrary.ts`: add as `src/services/rubix/launcherLibrary.ts`.

Apply the patch and copy these three files in the Player repository, then run its own TypeScript, Rust and desktop checks and build a new Player. No new dependencies are required. The inspected Player requires Rust **1.99**; this package has not been compiled against that toolchain here.

The patch adds authenticated local TCP IPC on an ephemeral loopback port. Its descriptor lives under `%LOCALAPPDATA%/Rubix/Connect/player.json` on Windows, or `~/.local/share/Rubix/Connect/player.json` elsewhere. The descriptor holds a fresh 64-hex-character secret and account ID. Never commit, upload or log it. Unix permissions are owner-only; Windows relies on the user's LocalAppData ACL and needs Windows verification. Same-OS-user applications remain within this trust boundary.

The Launcher main process reads the fixed descriptor, verifies the account and port, authenticates, and passes only playback events to its renderer. It automatically retries discovery every 15 seconds. Commands use local IPC when the selected Player is the local peer; otherwise the existing private realtime channel is used. Player validates each command and source device through the existing runtime and returns an application ACK, not a delivery-only success.

Local IPC deliberately does **not** bypass Player account/device checks. Both apps still need their authenticated realtime connection for discovery, source membership and device authorization. Offline-only pairing is not implemented.

The optional `library` capability adds bounded album, artist and playlist pages, track lists and small embedded artwork through Player's existing Navidrome API. No private server URLs or credentials are sent to Launcher. Browsing controls appear only when Player advertises this capability. Existing Player builds retain playback controls but do not support this catalog extension.

## Native game controls

Sessions are stored under Electron userData in `console-sessions.json`; running state is rechecked, never trusted from disk. Windows matches full executable paths against the current library. Steam Running flags provide detection when executable paths are missing. Resume activates an existing window using documented Windows APIs; Close sends a normal close-window request and may produce in-game save prompts. Neither suspends a process, captures memory snapshots, injects code, nor terminates anti-cheat services.

The keyboard shortcut can reduce the existing Launcher window to a bottom-screen Control Centre. This is a window-based overlay, not an injected/exclusive-fullscreen overlay. It restores the original bounds, fullscreen state and topmost state when dismissed. CSS glass effects do not guarantee transparency through to the game. Windows may refuse foreground activation; Alt+Tab remains the fallback.

## Native Windows service (added 2026-12-25)

`electron/native/index.cjs` is the platform seam; `windows-service.cjs` runs `RubixNative.cs` as a helper program and talks JSON lines to it. A prebuilt helper ships in `electron/native/bin/` (compiled from the same source, matched by hash); without it the Launcher compiles the source once with the C# compiler included in Windows PowerShell. The helper is copied to userData because it cannot run from inside the packaged archive.

- Home button: `XInputGetStateEx` (ordinal 100 of `xinput1_4.dll`, not documented by Microsoft) for Xbox pads; raw HID input reports for DualSense and DualSense Edge (USB report 0x01, Bluetooth 0x31 or the short 0x01). Game Bar may also react to Guide.
- Pause: `SuspendThread` on every thread, two passes, full rollback on any failure. Refused for anti-cheat processes, anti-cheat files near the executable, system programs and access-denied processes. Resumed on return, close, Launcher exit and helper stdin close.
- Input isolation: only true while the game is paused; no user-mode Windows API hides a controller from another program.
- Volume: `ISimpleAudioVolume` of the game's sessions on the default output device.
- GPU: `GPU Engine` (3D engines) and `GPU Process Memory` performance counters. No frame rate.

**Not implemented:** frame rate, input isolation for games that cannot be paused, injected or exclusive-fullscreen overlays.

## Verification status

Launcher automated tests and JavaScript syntax checks are run in this project. Native Windows behavior, physical controllers, the Tauri IPC adapter, real Player playback/catalog delivery and audible audio output require testing on the two rebuilt desktop apps. KHInsider lookup code is preserved; its real-source availability remains unverified here.

The sandbox sign-in used for browser checks does not carry `session_id`, so the existing Player security policy correctly rejects it. Launcher now detects this before registration and explains that a full account sign-in is needed. No Player policies were weakened. Real Player connection remains unverified.

## Actual verification (2026-12-24)

- Launcher production Vite build passed; existing chunk-size, mixed-import and Browserslist warnings remain.
- 65 Launcher tests passed before the final documentation/screenshot changes; final test count is checked again before delivery. Coverage includes private topic registration, exact target ACK handling, denied registration, command validation, stale state, Player priority, ambience crossfades, native session persistence, action restrictions and Steam resume fallback.
- Signed-in browser checks passed for ambience settings, persistence, preserving automatic soundtrack controls, clean refusal of the sandbox's session-less Player sign-in, keyboard Control Centre navigation and no runtime/console errors.
- Independent review found a Steam resume/Back regression. Launcher now falls back to launcher URI refocus and closes the Control Centre even when foreground activation fails.
- No real Player device or game was used. No Windows/Tauri build, physical controller, live catalog transfer, audio listening or real KHInsider lookup was verified.

## Actual verification (2026-12-25)

- Player 0.5.1 with this package: `npm run check` passed (170 tests), `cargo test -p rubix-core` passed (72). The prepared patch had one TypeScript error (`receive` now returns the ACK), fixed here.
- Player cross-compiled for Windows (x86_64-pc-windows-gnu, Rust 1.99.1) on Linux. The library crate type was reduced to `rlib` for that build only, because the GNU linker cannot export that many symbols from the unused `cdylib`. Tauri's own bundler crashed on Linux, so the installer was made with a plain NSIS script; it does not install WebView2 (present on Windows 11 and most Windows 10).
- Launcher: 75 tests pass (65 earlier + 10 new). Helper compiled with Mono's C# 5 compiler and its request protocol exercised under Mono through the real `windows-service.cjs`. Installer made with @electron/packager and NSIS, without the electron-builder update feed.
- Neither installer nor any Windows API call has been run on Windows. No controller, game, anti-cheat product or audio device was involved.

## Correction release gate (2026-12-25, supersedes earlier completion claims)

- Player commands no longer depend on the arrival of presence sync. Both source and destination must still be registered and unrevoked under the current authenticated account.
- The application ACK is returned after execution, before state publication; a slow broadcast no longer blocks local command acknowledgements. Failed execution returns a negative ACK. Mutations are not replayed with a new command ID.
- The authenticated TCP reader no longer expires silently after 120 seconds of inactivity. Reader exit shuts down all socket clones so Launcher can detect disconnection.
- Launcher sends its actual account token to the private realtime channel, validates exact command/source/target ACKs, and rejects pending commands on disconnection.
- Catalogue cover requests cannot replace the now-playing cover. Catalogue images and current-track artwork are separate.
- **Process suspension is disabled in the Launcher.** Absence of known anti-cheat names is not evidence a game is safe to freeze. Input isolation is not verified. Use the game's own pause menu.
- Existing whole-profile storage is preserved. Library/settings writes keep previous JSON values; malformed library data is never replaced with an empty default.
- This release is NOT approved for production: neither installer has been run on Windows, the user's lost data has not been inspected/recovered, and a real populated 1.9.0-to-1.9.1 installer upgrade has not been exercised.
- Current checks: 174 Player app tests; Launcher final count is in the correction report. Local sockets exercised against an authenticated protocol fixture on Linux, not two actual Windows applications. The 72 core tests quoted above are from the earlier turn, not rerun for this correction.

### Final correction artifacts
Launcher 1.9.1 and Player 0.5.1 correction EXE installers built successfully with NSIS on Linux. Player's final Windows binary includes the idle-reader fix. Launcher: 87 passing tests; Player: 174 app tests. Report and source archive accompany the candidates. Neither Windows installer has been run; release gate remains open.

## Production build (required)

Build with `npm run build` then `npx tauri build`, which enables the `custom-protocol` feature. If the Tauri CLI cannot be used,
run `cargo build --release --bin rubix-player --features tauri/custom-protocol` after `npm run build`. A plain `cargo build`
produces a development binary that loads `http://127.0.0.1:1420` and fails with ERR_CONNECTION_REFUSED when installed.
