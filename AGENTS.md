# Agent rules

- Rubix Player backend objects use the `player_` prefix and require `player_session_allowed()` in RLS; why: a revoked Player device session must lose all Player access.
- Rubix Connect realtime topics are exactly `connect:user:<auth uid>`, guarded by restrictive policies; why: no other policy may grant cross-account Connect access.
- `docs/rubix-player/` keeps the reviewed Player SQL as applied; why: audit trail for the externally prepared package.
- Console Mode lives in `src/console/` (route `/console`) as a presentation layer over the same library (`rubix-launcher-games` in localStorage), auth and `src/lib/launch-game.ts` that Desktop Mode uses; why: one library and one launch path, never a second game database.
- Console native features go through named IPC methods in `electron/console*.cjs` and `electron/player-connect.cjs` (`window.rubix.console`), validating inputs and restricting new handlers to the main window; why: the renderer must never get generic command execution.
- Native game services sit behind `electron/native/index.cjs` (`{ available, request, on, stop }`); platform code such as `windows-service.cjs` + `RubixNative.cs` stays there and `src/console/native.ts` is the only renderer contract; why: the same interface must run on a future non-Windows shell.
- Desktop persistence uses a fixed product identity and whole-profile, backup-first recovery in `electron/persistence.cjs`; why: Chromium storage must survive install-path and package-name changes without merging LevelDB files.
- Rubix Player Windows builds made without the Tauri CLI must pass `--features tauri/custom-protocol` and embed a fresh `dist`; why: otherwise the installed app loads the dev-server URL and shows connection refused.
- Database functions never raise SQLSTATE 40001/40P01 for business conflicts; use a `PTxxx` code instead; why: the Data API retries those codes indefinitely and one client can exhaust the pool for every app.

- Console artwork caching uses the restricted official-Steam IPC and a bounded derivative cache, never overwrites library/customization files, and stays deferred; why: offline artwork must not change the desktop storage identity or block first render.
- Third-party artwork providers are reached only through a signed-in backend function that returns allowlisted image addresses, remembered in a bounded store apart from the library; why: provider keys stay server-side and lookups can never alter games or manual artwork.

- All library mutations use the guarded library writer with explicit deletion intent and immutable initial recovery snapshot plus bounded structural history; Steam imports use the shared additive merge. Recovery scripts under `scripts/recovery/` read copied LevelDB files and export only allowlisted game data, never profiles or credentials; why: stale state and rotating backups must not silently destroy custom games.

- Windows scan payloads stay outside the encoded script command line, and Steam executable mappings come only from installed manifests plus actual processes; why: populated libraries must not exceed Windows command limits or guess game identities.
- Library archive imports are additive and reload the shared customization store after commit/rollback, remapping embedded file IDs; why: later edits must not erase imported overrides or overwrite uploaded media.
- The in-game Control Centre is the main window raised full screen over a still frame captured in memory before it shows (`console:overlay-frame`), never a second renderer; why: one renderer keeps music, Player, sessions and controller focus, and a separate transparent window is unverified on Windows.
- Game splash screens keep only a Rubix-stored copy (`file:` reference in the shared customization store) and reach game folders through the read-only `console:splash-detect`; the splash borrows the main window via `console:splash-mode`, never always-on-top, with a main-process watchdog; why: game files stay untouched, launcher prompts and the game can always come in front, and a stuck page can never leave the screen covered.
