// Offers a manual refresh after local rebuilds; never reloads an active session automatically.
import { readBuildInfo } from '../api.js';
export function connectBuildUpdates(canRefresh) {
  let original,checking=false;
  const notice=document.getElementById('build-update'),button=document.getElementById('reload-build');
  button.onclick=()=>{if(canRefresh())location.reload();};
  async function check() {
    button.disabled=!canRefresh();
    if(checking||document.hidden)return;
    checking=true;
    try {
      const info=await readBuildInfo();
      if(!original){original=info;if(!info.development){clearInterval(timer);return;}}
      if(info.build!==original.build)notice.hidden=false;
    } catch { /* A restart or expired login must not erase the current page. */ }
    finally {checking=false;}
  }
  const timer=setInterval(check,5000);
  void check();
  return ()=>clearInterval(timer);
}
