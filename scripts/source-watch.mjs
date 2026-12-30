// Polls only application sources, avoiding OS watcher limits and generated-file loops.
import { readdir,stat } from 'node:fs/promises';
import { join } from 'node:path';
export async function sourceStamp(root) {
  const files=[];
  async function visit(path) {
    try {
      const info=await stat(path);
      if(info.isDirectory()) {
        for(const entry of (await readdir(path)).sort())await visit(join(path,entry));
      } else files.push([path,info.size,info.mtimeMs,info.ctimeMs]);
    } catch(error) {if(error.code!=='ENOENT')throw error;}
  }
  for(const name of ['src','scripts','drizzle','dev.mjs','build.mjs'])await visit(join(root,name));
  return JSON.stringify(files);
}
export async function watchSources(root,onChange,{interval=750}={}) {
  let previous=await sourceStamp(root),checking=false,stopped=false;
  const timer=setInterval(async()=>{
    if(checking||stopped)return;
    checking=true;
    try {
      const next=await sourceStamp(root);
      if(next!==previous&&!stopped){previous=next;onChange();}
    } catch {console.warn('Ulang: source scan failed; will retry.');}
    finally {checking=false;}
  },interval);
  return ()=>{stopped=true;clearInterval(timer);};
}
