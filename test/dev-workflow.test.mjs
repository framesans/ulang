// Checks real build output, authenticated assets and bounded source watching in temporary projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,cp,mkdir,readFile,writeFile,readdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL,fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sourceStamp,watchSources } from '../scripts/source-watch.mjs';
import { appVersion } from '../src/shared/version.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
async function temporary(t){const dir=await mkdtemp(join(tmpdir(),'ulang-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}

test('build embeds every frontend asset with compatible routes, MIME types and fail-closed auth',async t=>{
  const dir=await temporary(t);
  for(const name of ['src','scripts','drizzle','build.mjs'])await cp(join(root,name),join(dir,name),{recursive:true});
  await mkdir(join(dir,'.openai'));await writeFile(join(dir,'.openai/hosting.json'),'{}');
  const build=()=>{const result=spawnSync(process.execPath,['build.mjs'],{cwd:dir,env:{PATH:process.env.PATH},encoding:'utf8'});assert.equal(result.status,0,result.stderr);};
  build();
  const entry=join(dir,'dist/server/index.js'),{assets,default:production}=await import(pathToFileURL(entry));
  const {createWorker}=await import(pathToFileURL(join(dir,'dist/server/backend/worker.mjs')));
  const local=createWorker(assets,{allowDevAuth:true});
  async function checkFiles(directory,prefix=''){
    for(const file of await readdir(directory,{withFileTypes:true})) {
      const path=join(directory,file.name),url=prefix+'/'+encodeURIComponent(file.name);
      if(file.isDirectory())await checkFiles(path,url);
      else assert.equal(assets.get(url),(await readFile(path)).toString('base64'),url);
    }
  }
  await checkFiles(join(dir,'src/frontend'));
  for(const [path,type] of [['/','text/html'],['/decks','text/html'],['/study','text/html'],['/practice','text/html'],['/settings','text/html'],['/insights','text/html'],['/assets/brand/icon.svg','image/svg+xml'],['/assets/brand/apple-touch-icon.png','image/png'],['/manifest.webmanifest','application/manifest+json'],['/build-info.json','application/json'],['/shared/version.mjs','text/javascript']]) {
    const request=new Request('https://ulang.test'+path),response=await local.fetch(request,{DEV_AUTH_USER:'synthetic'});
    assert.equal(response.status,200,path);assert.ok(response.headers.get('Content-Type').startsWith(type),path);
    assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
    const denied=await production.fetch(request,{DEV_AUTH_USER:'must-not-work'});assert.equal(denied.status,401,path);
  }
  const info=JSON.parse(Buffer.from(assets.get('/build-info.json'),'base64'));
  assert.equal(info.version,appVersion);assert.equal(info.development,false);assert.match(info.build,/^[a-f0-9]{12}$/);
  const first=await readFile(entry,'utf8');build();assert.equal(await readFile(entry,'utf8'),first,'unchanged source has a stable build ID');
  await writeFile(join(dir,'src/frontend/build-check.txt'),'new asset');build();assert.notEqual(await readFile(entry,'utf8'),first);
  const manifest=JSON.parse(await readFile(join(dir,'src/frontend/manifest.webmanifest'),'utf8'));
  for(const icon of manifest.icons){const bytes=Buffer.from(assets.get(icon.src),'base64');assert.equal(bytes.readUInt32BE(16),Number(icon.sizes.split('x')[0]));assert.equal(bytes.readUInt32BE(20),Number(icon.sizes.split('x')[1]));}
  for(const name of ['backend/worker.mjs','index.js'])assert.doesNotMatch(await readFile(join(dir,'dist/server',name),'utf8'),/node:sqlite|allowDevAuth: true/);
});

test('source watcher detects additions, edits and removals, but ignores database/build/secret paths',async t=>{
  const dir=await temporary(t);
  for(const name of ['src','scripts','drizzle','dist','.local'])await mkdir(join(dir,name));
  const initial=await sourceStamp(dir);
  for(const name of ['dist/generated.js','.local/recall.sqlite','.dev.vars'])await writeFile(join(dir,name),'synthetic sentinel');
  assert.equal(await sourceStamp(dir),initial);
  await writeFile(join(dir,'src/card.js'),'first');const added=await sourceStamp(dir);assert.notEqual(added,initial);
  await writeFile(join(dir,'src/card.js'),'second');assert.notEqual(await sourceStamp(dir),added);
  await rm(join(dir,'src/card.js'));assert.equal(await sourceStamp(dir),initial);
  let changed;
  const detected=new Promise(resolve=>{changed=resolve;});
  const stop=await watchSources(dir,changed,{interval:20});t.after(stop);
  await writeFile(join(dir,'src/backend.mjs'),'// synthetic');
  let timeout;
  try {await Promise.race([detected,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Source watcher did not detect a new backend file.')),1500);})]);}
  finally {clearTimeout(timeout);stop();}
});
