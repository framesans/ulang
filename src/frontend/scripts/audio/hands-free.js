// Coordinates speech completion and cancellable pauses for unscheduled listening.
export function createHandsFree({audio,setTimer=setTimeout,clearTimer=clearTimeout,onChange=()=>{},onCardComplete=()=>{}}) {
  let cards=[],options={},index=0,running=false,token=0,timer=null,wake=null;
  function cancel() {
    token++;running=false;audio.stop();clearTimer(timer);timer=null;
    if(wake) {wake();wake=null;}
  }
  function pause() {if(!cards.length||index>=cards.length)return;cancel();onChange({state:'paused',index});}
  function wait(ms) {
    const current=token;
    return new Promise(resolve=>{wake=resolve;timer=setTimer(()=>{if(current!==token)return;wake=null;timer=null;resolve();},ms);});
  }
  async function run() {
    cancel();running=true;const current=token;
    while(running&&current===token&&index<cards.length) {
      const card=cards[index];onChange({state:'playing',index,card});
      const parts=[];
      if(options.vocabulary!==false) parts.push([card.front,card.source_lang,options.pause??3]);
      if(options.translation!==false&&card.back) parts.push([card.back,card.target_lang,1]);
      if(options.example!==false&&card.example) parts.push([card.example,card.source_lang,2]);
      for(let repeat=0;repeat<(options.repeat??1);repeat++) for(const [text,language,seconds] of parts) {
        const result=await audio.speak(text,language,{speed:options.speed,preferred:options.voices?.[language]});
        if(current!==token) return;
        if(result.status!=='ended') {cancel();onChange({state:'paused',index,message:result.message??'Playback stopped. Resume when ready.'});return;}
        await wait(seconds*1000);
        if(current!==token) return;
      }
      if(!parts.length) {cancel();onChange({state:'paused',index,message:'Enable at least one playback field.'});return;}
      if(onCardComplete(card,index)===false){cancel();onChange({state:'paused',index,message:'History queue is full. Retry saving, then Resume.'});return;}
      index++;
    }
    if(current===token) {running=false;onChange({state:'complete',index});}
  }
  return {
    start(items,settings={}){cancel();cards=items;options=settings;index=0;void run();},
    pause,resume(){if(cards.length&&index<cards.length) void run();},
    previous(){if(!cards.length)return;cancel();index=Math.max(0,index-1);onChange({state:'paused',index});},
    next(){if(!cards.length)return;cancel();index=Math.min(cards.length-1,index+1);onChange({state:'paused',index});},
    replay(){if(cards.length) void run();},
    stop(){cancel();index=0;onChange({state:'stopped',index});},
    dispose(){cancel();cards=[];},get position(){return index;},
  };
}
