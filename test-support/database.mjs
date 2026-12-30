// Creates disposable SQLite databases with the same migrations and batch semantics as local development.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { createWorker } from '../src/backend/worker.mjs';
export const migrations=readdirSync(new URL('../drizzle/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort();
export function fixture(t,{version=migrations.length,bindings={}}={}){
  const sqlite=new DatabaseSync(':memory:');t.after(()=>sqlite.close());
  for(const name of migrations.slice(0,version))sqlite.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
  const DB={prepare(sql){return {bind(...args){const stmt=sqlite.prepare(sql);return {all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}};},batch(statements){sqlite.exec('BEGIN IMMEDIATE');try{const result=statements.map(stmt=>stmt.all());sqlite.exec('COMMIT');return result;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
  const worker=createWorker(new Map(),{allowDevAuth:true}),origin='https://ulang.test';
  async function request(path,body,owner='owner',headers={}){return worker.fetch(new Request(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...headers},body:body===undefined?undefined:JSON.stringify(body)}),{DB,DEV_AUTH_USER:owner,...bindings});}
  async function send(path,body,owner='owner',headers={}){const response=await request(path,body,owner,headers);return {status:response.status,data:await response.json()};}
  function seed(){sqlite.exec("INSERT INTO decks(id,owner,name,source_lang,target_lang) VALUES ('deck','owner','German','de','en'),('other-deck','other','Private','de','en'),('second','owner','Second','de','en'); INSERT INTO cards(id,deck_id,front,back,example,example_translation,created_at) VALUES ('card','deck','die Rechnung','the bill','Die Rechnung bitte.','The bill, please.',1),('private','other-deck','secret','secret','secret','secret',1);");}
  return {sqlite,DB,send,request,seed};
}
