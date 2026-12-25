# Read-only Windows custom-game recovery

This is a forensic extraction kit, not proof of recovery. It does not restore an old profile or install anything. Python 3 is required; no packages or network access are used. Python must already be installed or installed separately by you. These scripts have been tested against generated LevelDB fixtures on Linux, not run on your Windows backups.

1. Close RUBIX Launcher completely. Keep the four original backups intact. Do not uninstall or delete any profile. Extract this kit outside `%APPDATA%`, for example to your Desktop.
2. Open PowerShell in the kit folder. Run:

```powershell
py -3 .\extract_library.py --output "$env:USERPROFILE\Desktop\rubix-library-history.json"
```

The script reads `%APPDATA%\RUBIX Launcher\Local Storage\leveldb` and all directories under `%APPDATA%\RUBIX Launcher Backups`, including the four named backups in your brief. It copies only database files to a temporary private folder, parses the copies without opening a database engine, verifies file hashes/checksums, and removes temporary copies on normal completion. It never writes to originals. Do not upload raw profiles, cookies, LevelDB files or temporary folders: these can contain credentials. If execution is interrupted, delete the temporary `rubix-readonly-*` folder locally after the script stops.

Only the three library keys, new bounded library history and per-game Console customization records are exported. Authentication keys, cookies and other storage values are ignored. Executable paths, game titles and media URLs are personal data: review output locally before sharing. Manually supplied media/launch URLs can themselves contain private parameters; remove those before uploading. No automatic upload occurs.

The output contains `snapshots` with source filenames, database sequence numbers and game arrays, plus `customizations` and `issues`. Sequence numbers cannot be compared across profiles. Snapshots can contain obsolete/deleted game records; this is intentionally historical extraction, NOT a reconstruction of live LevelDB state. Bad checksums/truncated/unsupported files are reported, not silently treated as an empty healthy backup. Older raw records removed by compaction, unsupported compression, absent files or previously overwritten backups may be unrecoverable with this kit. Copy any additional historical LevelDB directories and supply `--source "C:\path\to\copy\leveldb"` if available.

3. Save only the exact current `rubix-launcher-games` array JSON to `current-library.json` on your Desktop. Do not export all localStorage. This safe DevTools expression reads only that key:

```javascript
copy(localStorage.getItem('rubix-launcher-games'))
```

4. Review the extracted snapshots and select a zero-based snapshot index with the missing games. Generate a proposal, never restoring a whole profile:

```powershell
py -3 .\prepare_merge.py --extracted "$env:USERPROFILE\Desktop\rubix-library-history.json" --snapshot 0 --current "$env:USERPROFILE\Desktop\current-library.json" --output "$env:USERPROFILE\Desktop\rubix-recovery-proposal"
```

Replace `0` with the snapshot you reviewed. A new output folder is required. Current records win completely; missing IDs are appended without rewriting existing IDs, paths, artwork or play counters. Inspect `proposal.json`, particularly `added`. Different IDs for the same executable are not silently combined. Review possible intentional deletions before applying. Do not assume the first snapshot is the best or newest.

5. Only after reviewing, paste `apply-reviewed-merge.js` into the installed Launcher's DevTools. It defines functions without applying anything. Call `applyRubixRecovery()` yourself and confirm the prompt. It refuses if the current library differs from the exact exported JSON, saves an immutable undo copy first, and performs one atomic library-key write. Restart Launcher immediately before making other edits, since Desktop keeps a memory snapshot. To undo before further changes, call `undoRubixRecovery()` in the same console; it refuses to overwrite newer edits. Keep the proposal and retained undo key for later recovery.

The merge is library-only. Console customizations are extracted separately for review and are never blindly overwritten. Uploaded artwork/audio blobs live in IndexedDB and are not restored by copying file references; missing blobs require targeted file recovery from a backup after matching game IDs. Cloud playtime is stored separately and is not extracted or changed. If original IDs survive, existing playtime associations and current customizations remain intact. Historical customization/blob restoration requires a separately reviewed plan, not an outdated whole-profile replacement.

If all historical snapshots contain only the same 72 games, this output does not establish why they were lost. Remaining sources include other old profile folders, Windows File History/Previous Versions, disk backups and old-device profiles. Stop writes to affected backup media if deleted-file recovery is needed. Do not claim success without seeing the missing original records and verifying the merge on Windows.