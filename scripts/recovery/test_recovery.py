import json
from pathlib import Path
import struct
import tempfile
import unittest
from extract_library import crc32c, log_records, table_records, snappy, scan, KEY
from prepare_merge import proposal, apply_script

def vi(n):
    out=bytearray()
    while n>127: out.append((n&127)|128); n>>=7
    out.append(n);return bytes(out)
def entry(key,value):return vi(0)+vi(len(key))+vi(len(value))+key+value
def block(payload):return payload+struct.pack('<II',0,1)
def wrapped(payload):return payload+b'\0'+struct.pack('<I',crc32c(payload+b'\0'))
def chrom(s):return b'\1'+s.encode('latin1')
def k(s):return b'_file://\0'+chrom(s)
def wal(key,value):
    batch=struct.pack('<QI',7,1)+b'\1'+vi(len(key))+key+vi(len(value))+value
    return struct.pack('<IHB',crc32c(b'\1'+batch),len(batch),1)+batch
class RecoveryTests(unittest.TestCase):
    def test_wal_and_secret_exclusion_and_source_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp);games=[{'id':'manual','title':'Standalone','path':'D:\\Game.exe'}]
            data=wal(k(KEY),chrom(json.dumps(games)))+wal(k('auth-token'),chrom('{"token":"DO_NOT_EXPORT"}'))
            f=p/'00001.log';f.write_bytes(data)
            report=scan([p]);self.assertEqual(report['snapshots'][0]['games'],games)
            self.assertNotIn('DO_NOT_EXPORT',json.dumps(report));self.assertEqual(f.read_bytes(),data)
    def test_sst_internal_keys(self):
        games=[{'id':'g','title':'Manual'}];key=k(KEY)+struct.pack('<Q',(42<<8)|1)
        db=wrapped(block(entry(key,chrom(json.dumps(games)))))
        index=block(entry(key,vi(0)+vi(len(db)-5)))
        off=len(db);db+=wrapped(index)
        footer=(vi(0)+vi(0)+vi(off)+vi(len(index))).ljust(40,b'\0')+bytes.fromhex('57fb808b247547db')
        rows=list(table_records(db+footer));self.assertEqual(rows[0][0],k(KEY));self.assertEqual(rows[0][2],42)
    def test_snappy_literals_and_copy(self):
        self.assertEqual(snappy(vi(8)+bytes([12])+b'abcd'+bytes([14,4,0])),b'abcdabcd')
    def test_corrupt_checksum_reported(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp);d=bytearray(wal(k(KEY),chrom('[]')));d[0]^=1;(p/'1.log').write_bytes(d)
            r=scan([p]);self.assertEqual(r['snapshots'],[]);self.assertTrue(r['issues'])
    def test_current_wins_and_missing_ids_added(self):
        current=[{'id':'a','title':'Current','playCount':90}]
        merged,added=proposal(current,[{'id':'a','title':'Old'},{'id':'b','title':'Missing','path':'C:\\B.exe'}])
        self.assertEqual(merged[0],current[0]);self.assertEqual(len(added),1)
        script=apply_script(json.dumps(current),merged)
        self.assertIn('expected',script);self.assertIn('undoRubixRecovery',script);self.assertNotIn('auth-token',script)
if __name__=='__main__':unittest.main()