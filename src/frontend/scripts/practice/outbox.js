// Retries small metadata-only events in order, scoped to one account and browser tab.
export function createPracticeOutbox({send,storage,identity,now=Date.now,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onChange=()=>{}}){
  const key='ulang.practice.pending.'+identity,ttl=86400000,max=200;
  let queue=[],running=false,error='',warning=storage?'':'Pending history is only in this tab’s memory. Keep this tab open until saved.',saved=0,discardVersion=0;
  try{
    const raw=storage?.getItem(key)??'[]';if(raw.length>1024*1024)throw new Error('Pending history exceeds its storage limit.');
    const stored=JSON.parse(raw);
    if(Array.isArray(stored)&&stored.length<=max)queue=stored.filter(event=>event&&typeof event.path==='string'&&/^practice\/sessions(?:\/[0-9a-f-]+\/(?:attempts|finish))?$/.test(event.path)&&event.body&&typeof event.body==='object'&&event.created>now()-ttl&&event.created<=now());
    if(queue.length!==stored.length)warning='Expired or invalid pending history was removed. It was not saved.';
    // Remove another account's pending metadata rather than submitting it as this account.
    for(let i=(storage?.length??0)-1;i>=0;i--){const old=storage.key(i);if(old.startsWith('ulang.practice.pending.')&&old!==key)storage.removeItem(old);}
  }catch{warning='Pending history could not be recovered.';}
  function state(){return {pending:queue.length,running,error,warning,saved,discardVersion};}
  function persist(){try{storage?.setItem(key,JSON.stringify(queue));}catch{warning='Pending history is only in this tab’s memory. Keep this tab open until saved.';}onChange(state());}
  function enqueue(path,body){
    if(queue.length>=(path.endsWith('/attempts')?max-2:max)){error=queue.length+' history events are pending. Retry or deliberately discard them before continuing.';onChange(state());return false;}
    queue.push({path,body:structuredClone(body),created:now()});persist();if(!error)void flush();return true;
  }
  async function flush(){
    if(running)return;running=true;error='';onChange(state());
    try{
      while(queue.length){
        const event=queue[0];
        if(event.created<=now()-ttl){error='Pending history expired. Discard it explicitly before continuing.';break;}
        let failure;
        for(let attempt=0;attempt<3;attempt++){
          try{await send(event.path,event.body);failure=null;break;}
          catch(caught){failure=caught;if(caught.status&&caught.status<500&&caught.status!==429)break;if(attempt<2)await delay([400,1600][attempt]);}
        }
        if(failure){error=failure.message;break;}
        queue.shift();saved++;persist();
      }
    }finally{running=false;persist();}
  }
  function discard(){if(running)return false;queue=[];discardVersion++;error='';warning='Pending events discarded. They may include events already saved before a connection failed.';persist();return true;}
  persist();return {enqueue,flush,discard,state};
}
