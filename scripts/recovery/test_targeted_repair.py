import json
import subprocess
import unittest
from targeted_repair import repair_script


class TargetedRepairTests(unittest.TestCase):
    def test_generated_repair_safety(self):
        record = {'id': 'old-cities', 'title': 'Cities: Skylines 2', 'path': 'C:\\Games\\Cities2.exe', 'cover': 'original-art', 'addedAt': 123}
        script = repair_script(record, ['old-cities', 'new-cities'])
        harness = r'''
const vm = require('node:vm'), assert = require('node:assert/strict');
const script = SCRIPT;
const key = 'rubix-launcher-games', backup = key + ':recovery:cities:v1';
const base = [{id:'keep',title:'My game',path:'D:\\My.exe',favorite:true,custom:{audio:'local'}}];
function setup(games=base) {
  const m = new Map([[key, JSON.stringify(games)],['auth-token','untouched'],['rubix-console-customizations','untouched']]);
  const c = {window:{rubix:{isElectron:true},dispatchEvent(){}},Event:class{},confirm:()=>true,console:{log(){}},
    localStorage:{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)}};
  vm.runInNewContext(script,c); return {m,c,w:c.window};
}
let {m,c,w}=setup(); const before=m.get(key);
assert.equal(m.size,3); assert.equal(w.previewCitiesRecovery().status,'ready-to-restore'); assert.equal(m.get(key),before);
assert.equal(w.restoreCitiesSkylines2().status,'restored');
assert.deepEqual(JSON.parse(m.get(key))[0],base[0]); assert.equal(JSON.parse(m.get(key)).length,2);
assert.equal(m.get('auth-token'),'untouched'); assert.equal(m.get('rubix-console-customizations'),'untouched');
assert.equal(w.restoreCitiesSkylines2().status,'already-present');
vm.runInNewContext(script,c); assert.equal(w.undoCitiesRecovery().status,'undone'); assert.equal(m.get(key),before);
for (const match of [{id:'new-cities',title:'Renamed'}, {id:'other',title:'Cities Skylines 2'}, {id:'x',title:'Other',path:'c:/games/cities2.exe'}]) {
  const x=setup([...base,match]); const raw=x.m.get(key); assert.equal(x.w.restoreCitiesSkylines2().status,'already-present'); assert.equal(x.m.get(key),raw); assert.equal(x.m.has(backup),false);
}
let x=setup(); x.c.confirm=()=>false; assert.equal(x.w.restoreCitiesSkylines2().status,'cancelled'); assert.equal(x.m.has(backup),false);
x=setup(); x.c.confirm=()=>{x.m.set(key,'[]');return true}; assert.throws(()=>x.w.restoreCitiesSkylines2(),/changed/); assert.equal(x.m.get(key),'[]');
x=setup(); x.c.localStorage.setItem=()=>{throw Error('quota')}; assert.throws(()=>x.w.restoreCitiesSkylines2(),/quota/); assert.equal(x.m.get(key),before);
x=setup(); x.w.restoreCitiesSkylines2(); x.m.set(key,'[]'); assert.throws(()=>x.w.undoCitiesRecovery(),/newer edits/); assert.equal(x.m.get(key),'[]');
x=setup(); x.m.set(key,'broken'); assert.throws(()=>x.w.restoreCitiesSkylines2()); assert.equal(x.m.get(key),'broken');
x=setup(); x.m.delete(key); assert.throws(()=>x.w.restoreCitiesSkylines2(),/No saved library/);
x=setup(); x.c.window.rubix.isElectron=false; assert.throws(()=>x.w.restoreCitiesSkylines2(),/installed Launcher/);
console.log('11 targeted repair scenarios passed');
'''.replace('SCRIPT', json.dumps(script))
        result = subprocess.run(['node', '-e', harness], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == '__main__':
    unittest.main()