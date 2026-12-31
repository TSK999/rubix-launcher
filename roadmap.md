# 1.9.1 correction release gate — NOT met
- [x] Protect library writes; stable Electron identity, backup-first non-destructive legacy recovery, interrupted-copy retention.
- [x] Correct Player command presence/ACK ordering and silent TCP idle-reader shutdown in local Player source and prepared package; registration/revocation authentication retained.
- [x] Restore Media icon transport/timeline/queue/carousels and separate current/catalogue covers; move diagnostics to Settings; contain Welcome Hub overflow; Games unchanged.
- [x] Audit native safety/audio priority; disable unverified suspension, keep existing KHInsider and suppression engine.
- [x] Launcher 87 tests, Player 174 tests, six signed-in browser checks and production-assets startup comparison; no Windows claims.
- [x] Build corrected Launcher Windows EXE installer; inspect packaged native/persistence/Player modules.
- [x] Player final Windows cross-build and corrected EXE installer completed; source archive and evidence report saved.
- [x] User confirmed library intact; installer filename was skipped and will not be asked again.
- [ ] Real populated 1.9.0 → 1.9.1 Windows upgrade, Electron cold/warm timings and physical controller/Player/audio/focus/native checks: Windows machine unavailable here.
- [ ] Apply/publish Player changes to TSK999/Rubix-player-IOS: source delivered, remote write access not available.

