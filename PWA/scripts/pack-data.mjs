import {DatabaseSync} from 'node:sqlite';
import {gzipSync} from 'node:zlib';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function packData(dist){
  const lexicon=join(dist,'data/lexicon');
  const searchFile=join(lexicon,'index.sqlite');
  const gzip=bytes=>gzipSync(bytes,{level:6});
  const groups=JSON.parse(await readFile(join(lexicon,'groups.json'),'utf8')).groups;
  const source=new DatabaseSync(searchFile);
  await mkdir(join(lexicon,'groups'),{recursive:true});
  for(const {id,count} of groups){
    // Use the same search columns and ordering as the full dictionary.
    const file=join(lexicon,'groups',id+'.sqlite');
    const words=source.prepare('SELECT w.*,s.han,s.marked,s.plain,s.english AS gloss,m.position FROM membership m JOIN word w ON w.id=m.word_id JOIN search s ON s.id=w.id WHERE m.group_id=? ORDER BY m.position').all(id);
    if(words.length!==count)throw Error('Preset count mismatch: '+id);
    const group=new DatabaseSync(file);
    group.exec('CREATE TABLE word(id INTEGER PRIMARY KEY,key TEXT NOT NULL UNIQUE,chinese TEXT,pinyin TEXT,english TEXT);'+
      'CREATE TABLE membership(group_id TEXT,position INTEGER,word_id INTEGER,PRIMARY KEY(group_id,position));'+
      'CREATE TABLE search(id INTEGER PRIMARY KEY,han TEXT,marked TEXT,plain TEXT,english TEXT);BEGIN;');
    const insertWord=group.prepare('INSERT INTO word VALUES(?,?,?,?,?)');
    const insertSearch=group.prepare('INSERT INTO search VALUES(?,?,?,?,?)');
    const insertMembership=group.prepare('INSERT INTO membership VALUES(?,?,?)');
    for(const word of words){
      insertWord.run(word.id,word.key,word.chinese,word.pinyin,word.english);
      insertSearch.run(word.id,word.han,word.marked,word.plain,word.gloss);
      insertMembership.run(id,word.position,word.id);
    }
    group.exec('COMMIT;');group.close();
    await writeFile(file+'.gz',gzip(await readFile(file)));
    await rm(file);
  }
  source.close();
  await writeFile(searchFile+'.gz',gzip(await readFile(searchFile)));
  await rm(searchFile);

  // The compressed per-character blocks are preserved byte for byte.
  const strokes=join(dist,'data/stroke-order');
  const archivePath=join(strokes,'characters.hanzi');
  const [index,archive]=await Promise.all([readFile(join(strokes,'characters.idx')),readFile(archivePath)]);
  const entries=index.length/12;
  const perPack=256;
  await mkdir(join(strokes,'packs'),{recursive:true});
  for(let first=0;first<entries;first+=perPack){
    const count=Math.min(perPack,entries-first);
    const offsets=Buffer.alloc(count*4), blocks=[];
    let cursor=offsets.length;
    for(let i=0;i<count;i++){
      const slot=(first+i)*12;
      const from=index.readUInt32LE(slot+4),size=index.readUInt32LE(slot+8);
      if(!size||from+size>archive.length)throw Error('Invalid stroke block at index '+(first+i));
      offsets.writeUInt32LE(cursor,i*4);
      blocks.push(archive.subarray(from,from+size));
      cursor+=size;
    }
    await writeFile(join(strokes,'packs',String(first/perPack)+'.hanzi'),Buffer.concat([offsets,...blocks],cursor));
  }
  await rm(archivePath);
}

