// Downloads bounded JSON Lines backups and resumes staged recovery from a selected file.
import { api } from '../api.js';
const maxBytes=128*1024*1024,maxLine=256*1024,maxParts=5000;
const size=text=>new TextEncoder().encode(text).length;
export async function checksum(text){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(value=>value.toString(16).padStart(2,'0')).join('');}
function saveFile(parts,name){
  const url=URL.createObjectURL(new Blob(parts,{type:'application/x-ndjson'})),link=document.createElement('a');
  link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function downloadBackup(scope,notify=()=>{}){
  const {manifest,revision}=await api('data/v2/manifest?scope='+scope);
  const parts=[];let bytes=0,sequence=0,chain=await checksum(JSON.stringify(manifest));
  function append(value){const line=JSON.stringify(value)+'\n';bytes+=size(line);if(bytes>maxBytes)throw new Error('Backup exceeds 128 MiB. Export learning history and clear old practice records first.');parts.push(line);}
  append(manifest);
  for(const [entity,count] of Object.entries(manifest.counts)){
    if(!count)continue;let cursor='',seen=0;
    do{
      const page=await api('data/v2/page?'+new URLSearchParams({entity,revision,cursor}));
      if(page.rows.length){
        if(sequence>=maxParts)throw new Error('Backup exceeds 5000 pages.');
        const hash=await checksum(chain+'\n'+JSON.stringify({entity,rows:page.rows}));
        append({sequence,previous_hash:chain,entity,rows:page.rows,hash});chain=hash;sequence++;seen+=page.rows.length;
      }
      cursor=page.next_cursor;notify('Exporting '+entity+': '+seen+' / '+count);
    }while(cursor);
    if(seen!==count)throw new Error('Export counts changed. Start again.');
  }
  const latest=await api('data/v2/manifest?scope='+scope);if(latest.revision!==revision)throw new Error('Data changed during export. Start again.');
  append({end:true,parts:sequence,hash:chain});
  saveFile(parts,'ulang-'+scope+'-'+new Date().toISOString().slice(0,10)+'.jsonl');
}
export async function* backupLines(file){
  if(file.size>maxBytes)throw new Error('Choose a backup no larger than 128 MiB.');
  const reader=file.stream().getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let buffer='',lines=0;
  try{
    for(;;){
      const {done,value}=await reader.read();buffer+=done?decoder.decode():decoder.decode(value,{stream:true});
      let newline;
      while((newline=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);if(size(line)>maxLine||++lines>maxParts+2)throw new Error('Backup has an oversized line or too many pages.');if(!line.trim())throw new Error('Unexpected empty backup line.');yield JSON.parse(line);}
      if(size(buffer)>maxLine)throw new Error('Backup line exceeds 256 KiB.');
      if(done)break;
    }
    if(buffer.trim()){if(++lines>maxParts+2)throw new Error('Too many pages.');yield JSON.parse(buffer);}
  }finally{await reader.cancel();reader.releaseLock();}
}
export async function previewBackup(file,notify=()=>{}){
  let job=(await api('data/v2/status')).job,manifest,chain,sequence=0,ended=false;
  for await(const part of backupLines(file)){
    if(!manifest){
      manifest=part;if(manifest.app!=='ulang'||manifest.version!==2||manifest.scope!=='full')throw new Error('Choose a full Ulang v2 backup.');
      if(job){if(!['uploading','ready'].includes(job.status)||JSON.stringify(job.manifest)!==JSON.stringify(manifest))throw new Error('Cancel the current transfer before choosing another backup.');}
      else job=await api('data/v2/begin',{manifest});
      chain=await checksum(JSON.stringify(manifest));continue;
    }
    if(ended)throw new Error('Unexpected data after the backup footer.');
    if(part.end===true){if(Object.keys(part).sort().join(',')!=='end,hash,parts'||part.parts!==sequence||part.hash!==chain)throw new Error('Backup footer does not match its pages.');ended=true;continue;}
    if(Object.keys(part).sort().join(',')!=='entity,hash,previous_hash,rows,sequence'||part.sequence!==sequence||part.previous_hash!==chain||part.hash!==await checksum(chain+'\n'+JSON.stringify({entity:part.entity,rows:part.rows})))throw new Error('Backup page integrity check failed.');
    if(sequence>=job.sequence)job=await api('data/v2/part',{job_id:job.id,...part});
    chain=part.hash;sequence++;notify('Uploading backup page '+sequence+'. You can reselect this file to resume after a connection failure.');
  }
  if(!ended||!job||sequence!==job.sequence||chain!==job.chain)throw new Error('Backup is incomplete.');
  return api('data/v2/preview',{job_id:job.id,final_hash:chain});
}
export async function runRecovery(job,notify=()=>{},shouldPause=()=>false){
  while(['restoring','cancelling'].includes(job.status)){
    if(shouldPause())return job;
    notify((job.status==='cancelling'?'Removing partial recovery':'Recovering backup')+' · step '+job.cursor);
    job=await api('data/v2/step',{job_id:job.id,cursor:job.cursor});
  }
  return job;
}
