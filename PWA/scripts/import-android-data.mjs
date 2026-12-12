// One-time import for the pinned 2.6.2 Android reference. The normal PWA build does not use Android.
import {DatabaseSync} from 'node:sqlite';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
const assets=new URL('../../Android/app/src/main/assets/',import.meta.url);
const data=new URL('../data/',import.meta.url);
await mkdir(new URL('lexicon/details/',data),{recursive:true});
await cp(new URL('lexicon/groups.json',assets),new URL('lexicon/groups.json',data));
await cp(new URL('lexicon/NOTICES.txt',assets),new URL('lexicon/NOTICES.txt',data));
for(const file of ['character-breakdown','stroke-order','licenses'])await cp(new URL(file,assets),new URL(file,data),{recursive:true});
const source=new DatabaseSync(new URL('lexicon/lexicon.sqlite',assets),{readOnly:true});
const index=new DatabaseSync(new URL('lexicon/index.sqlite',data));
index.exec('CREATE TABLE IF NOT EXISTS word(id INTEGER PRIMARY KEY,key TEXT NOT NULL UNIQUE,chinese TEXT,pinyin TEXT,english TEXT);'+
  'CREATE TABLE IF NOT EXISTS membership(group_id TEXT,position INTEGER,word_id INTEGER,PRIMARY KEY(group_id,position));'+
  'CREATE TABLE IF NOT EXISTS search(id INTEGER PRIMARY KEY,han TEXT,marked TEXT,plain TEXT,english TEXT);');
index.exec('BEGIN; DELETE FROM word; DELETE FROM membership; DELETE FROM search;');
const insertWord=index.prepare('INSERT INTO word VALUES(?,?,?,?,?)'),insertSearch=index.prepare('INSERT INTO search VALUES(?,?,?,?,?)');
const insertMembership=index.prepare('INSERT INTO membership VALUES(?,?,?)');
let shard=[],count=0;
for(const {id,key,chinese,pinyin,english,payload} of source.prepare('SELECT * FROM word ORDER BY id').iterate()){
  insertWord.run(id,key,chinese,pinyin,english);
  shard.push(payload);
  count++;
  if(count%1024===0){
    await writeFile(new URL('lexicon/details/'+Math.floor((id-1)/1024)+'.json.gz',data),gzipSync('['+shard.join(',')+']',{level:9}));
    shard=[];
  }
}
if(shard.length)await writeFile(new URL('lexicon/details/'+Math.floor((count-1)/1024)+'.json.gz',data),gzipSync('['+shard.join(',')+']',{level:9}));
for(const r of source.prepare('SELECT * FROM membership').iterate())insertMembership.run(r.group_id,r.position,r.word_id);
for(const r of source.prepare('SELECT * FROM search').iterate())insertSearch.run(r.id,r.han,r.marked,r.plain,r.english);
index.exec('COMMIT; VACUUM;');
source.close();index.close();
console.log('Imported '+count+' dictionary entries into a compact search index and bounded detail shards.');
