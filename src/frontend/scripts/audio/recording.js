// Records short, temporary microphone clips in memory and releases every track and URL.
export function createRecording({mediaDevices=globalThis.navigator?.mediaDevices,Recorder=globalThis.MediaRecorder,urls=globalThis.URL,onChange=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}={}) {
  let stream=null,recorder=null,url=null,timer=null,generation=0,recording=false;
  function stopTracks() {stream?.getTracks().forEach(track=>track.stop());stream=null;}
  function remove() {if(url) urls.revokeObjectURL(url);url=null;onChange({state:'empty'});}
  function stop() {
    clearTimer(timer);timer=null;
    try { if(recorder?.state==='recording') recorder.stop(); }
    catch { /* Microphone tracks still need to be released if the recorder has failed. */ }
    finally {stopTracks();recording=false;}
  }
  function dispose() {generation++;stop();recorder=null;remove();}
  async function start() {
    dispose();
    if(!mediaDevices?.getUserMedia||!Recorder) {onChange({state:'unavailable',message:'Recording is unavailable. You can still listen and repeat aloud.'});return;}
    const token=generation;
    onChange({state:'requesting',message:'Allow microphone access to record this practice clip.'});
    try {
      const captured=await mediaDevices.getUserMedia({audio:true});
      if(token!==generation) {captured.getTracks().forEach(track=>track.stop());return;}
      stream=captured;
      const mimeType=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type=>Recorder.isTypeSupported?.(type));
      const activeRecorder=new Recorder(stream,mimeType?{mimeType}:undefined);
      recorder=activeRecorder;
      const chunks=[];
      recorder.ondataavailable=event=>{if(token===generation&&event.data.size) chunks.push(event.data);};
      recorder.onstop=()=>{
        if(token!==generation||recorder!==activeRecorder) return;
        stopTracks();clearTimer(timer);recording=false;
        if(chunks.length) {
          url=urls.createObjectURL(new Blob(chunks,{type:activeRecorder.mimeType}));
          onChange({state:'ready',url});
        } else onChange({state:'empty',message:'No audio was captured. Try again.'});
      };
      recorder.onerror=()=>{if(token!==generation)return;dispose();onChange({state:'error',message:'Recording stopped. Please try again.'});};
      recorder.start();recording=true;
      timer=setTimer(stop,30000);
      onChange({state:'recording',message:'Recording · stops after 30 seconds. Nothing is uploaded.'});
    } catch {if(token!==generation)return;stopTracks(); if(token===generation) onChange({state:'error',message:'Microphone access was denied or unavailable. Listen and repeat without recording.'});}
  }
  return {start,stop,remove,dispose,get recording(){return recording;}};
}
