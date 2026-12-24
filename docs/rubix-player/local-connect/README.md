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

**Not implemented:** native Xbox/DualSense Home-button interception, background gamepad-input suppression, safe game pause integration, per-game audio mixer, GPU/FPS telemetry and native DualSense battery. XInput battery reports wired/coarse levels when Windows exposes them. Games can still receive background controller input: pause in-game first and use the keyboard in this overlay. There is no universal safe suspension path for arbitrary library games, so suspension is intentionally absent.

## Verification status

Launcher automated tests and JavaScript syntax checks are run in this project. Native Windows behavior, physical controllers, the Tauri IPC adapter, real Player playback/catalog delivery and audible audio output require testing on the two rebuilt desktop apps. KHInsider lookup code is preserved; its real-source availability remains unverified here.

The sandbox sign-in used for browser checks does not carry `session_id`, so the existing Player security policy correctly rejects it. Launcher now detects this before registration and explains that a full account sign-in is needed. No Player policies were weakened. Real Player connection remains unverified.

## Actual verification (2026-12-24)

- Launcher production Vite build passed; existing chunk-size, mixed-import and Browserslist warnings remain.
- 65 Launcher tests passed before the final documentation/screenshot changes; final test count is checked again before delivery. Coverage includes private topic registration, exact target ACK handling, denied registration, command validation, stale state, Player priority, ambience crossfades, native session persistence, action restrictions and Steam resume fallback.
- Signed-in browser checks passed for ambience settings, persistence, preserving automatic soundtrack controls, clean refusal of the sandbox's session-less Player sign-in, keyboard Control Centre navigation and no runtime/console errors.
- Independent review found a Steam resume/Back regression. Launcher now falls back to launcher URI refocus and closes the Control Centre even when foreground activation fails.
- No real Player device or game was used. No Windows/Tauri build, physical controller, live catalog transfer, audio listening or real KHInsider lookup was verified.
