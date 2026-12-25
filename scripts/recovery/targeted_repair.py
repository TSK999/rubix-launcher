"""Generate an explicit, reversible single-game repair from reviewed history.
No profile is opened or written. The generated script reads the current library
at application time, so a separate current-library export is not required.
"""
import argparse
import json
from pathlib import Path
from extract_library import clean_games


def repair_script(record, known_ids):
    clean_games([record])
    return r'''// Run ONLY in installed RUBIX Launcher DevTools. Defines functions; does not apply.
(() => {
  const recovered = __RECORD__, knownIds = __IDS__;
  const key = 'rubix-launcher-games', backupKey = key + ':recovery:cities:v1';
  const pathKey = value => String(value || '').trim().replace(/^"|"$/g, '').replace(/\//g, '\\').toLowerCase();
  const titleKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function current() {
    if (!window.rubix?.isElectron) throw Error('Use the installed Launcher, not the website. Nothing changed.');
    const raw = localStorage.getItem(key);
    if (raw === null) throw Error('No saved library found here. Stop: this may be the wrong profile. Nothing changed.');
    const games = JSON.parse(raw);
    if (!Array.isArray(games) || games.some(g => !g || typeof g.id !== 'string' || typeof g.title !== 'string') || new Set(games.map(g => g.id)).size !== games.length)
      throw Error('Library is invalid or has duplicate IDs. Nothing changed.');
    return {raw, games};
  }
  function inspect() {
    const value = current();
    const matches = value.games.filter(g => knownIds.includes(g.id) ||
      (g.path && pathKey(g.path) === pathKey(recovered.path)) ||
      ['citiesskylines2', 'citiesskylinesii'].includes(titleKey(g.title)));
    return {...value, matches};
  }
  window.previewCitiesRecovery = () => {
    const value = inspect();
    const result = value.matches.length ? {status: 'already-present', matches: value.matches} :
      {status: 'ready-to-restore', currentCount: value.games.length, recovered};
    console.log(result); return result;
  };
  window.restoreCitiesSkylines2 = () => {
    const value = inspect();
    if (value.matches.length) {
      console.log('Cities is already in the library. Nothing changed. Open All games and clear filters; inspect the matching record instead of duplicating it.', value.matches);
      return {status: 'already-present', matches: value.matches};
    }
    if (localStorage.getItem(backupKey) !== null) throw Error('A prior recovery backup exists. Nothing changed; review or undo that repair first.');
    if (!confirm('Restore ONLY Cities: Skylines 2 from your original record? All existing games stay unchanged. A recovery backup is saved first.')) return {status: 'cancelled'};
    if (localStorage.getItem(key) !== value.raw) throw Error('Library changed during confirmation. Nothing changed; try again.');
    const next = JSON.stringify([...value.games, recovered]);
    localStorage.setItem(backupKey, JSON.stringify({before: value.raw, after: next}));
    if (localStorage.getItem(key) !== value.raw) throw Error('Library changed. Recovery backup retained; no library write performed.');
    localStorage.setItem(key, next);
    window.dispatchEvent(new Event('rubix:games-changed'));
    console.log('Cities record restored. Fully close and reopen Launcher NOW before making edits. Backup retained.');
    return {status: 'restored', count: value.games.length + 1};
  };
  window.undoCitiesRecovery = () => {
    const value = current();
    const saved = localStorage.getItem(backupKey);
    if (saved === null) throw Error('No recovery backup found. Nothing changed.');
    const backup = JSON.parse(saved);
    if (typeof backup.before !== 'string' || typeof backup.after !== 'string' || value.raw !== backup.after)
      throw Error('Library changed since recovery. Refusing to overwrite newer edits.');
    if (!confirm('Undo only this Cities recovery?')) return {status: 'cancelled'};
    if (localStorage.getItem(key) !== backup.after) throw Error('Library changed during confirmation. Nothing changed.');
    localStorage.setItem(key, backup.before);
    window.dispatchEvent(new Event('rubix:games-changed'));
    console.log('Recovery undone. Fully close and reopen Launcher now. Backup retained.');
    return {status: 'undone'};
  };
  console.log('Prepared only. Run previewCitiesRecovery(), then restoreCitiesSkylines2() to confirm.');
})();
'''.replace('__RECORD__', json.dumps(record, ensure_ascii=True)).replace('__IDS__', json.dumps(known_ids))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--extracted', type=Path, required=True)
    parser.add_argument('--original-id', required=True)
    parser.add_argument('--known-id', action='append', default=[])
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    data = json.loads(args.extracted.read_text(encoding='utf-8'))
    matches = [g for s in data['snapshots'] for g in s['games'] if g['id'] == args.original_id]
    if not matches or any(g != matches[0] for g in matches):
        raise ValueError('Original record missing or conflicting; stop for review')
    if matches[0]['title'] != 'Cities: Skylines 2':
        raise ValueError('This targeted repair is only for Cities: Skylines 2')
    with args.output.open('x', encoding='utf-8') as output:
        output.write(repair_script(matches[0], [args.original_id, *args.known_id]))


if __name__ == '__main__':
    main()