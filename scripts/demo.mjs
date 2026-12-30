// Starts an isolated, loopback-only demo with synthetic vocabulary and no real configuration.
import { mkdtemp,cp,mkdir,readFile,readdir,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
const root=fileURLToPath(new URL('../',import.meta.url));
const directory=await mkdtemp(join(tmpdir(),'recall-v12-demo-'));
for(const name of ['src','scripts','drizzle','dev.mjs','build.mjs'])await cp(join(root,name),join(directory,name),{recursive:true});
await mkdir(join(directory,'.openai'));await writeFile(join(directory,'.openai/hosting.json'),'{}');
await mkdir(join(directory,'.local'));
const db=new DatabaseSync(join(directory,'.local/recall.sqlite'));
const migrations=(await readdir(join(directory,'drizzle'))).filter(name=>name.endsWith('.sql')).sort();
for(const name of migrations)db.exec(await readFile(join(directory,'drizzle',name),'utf8'));
db.exec('PRAGMA user_version='+migrations.length);
const pairs=[['Everyday German','de','en'],['At the café','de','en'],['University life','de','en'],['Work & applications','de','en'],['Long words & expressions','de','en'],['English to Indonesian','en','id'],['Indonesian essentials','id','en']];
const words=[['die Rechnung','the bill','Kann ich bitte die Rechnung haben?','May I have the bill, please?'],['der Termin','appointment','Ich möchte einen Termin vereinbaren.','I would like to make an appointment.'],['das Gespräch','conversation','Das Gespräch beginnt um neun Uhr.','The conversation starts at nine.'],['aufstehen','get up','Ich muss früh aufstehen.','I have to get up early.'],['die Bewerbung','application','Ich schreibe die Bewerbung heute.','I am writing the application today.'],['sich freuen auf','look forward to','Ich freue mich auf das Wochenende.','I am looking forward to the weekend.'],['die Krankenversicherung','health insurance','Die Krankenversicherung ist wichtig.','Health insurance is important.'],['schön','beautiful','Heute ist es schön.','It is beautiful today.'],['Masse','mass','Die Masse beträgt ein Kilogramm.','The mass is one kilogram.'],['die Straße','street','Die Straße ist sehr lang.','The street is very long.'],['Guten Morgen','good morning','Sie sagt: Guten Morgen!','She says: good morning!'],['die Speisekarte','menu','Kann ich bitte die Speisekarte haben?','May I have the menu?'],['ging','went','Er ging nach Hause.','He went home.'],['Donaudampfschifffahrtsgesellschaft','Danube steamship company','',''],['in Betracht ziehen','consider','Wir müssen das in Betracht ziehen.','We have to consider that.'],['das Mädchen','girl','','']];
const now=Date.now();
for(const [d,[name,source,target]] of pairs.entries()) {
 db.prepare('INSERT INTO decks(id,owner,name,source_lang,target_lang) VALUES (?,?,?,?,?)').run('demo-'+d,'demo-user',name,source,target);
 for(let i=0;i<16;i++) {
  const id='demo-'+d+'-'+i;
  let [front,back,example,translation]=words[i];
  if(d===5) [front,back,example,translation]=['Good morning '+i,'Selamat pagi '+i,'Good morning, everyone.','Selamat pagi semuanya.'];
  if(d===6) [front,back,example,translation]=['Terima kasih '+i,'Thank you '+i,'Terima kasih atas bantuan Anda.','Thank you for your help.'];
  const due=i<3?now-86400000*(i+1):i===3?now+600000:i<8?now+(i-3)*86400000:null;
  db.prepare('INSERT INTO cards(id,deck_id,front,back,example,example_translation,note,created_at,due_at,interval_days,reps,last_reviewed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id,'demo-'+d,front,back,example,i%5?translation:'',i%3?'':'Synthetic demo vocabulary.',now-100000000+i,due,due===null?0:3,due===null?0:1,due===null?null:now-86400000);
  if(due!==null)db.prepare('INSERT INTO review_log VALUES (?,?,?,?,?,?,?,?)').run('demo-review-'+id,id,'demo-'+d,i===0?'again':i===1?'hard':'good',now-86400000,0,3,2.5);
 }
}
db.close();
const port=process.env.RECALL_DEMO_PORT??'18872';
console.log('Synthetic demo only:',directory);
const child=spawn(process.execPath,[join(directory,'dev.mjs')],{cwd:directory,stdio:'inherit',env:{PATH:process.env.PATH,DEV_AUTH_USER:'demo-user',RECALL_PORT:port}});
let closing=false;
async function close(){if(closing)return;closing=true;child.kill('SIGTERM');}
process.on('SIGINT',close);process.on('SIGTERM',close);
child.on('exit',async code=>{await rm(directory,{recursive:true,force:true});process.exitCode=code??0;});
