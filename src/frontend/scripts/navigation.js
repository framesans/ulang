// Keeps application navigation, direct URLs, and browser history in sync.
import { announce } from './utils/dom.js';
let render,canLeave=()=>true,current;
export function routeLocation() {
  const [hashPath,hashQuery]=location.hash.slice(1).split('?');
  const params=new URLSearchParams(location.search||hashQuery);
  let page=(['home','deck','decks','study','practice','settings','insights'].includes(hashPath)?hashPath:location.pathname.slice(1)||'home');
  if(page==='deck')page='decks';
  if(page==='home'&&params.has('deck')) page='decks';
  return {page,deck:params.get('deck'),mode:params.get('mode'),globalOnly:params.get('scope')==='all',difficult:params.get('difficult')==='true'};
}
export async function navigate(href,{replace=false}={}) {
  if(!canLeave()) {announce('Finish the current answer or use Exit practice. Retry saving any pending history before leaving.');return false;}
  const next=new URL(href,location.href);
  history[replace?'replaceState':'pushState'](null,'',next.pathname+next.search+next.hash);
  current=location.href;await render(routeLocation());return true;
}
export function connectNavigation(handler,guard) {
  render=handler;canLeave=guard;current=location.href;
  document.addEventListener('click',event=>{
    const anchor=event.target.closest('a[data-route]');
    if(!anchor||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0) return;
    event.preventDefault();void navigate(anchor.href);
  });
  window.addEventListener('popstate',()=>{
    if(!canLeave()) {history.pushState(null,'',current);announce('Retry the pending learning history before leaving.');return;}
    current=location.href;void render(routeLocation());
  });
  window.addEventListener('beforeunload',event=>{if(!canLeave()){event.preventDefault();event.returnValue='';}});
  return render(routeLocation());
}
