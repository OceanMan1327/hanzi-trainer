import test from 'node:test';
import assert from 'node:assert/strict';
import {numberedPinyin,typedPinyin,matchesPinyin,matchesTranslation,hanziSpans,grade,next,makeSession,retain,parseCSV,exportCSV} from '../src/logic.mjs';
import {defaults,readBackup,writeBackup,saveWord,importRows} from '../src/storage.mjs';

test('normalizes Pinyin while keeping tone-sensitive grading',()=>{
  assert.equal(numberedPinyin('xue2 xi2'),'xué xí');
  assert.equal(typedPinyin('a3',2).text,'ǎ');
  assert.ok(matchesPinyin('xuéxí','xué xí'));
  assert.ok(!matchesPinyin('xúe xì','xué xí'));
  assert.ok(matchesTranslation('to study','to learn; to study'));
  assert.ok(matchesTranslation('to learn','to learn; to study'));
  assert.ok(!matchesTranslation('study','to learn; to study'));
});

test('applies unambiguous or preferred Hanzi colors per character',()=>{
  assert.deepEqual(hanziSpans('中国','zhōng guó').map(x=>x.tone),[1,2]);
  assert.deepEqual(hanziSpans('行','xíng / hàng'),[]);
  assert.deepEqual(hanziSpans('行','xíng / hàng','xíng').map(x=>x.tone),[2]);
});

test('records results once and reveals a skip before advancing',()=>{
  const word={id:1,readings:[{pinyin:'xué xí'}]};
  const a=makeSession('preset',[1,2],()=>.9);
  const b=grade({...a,draft:'xuéxí'},word);
  assert.equal(b.outcomes[1],'correct');
  assert.equal(grade(b,word,true),b);
  assert.equal(next(b).position,1);
  assert.equal(grade(a,word,true).outcomes[1],'skipped');
  assert.equal(retain(b,new Set([1])).outcomes[1],'correct');
});

test('merges CSV alternatives and preserves personal data in a full backup',()=>{
  const raw='Chinese,Pinyin,English\r\n学习,xue2 xi2,"to learn; to study"\r\n学习,xué xí,"to learn; to research"\r\n坏,,bad\r\n';
  const parsed=parseCSV(raw);
  assert.equal(parsed.invalid,1);
  const data={version:1,settings:defaults(),words:[],preferred:{},session:null};
  const summary=importRows(data,parsed.entries,new Map());
  assert.deepEqual(summary,{words:1,readings:1,translations:3,duplicates:1});
  const word=data.words[0];
  word.note='A personal mnemonic';
  data.session=makeSession('my_group',[word.id]);
  data.session.draft='xué';
  data.preferred['personal:'+word.id]='xuéxí';
  const merged=saveWord(data,{chinese:word.chinese,readings:[{pinyin:'xué xí',definitions:['to practise']}],merge:true});
  assert.equal(merged.id,word.id);
  assert.equal(data.words.length,1);
  assert.equal(parseCSV(exportCSV(data.words)).entries[0].definitions.length,4);
  assert.deepEqual(readBackup(writeBackup(data)),data);
  assert.throws(()=>readBackup('{"format":"hanzi-trainer-backup","version":2}'));
});
