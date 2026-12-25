# 1.9.1 correction release gate — NOT met
- [x] Protect library writes; stable Electron identity, backup-first non-destructive legacy recovery, interrupted-copy retention.
- [x] Correct Player command presence/ACK ordering and silent TCP idle-reader shutdown in local Player source and prepared package; registration/revocation authentication retained.
- [x] Restore Media icon transport/timeline/queue/carousels and separate current/catalogue covers; move diagnostics to Settings; contain Welcome Hub overflow; Games unchanged.
- [x] Audit native safety/audio priority; disable unverified suspension, keep existing KHInsider and suppression engine.
- [x] Launcher 87 tests, Player 174 tests, six signed-in browser checks and production-assets startup comparison; no Windows claims.
- [x] Build corrected Launcher Windows EXE installer; inspect packaged native/persistence/Player modules.
- [x] Player final Windows cross-build and corrected EXE installer completed; source archive and evidence report saved.
- [ ] Recover real user data / identify failed installer: requires user's Windows profile and installer answer; never request account session files.
- [ ] Real populated 1.9.0 → 1.9.1 Windows upgrade, Electron cold/warm timings and physical controller/Player/audio/focus/native checks: Windows machine unavailable here.
- [ ] Apply/publish Player changes to TSK999/Rubix-player-IOS: source delivered, remote write access not available.

# Stabilisation (no version bump, no features)
- [x] Player startup: installers were compiled in development mode (loads http://127.0.0.1:1420). Rebuilt with `tauri/custom-protocol`; interface now embedded. Not run on Windows here.
- [x] Launcher login gate reviewed: unchanged since 1.9.0, restores stored session, otherwise /login; stale signed-out result fixed; 3 gate tests added (90 tests pass).
- [x] New installers: RUBIX-Launcher-Setup-1.9.1-startup-fix.exe, Rubix-Player-Setup-0.5.1-startup-fix-2.exe.
- [x] Login P0: accepted sign-ins looked failed because every data request returned 504 from 00:57 to 01:08 UTC. Cause: `player_save_preferences` raised SQLSTATE 40001, which the Data API retries forever, exhausting its pool once the fixed Player started. Function now raises PT409; timeouts stopped; Player accepts PT409 (175 tests); packaged Launcher run here: fresh login, sign-out/in twice, restart with session, expired session → login with library kept.
- [ ] Windows run of both installers, Player↔Launcher commands, controllers, audio: needs the user's machine.
- [ ] Lost library recovery: needs a copy of the affected Windows profile folder.
- [ ] Player source still not pushed to TSK999/Rubix-player-IOS (no write access).
