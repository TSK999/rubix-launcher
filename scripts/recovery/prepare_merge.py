"""Prepare a reviewed library-only merge; never writes any Rubix profile.
The resulting JavaScript defines explicit apply/undo functions, does not run them.
"""
import argparse
import json
from pathlib import Path
from extract_library import clean_games, KEY

def proposal(current, recovered):
    ids = {g['id'] for g in current}
    if len(ids) != len(current): raise ValueError('Duplicate current IDs; stop for manual review')
    added = []
    for game in recovered:
        if game['id'] not in ids:
            ids.add(game['id']); added.append(game)
    return current + added, added

def apply_script(current_raw, merged):
    return '''// Review candidate games first. Run ONLY inside the installed Launcher DevTools.
// No token/cookie access. No automatic action. These functions change library data only.
(() => {
 const key = ''' + json.dumps(KEY) + ''', expected = ''' + json.dumps(current_raw) + ''', next = ''' + json.dumps(json.dumps(merged,ensure_ascii=False)) + ''';
 let applied = false;
 window.applyRubixRecovery = () => {
   if (localStorage.getItem(key) !== expected) throw Error('Library changed. Regenerate the proposal; nothing applied.');
   if (!confirm('Have you reviewed every missing game, including possible intentional deletions? Apply additive library recovery?')) return;
   const undoKey = key + ':recovery:undo:' + Date.now();
   localStorage.setItem(undoKey, expected); // prerequisite: fail closed if storage is full
   localStorage.setItem(key, next); // single atomic library replacement
   applied = true; window.dispatchEvent(new Event('rubix:games-changed'));
   console.log('Library merge applied. Restart Launcher before editing; undo function available in this console. Retained undo key:', undoKey);
 };
 window.undoRubixRecovery = () => {
   if (!applied || localStorage.getItem(key) !== next) throw Error('Library changed or not applied; refusing to overwrite newer data.');
   localStorage.setItem(key, expected); applied = false;
   window.dispatchEvent(new Event('rubix:games-changed'));
   console.log('This merge undone. Restart Launcher before editing.');
 };
 console.log('Prepared only. Review, then call applyRubixRecovery() explicitly.');
})();
'''

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--extracted',type=Path,required=True)
    p.add_argument('--snapshot',type=int,required=True,help='Zero-based snapshot index selected after review')
    p.add_argument('--current',type=Path,required=True,help='Exact current library array JSON, not tokens or full localStorage')
    p.add_argument('--output',type=Path,required=True,help='New proposal directory outside profiles')
    a = p.parse_args()
    current_raw = a.current.read_text(encoding='utf-8-sig').strip()
    original = json.loads(current_raw); clean_games(original) # validate without stripping existing fields
    recovered = clean_games(json.loads(a.extracted.read_text(encoding='utf-8'))['snapshots'][a.snapshot]['games'])
    merged, added = proposal(original,recovered)
    # No profile writes. Existing destination fails rather than overwriting an older proposal.
    a.output.mkdir(parents=True,exist_ok=False)
    (a.output/'proposal.json').write_text(json.dumps({'added':added,'merged':merged,'warning':'Candidates may include intentional deletions. Review duplicates with different IDs and missing uploaded-file blobs. Current records are unchanged.'},ensure_ascii=False,indent=2),encoding='utf-8')
    (a.output/'apply-reviewed-merge.js').write_text(apply_script(current_raw,merged),encoding='utf-8')
    print(f'Prepared {len(added)} missing-ID candidates; nothing applied. Review proposal.json.')

if __name__ == '__main__': main()