# Stabilisation (no version bump, no features)
- [x] Player startup: installers were compiled in development mode (loads http://127.0.0.1:1420). Rebuilt with `tauri/custom-protocol`; interface now embedded. Not run on Windows here.
- [x] Launcher login gate reviewed: unchanged since 1.9.0, restores stored session, otherwise /login; stale signed-out result fixed; 3 gate tests added (90 tests pass).
- [x] New installers: RUBIX-Launcher-Setup-1.9.1-startup-fix.exe, Rubix-Player-Setup-0.5.1-startup-fix-2.exe.
- [x] Login P0: accepted sign-ins looked failed because every data request returned 504 from 00:57 to 01:08 UTC. Cause: `player_save_preferences` raised SQLSTATE 40001, which the Data API retries forever, exhausting its pool once the fixed Player started. Function now raises PT409; timeouts stopped; Player accepts PT409 (175 tests); packaged Launcher run here: fresh login, sign-out/in twice, restart with session, expired session → login with library kept.
- [x] User confirmed the repaired Player opens, Launcher login works and library is intact on Windows.
- [ ] Full Windows upgrade/controller/audio/command matrix remains unverified.
- [x] User confirmed library intact after the repairs; no destructive recovery performed.
- [ ] Player source still not pushed to TSK999/Rubix-player-IOS (no write access).

# 1.9.2 Console refinement release candidate
- [x] Baseline ef3867e: 90 tests pass, production build succeeds; preserve identity, storage, auth and Player protocol.
- [x] Artwork: verified Steam candidates, deferred bounded local cache, proportion-safe tiles across all shared paths and manual Steam alternative selection.
- [x] Sessions: authoritative reconciliation, process identity, window responsiveness/memory, limits/warnings, explicit close and resume; suspension remains disabled.
- [x] Launch: responsive-window readiness, one-shot handoff, bounded failure/escape, immediate live resume, no duplicate URI launch; Steam-only sessions retain monitoring.
- [x] Media: compact side queue, SVG indicators, real catalogue Back/focus restoration, paged browsing and interpolated playback timeline; wire protocol untouched.
- [x] 105 tests pass; seven running-app checks with simulated native responses; production build and NSIS integrity pass; candidate/report saved.
- [ ] Performance gate: final warm-browser median 218.9 → 250.9 ms and JS heap 10.00 → 11.06 MB (5 samples, noisy); real Windows comparison and any reproducible slowdown unresolved.
- [ ] Windows/hardware release gate: populated upgrade, audio, controller, real process/window readiness and focus; machine unavailable here.

- [ ] Broader artwork discovery: verified square assets/transparent logos beyond accessible Steam candidates need an authorised provider connection or supplied official artwork; no keys or assets invented.
- [ ] Game-specific launch readiness for launcher-managed titles/splash distinction needs real executable mappings and Windows evidence; generic visible/responding window checks are not game-specific proof.

# 1.9.2 RC2 regression hotfix
- [ ] Missing manual game: targeted Cities repair prepared from the original record. It reads the installed library at application time and restores only if neither known ID, title nor executable already exists; Windows application/visibility confirmation still requires the user.
- [x] Correct shared square artwork and manual crop positioning; approved Media unchanged.
- [x] 110 tests pass (original 105 plus five targeted tests); six browser checks verify mixed-library visibility, square images, crop controls, reload, Desktop, Search and resume presentation. Windows upgrade remains unverified.
- [x] RC2 installer packaged and integrity checked; checksum and limitations in RC2 report.

# P0 custom-game recovery
- [x] Reproduced pre-1.9.1 startup empty write; historical demo overwrites and rotating backup hazards documented. Exact incident cause remains blocked on actual historical records.
- [x] Both Steam paths use additive merge; guard stale snapshots and unexpected ID removal, retain immutable first snapshot plus bounded structural history; explicit deletion remains supported.
- [x] Delivered read-only WAL/SST/Snappy extraction kit and reviewed additive apply/undo proposal. No actual recovery claimed.
- [x] Reviewed user-extracted history: 25 snapshots across live profile and five backups; no reported extraction issues. Found 69 Steam identity replacements, Cities: Skylines 2 removed/re-added under a new ID, and historical PEAK absent from the highest-sequence live-profile PUT. Historical PUTs are not proof of current state or exact incident cause.
- [x] Prepared single-game recovery with live-library validation, duplicate detection, prerequisite immutable undo backup, confirmation-time stale-write guard and guarded undo surviving restart. Six recovery tests pass, including 11 targeted safety scenarios; no installed profile modified here.
- [ ] Apply Cities recovery on Windows and verify All games visibility. User must explicitly run the supplied repair in installed Launcher; if a matching record already exists, preserve it and investigate filters/visibility rather than duplicate it. Executable and artwork availability remain unverified.
- [x] 119 app tests, five forensic tests and three populated-browser checks pass. Windows upgrade/cold offline startup are unverified.

# Final 1.9.2 release blockers
- [x] Include guarded persistence and additive library export/import with uploaded files, current-wins overrides, immediate customization reload and healthier backups. Account playtime export is reference-only; cross-account import is not implemented.
- [x] Implement archived-script execution with environment config, installed-Steam process mapping, shared duplicate guard and main-process session monitoring; tests pass, real Windows behavior remains unverified.
- [x] Implement small-overlay-before-focus and explicit Home, mapped Resume, duplicate-event guard; native test coverage and documented exclusive-fullscreen/input limitations, physical controller unverified.
- [x] Implement tile-origin launch presentation, no spinner/glowing button, native readiness, failure/escape, non-blocking stamp requests and notification suppression; browser checks pass.
- [x] Implement genuine local Steam square discovery, exact custom-title match, separate bounded cache and manual override preservation; automatic portrait cropping removed. Real Windows cache match not verified.
- [x] Broader square discovery: SteamGridDB connected through a signed-in backend lookup (Steam ID, or one exact verified title); uploaded/manual covers win; bounded address store. 142 tests and a live signed-in browser check pass. Offline display relies on the app's normal image cache; Windows display unverified.
- [ ] Artist portraits: Launcher discovers supplied opaque references across the catalogue without layout/protocol changes. Existing Player strips artist coverArt; minimal companion change is documented, Player is not modified here.
- [x] 136 app tests, six Python recovery tests, six running-app checks pass; production build passes. Cohesive final-pass installer and native acceptance checklist prepared; final installer integrity and extracted archive/source synchronization checked; installer/report delivered.
- [x] Same 84-game browser production benchmark: RC2 median 262.23 ms, candidate 231.32 ms (five samples each). No slowdown reproduced; Windows/1.9.0 acceptance remains open.
- [ ] Physical Windows/controller/fullscreen/audio/upgrade and timing acceptance: Windows hardware unavailable here.

# Custom splash screens
- [x] Per-game splash (PNG/JPG/JPEG/WebP) in Console Customise and the Desktop edit dialog: choose, preview, replace, remove, Fill/Fit/Stretch, optional indicator, minimum display time; image copied into Rubix storage, game folders read-only.
- [x] Automatic pick-up of `xbs_splash.*` / `splash.*` / `splashscreen.*` beside a local executable or in an installed Steam folder; never replaces a chosen splash, not repeated after removal.
- [x] Launch: shown from Play until the session scan reports a responsive game window; failure, cancel, 180 s timeout, page reload and a 200 s main-process backstop all restore the window. Wrapper exit (Vodka) keeps the splash until another window is in front or 8 s pass.
- [ ] Windows acceptance with a native executable, a Steam game, an external launcher and a Vodka-wrapped game: not run here (no Windows hardware). For a Vodka entry the game's real folder is unknown, so automatic pick-up searches the wrapper's folder only.
- [x] Splash polish: slow continuous zoom; splash eases in smoothly on Play; "Launch this local game?" prompt gone for ordinary game programs (still asked once, then remembered, for arguments, scripts, shortcuts and Windows' own programs).
- [x] Launch answers the first press at once: the launch screen now appears before the running-games check, repeat presses are no longer silently swallowed, and the prompt whose default button was Cancel is gone for ordinary games. Windows behaviour unverified.
