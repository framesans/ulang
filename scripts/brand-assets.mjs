// Rebuilds checked-in PNG branding from the original SVG using macOS built-in tools.
import { readFile,writeFile,mkdtemp,rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const assets=join(root,'src/frontend/assets/brand');
const temp=await mkdtemp(join(tmpdir(),'ulang-brand-'));
try {
  const source=await readFile(join(assets,'stacked-u.svg'),'utf8');
  const art=source.slice(source.indexOf('<path'),source.lastIndexOf('</svg>'));
  const app=`<!-- Derived from Stacked U, with a maskable safe area. -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#F7F6F0" d="M0 0h100v100H0z"/><g transform="translate(22 22) scale(.875)">${art}</g></svg>`;
  const appFile=join(temp,'app.svg');await writeFile(appFile,app);
  for(const [name,input,width,height] of [
    ['favicon-16.png',join(assets,'stacked-u.svg'),16,16],['favicon-32.png',join(assets,'stacked-u.svg'),32,32],
    ['apple-touch-icon.png',appFile,180,180],['app-192.png',appFile,192,192],['app-512.png',appFile,512,512],
    ['maskable-512.png',appFile,512,512],['cloudflare-login.png',join(assets,'wordmark.svg'),896,272],
  ]) {
    const result=spawnSync('/usr/bin/swift',[join(root,'scripts/render-svg.swift'),input,join(assets,name),String(width),String(height)],{env:{...process.env,CLANG_MODULE_CACHE_PATH:join(temp,'cache')},stdio:'inherit'});
    if(result.status!==0)throw new Error('PNG rendering failed: '+name);
  }
} finally {await rm(temp,{recursive:true,force:true});}
