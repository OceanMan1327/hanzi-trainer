import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const read=(path)=>readFileSync(new URL(path,import.meta.url));
const pwa='../data/character-breakdown/';
const {roleOrder,entries}=JSON.parse(gunzipSync(read(pwa+'etymology.json.gz')));

test('functional component roles retain contextual meaning and exclude inference',()=>{
  assert.deepEqual(roleOrder,['Sound','Meaning','Iconic','Remnant','Simplified','Distinguishing','Deleted','Unknown']);
  for(const [character,sound,meaning] of [['妈','马','女'],['清','青','氵'],['情','青','忄'],['晴','青','日'],['期','其','月']]){
    assert.equal(entries[character].roles[sound],'Sound');
    assert.equal(entries[character].roles[meaning],'Meaning');
  }
  assert.equal(entries.星.roles.生,'Sound');
  assert.equal(entries.星.roles.日,'Remnant');
  assert.equal(entries.国.roles.玉,'Simplified');
  assert.notEqual(entries.明.roles.日,'Meaning');
  assert.equal(entries.妈.parts.马.meaning,'horse');
  assert.equal(entries.妈.parts.马.pinyin,'mǎ');
  assert.equal(entries['𰻞'],undefined);
  for(const record of Object.values(entries)){
    assert.ok(record.source);
    assert.ok(Object.values(record.roles).every(role=>roleOrder.includes(role)&&role!=='Deleted'));
  }
});

