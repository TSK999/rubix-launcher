"""Read-only Chromium LevelDB game recovery. Python 3 standard library only.
Never opens LevelDB with a database engine; exports allowlisted game data only.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

KEY = 'rubix-launcher-games'
KEYS = {KEY, KEY + ':backup:v1', KEY + ':last-populated:v1', KEY + ':history:v1', 'rubix:console-game-custom'}
FIELDS = set('id title cover path genre description developer favorite addedAt lastPlayedAt playCount status steamAppId epicAppName epicCatalogNamespace epicCatalogItemId epicLaunchUri eaAppId eaContentId eaLaunchUri xboxPackageFamilyName xboxAppUserModelId xboxLaunchUri riotProductId riotPatchline riotClientPath riotLaunchUri launchArgs'.split())
CUSTOM_FIELDS = set('cover background logo displayName hidden pinned launchArgs autoSoundtrack coverCropX coverCropY'.split())
LIMIT = 128 * 1024 * 1024

def varint(data, pos):
    n = 0
    for shift in range(0, 70, 7):
        if pos >= len(data): raise ValueError('Truncated varint')
        b = data[pos]; pos += 1; n |= (b & 127) << shift
        if b < 128: return n, pos
    raise ValueError('Invalid varint')

def crc32c(data):
    c = 0xffffffff
    for b in data:
        c ^= b
        for _ in range(8): c = (c >> 1) ^ (0x82f63b78 if c & 1 else 0)
    c ^= 0xffffffff
    return (((c >> 15) | (c << 17)) + 0xa282ead8) & 0xffffffff

def snappy(data):
    size, p = varint(data, 0)
    if size > LIMIT: raise ValueError('Oversized block')
    out = bytearray()
    while p < len(data):
        tag = data[p]; p += 1; kind = tag & 3
        if kind == 0:
            n = tag >> 2
            if n >= 60:
                nb = n - 59; n = int.from_bytes(data[p:p+nb], 'little'); p += nb
            n += 1
            if p + n > len(data): raise ValueError('Truncated literal')
            out.extend(data[p:p+n]); p += n
        else:
            nb = 1 if kind == 1 else 2 if kind == 2 else 4
            if p + nb > len(data): raise ValueError('Truncated copy')
            offset = int.from_bytes(data[p:p+nb], 'little'); p += nb
            if kind == 1: offset |= (tag & 224) << 3
            n = 4 + ((tag >> 2) & 7) if kind == 1 else 1 + (tag >> 2)
            if offset == 0 or offset > len(out): raise ValueError('Invalid copy')
            for _ in range(n): out.append(out[-offset])
        if len(out) > size: raise ValueError('Oversized output')
    if len(out) != size: raise ValueError('Incomplete Snappy output')
    return bytes(out)

def block_entries(data):
    if len(data) < 4: raise ValueError('Truncated block')
    count = struct.unpack_from('<I', data, len(data)-4)[0]
    end = len(data) - 4 - 4 * count
    if end < 0: raise ValueError('Invalid restarts')
    p = 0; prev = b''
    while p < end:
        shared, p = varint(data, p); extra, p = varint(data, p); size, p = varint(data, p)
        if shared > len(prev) or p + extra + size > end: raise ValueError('Invalid block entry')
        key = prev[:shared] + data[p:p+extra]; p += extra
        value = data[p:p+size]; p += size; prev = key
        yield key, value

def table_records(data):
    if len(data) < 48 or data[-8:] != bytes.fromhex('57fb808b247547db'): raise ValueError('Invalid table footer')
    _, p = varint(data, len(data)-48); _, p = varint(data, p)
    offset, p = varint(data, p); size, p = varint(data, p)
    def block(offset, size):
        if size > LIMIT or offset + size + 5 > len(data): raise ValueError('Invalid block handle')
        raw = data[offset:offset+size]; kind = data[offset+size]
        if crc32c(raw + bytes([kind])) != struct.unpack_from('<I', data, offset+size+1)[0]: raise ValueError('Block checksum failed')
        if kind == 0: return raw
        if kind == 1: return snappy(raw)
        raise ValueError('Unsupported block compression')
    for _, handle in block_entries(block(offset, size)):
        o, q = varint(handle, 0); n, q = varint(handle, q)
        for internal, value in block_entries(block(o, n)):
            if len(internal) < 8: continue
            trailer = int.from_bytes(internal[-8:], 'little')
            if trailer & 255 == 1: yield internal[:-8], value, trailer >> 8

def log_records(data):
    fragment = bytearray()
    for start in range(0, len(data), 32768):
        p = start; end = min(start+32768, len(data))
        while p + 7 <= end:
            checksum, n, kind = struct.unpack_from('<IHB', data, p); p += 7
            if n == 0 and kind == 0: break
            if p+n > end: raise ValueError('Truncated log record')
            chunk = data[p:p+n]; p += n
            if crc32c(bytes([kind])+chunk) != checksum: raise ValueError('Log checksum failed')
            if kind == 1: batch = chunk
            elif kind == 2: fragment = bytearray(chunk); continue
            elif kind == 3: fragment.extend(chunk); continue
            elif kind == 4: fragment.extend(chunk); batch = bytes(fragment); fragment.clear()
            else: raise ValueError('Invalid log fragment')
            if len(batch) < 12: raise ValueError('Truncated batch')
            seq, count = struct.unpack_from('<QI', batch); q = 12
            for i in range(count):
                kind = batch[q]; q += 1; size, q = varint(batch, q); key = batch[q:q+size]; q += size
                if q > len(batch): raise ValueError('Truncated key')
                if kind == 1:
                    size, q = varint(batch, q); value = batch[q:q+size]; q += size
                    if q > len(batch): raise ValueError('Truncated value')
                    yield key, value, seq+i
                elif kind != 0: raise ValueError('Invalid batch operation')

def text(raw):
    if not raw: raise ValueError('Empty Chromium string')
    if raw[0] == 1: return raw[1:].decode('latin1')
    if raw[0] == 0: return raw[1:].decode('utf-16-le')
    raise ValueError('Unsupported Chromium string')

def storage_key(raw):
    if not raw.startswith(b'_') or b'\0' not in raw: return None
    try: key = text(raw.split(b'\0', 1)[1])
    except (ValueError, UnicodeError): return None
    return key if key in KEYS else None

def clean_games(value):
    if not isinstance(value, list): raise ValueError('Not a library array')
    result = []
    for g in value:
        if not isinstance(g, dict) or not isinstance(g.get('id'), str) or not isinstance(g.get('title'), str): raise ValueError('Invalid game record')
        # No arbitrary nested objects/credentials are exported.
        result.append({k: v for k, v in g.items() if k in FIELDS and isinstance(v, (str, int, float, bool, type(None)))})
    return result

def clean_customs(value):
    if not isinstance(value, dict): raise ValueError('Invalid customizations')
    result = {}
    for ident, c in value.items():
        if not isinstance(c, dict): continue
        item = {k:v for k,v in c.items() if k in CUSTOM_FIELDS and isinstance(v,(str,int,float,bool,type(None)))}
        t = c.get('soundtrack')
        if isinstance(t, dict):
            item['soundtrack'] = {k:v for k,v in t.items() if k in {'src','label','start','volume','loop'} and isinstance(v,(str,int,float,bool))}
            item['soundtrack']['alternates'] = [{k:v for k,v in a.items() if k in {'src','label'} and isinstance(v,str)} for a in t.get('alternates',[]) if isinstance(a,dict)]
        result[ident] = item
    return result

def scan(paths):
    snapshots = []; customs = []; issues = []; seen = set()
    with tempfile.TemporaryDirectory(prefix='rubix-readonly-') as tmp:
        for number, source in enumerate(paths):
            if not source.is_dir(): issues.append({'source':str(source),'issue':'Directory missing'}); continue
            dest = Path(tmp)/str(number); dest.mkdir()
            for original in sorted(source.iterdir()):
                if original.suffix not in {'.ldb','.sst','.log'} or original.is_symlink(): continue
                copied = dest/original.name
                before = hashlib.sha256(original.read_bytes()).hexdigest()
                shutil.copyfile(original,copied)
                data = copied.read_bytes()
                if hashlib.sha256(data).hexdigest() != before or hashlib.sha256(original.read_bytes()).hexdigest() != before:
                    issues.append({'source':str(original),'issue':'Source changed; close Launcher and retry'}); continue
                try:
                    iterator = log_records(data) if copied.suffix == '.log' else table_records(data)
                    for rawkey, rawvalue, seq in iterator:
                        key = storage_key(rawkey)
                        if not key: continue
                        try:
                            value = json.loads(text(rawvalue))
                            if key == 'rubix:console-game-custom':
                                customs.append({'source':str(original),'sequence':seq,'customizations':clean_customs(value)}); continue
                            arrays = [json.loads(s['raw']) for s in value if isinstance(s,dict) and isinstance(s.get('raw'),str)] if key.endswith(':history:v1') else [value]
                            for array in arrays:
                                games = clean_games(array); digest = hashlib.sha256(json.dumps(games,sort_keys=True).encode()).hexdigest()
                                signature = (str(source),digest)
                                if signature in seen: continue
                                seen.add(signature)
                                snapshots.append({'source':str(original),'key':key,'sequence':seq,'games':games})
                        except (ValueError,TypeError,KeyError,UnicodeError): issues.append({'source':str(original),'issue':'Relevant value malformed; skipped'})
                except (ValueError,IndexError,struct.error): issues.append({'source':str(original),'issue':'Incomplete/corrupt or unsupported database file; other files still scanned'})
    return {'snapshots':snapshots,'customizations':customs,'issues':issues,'notice':'Historical PUTs including obsolete versions; not a current-state reconstruction. Sequence numbers are comparable only within one database. Review before merge; nothing applied.'}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--appdata', type=Path, default=Path(os.environ.get('APPDATA','.')))
    parser.add_argument('--source', type=Path, action='append', help='Additional copied leveldb directory')
    parser.add_argument('--output', type=Path, required=True, help='New output JSON; never overwritten')
    args = parser.parse_args()
    if os.name == 'nt':
        processes = subprocess.check_output(['tasklist','/FO','CSV','/NH'],text=True)
        if 'rubix launcher.exe' in processes.lower(): raise SystemExit('Close RUBIX Launcher before scanning.')
    paths = [args.appdata/'RUBIX Launcher'/'Local Storage'/'leveldb']
    backup = args.appdata/'RUBIX Launcher Backups'
    if backup.is_dir(): paths += [d/'Local Storage'/'leveldb' for d in sorted(backup.iterdir()) if d.is_dir()]
    paths += args.source or []
    output = args.output.resolve()
    for source in paths:
        if output.is_relative_to(source.resolve()) or output.is_relative_to((args.appdata/'RUBIX Launcher').resolve()) or output.is_relative_to(backup.resolve()): raise SystemExit('Output must be outside all profile/backup directories.')
    report = scan(paths)
    with output.open('x',encoding='utf-8') as f: json.dump(report,f,ensure_ascii=False,indent=2)
    print(f"Extracted {len(report['snapshots'])} historical library snapshots. Issues: {len(report['issues'])}. No profile changed. Review output locally.")

if __name__ == '__main__': main()