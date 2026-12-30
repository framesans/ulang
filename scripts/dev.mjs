// Watches source files and restarts one loopback server without touching its SQLite data.
import { watchSources } from './source-watch.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
let child, timer, restarting=false, dirty=false, stopping=false;

function launch() {
  const running=spawn(process.execPath,[fileURLToPath(new URL('./dev-server.mjs',import.meta.url))],{cwd:root,env:process.env,stdio:'inherit'});
  child=running;
  running.once('exit',(code,signal)=>{
    if(child===running)child=null;
    if(!stopping&&!restarting&&(code||signal))console.error('Ulang server stopped. Fix the source or port conflict, then save a source file to retry.');
  });
  running.once('error',()=>console.error('Ulang could not start the local Node server.'));
}
async function stopChild() {
  const running=child;
  if(!running||running.exitCode!==null||running.signalCode!==null)return;
  await new Promise(resolve=>{
    const timeout=setTimeout(()=>running.kill('SIGKILL'),5000);
    running.once('exit',()=>{clearTimeout(timeout);resolve();});
    running.kill('SIGTERM');
  });
}
async function restart() {
  if(stopping)return;
  if(restarting){dirty=true;return;}
  restarting=true;
  try {
    await stopChild();
    if(!stopping){console.log('Ulang: rebuilding changed source. Refresh the browser when your work is saved.');launch();}
  } finally {
    restarting=false;
    if(dirty&&!stopping){dirty=false;clearTimeout(timer);timer=setTimeout(restart,250);}
  }
}
function changed(){if(stopping)return;clearTimeout(timer);timer=setTimeout(restart,250);}
const stopWatching=await watchSources(root,changed);
async function stop(){if(stopping)return;stopping=true;clearTimeout(timer);stopWatching();await stopChild();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
launch();
