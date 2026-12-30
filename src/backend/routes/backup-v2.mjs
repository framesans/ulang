// Routes validated, authenticated backup pages and resumable recovery commands.
import { ImportError,byteLength } from '../lib/backup-format.mjs';
import { MAX_PART_BYTES } from '../lib/backup-v2.mjs';
import { exportManifest,exportPage } from '../db/backup-export.mjs';
import { activeTransfer,beginTransfer,uploadPart,previewTransfer,confirmTransfer,recoverStep,cancelTransfer,transferStatus } from '../db/backup-transfer.mjs';
import { json } from '../lib/responses.mjs';
const keys={begin:['manifest'],part:['job_id','sequence','previous_hash','entity','rows','hash'],preview:['job_id','final_hash'],confirm:['job_id','token','confirmed'],step:['job_id','cursor'],cancel:['job_id','confirmed']};
export async function backupV2(db,owner,path,body,params=new URLSearchParams()){
  try{
    if(body===undefined){
      if(['manifest','page'].includes(path)){const transfer=await activeTransfer(db,owner);if(transfer&&['restoring','cancelling'].includes(transfer.status))throw new ImportError('Complete or cancel recovery before exporting data.',409);}
      if(path==='manifest')return json(await exportManifest(db,owner,params.get('scope')??'full'));
      if(path==='page')return json(await exportPage(db,owner,params.get('entity'),Number(params.get('revision')),params.get('cursor')??''));
      if(path==='status')return json(await transferStatus(db,owner,params.get('job_id')));
    }else{
      if(!keys[path]||Object.keys(body).some(key=>!keys[path].includes(key))||byteLength(JSON.stringify(body))>MAX_PART_BYTES)throw new ImportError('Unsupported or oversized backup command.');
      if(path!=='begin'&&(typeof body.job_id!=='string'||body.job_id.length>100))throw new ImportError('Invalid transfer ID.');
      if(['confirm','cancel'].includes(path)&&body.confirmed!==true)throw new ImportError('Explicit confirmation is required.');
      if(path==='begin')return json(await beginTransfer(db,owner,body.manifest),201);
      if(path==='part')return json(await uploadPart(db,owner,body));
      if(path==='preview')return json(await previewTransfer(db,owner,body.job_id,body.final_hash));
      if(path==='confirm')return json(await confirmTransfer(db,owner,body.job_id,body.token));
      if(path==='step')return json(await recoverStep(db,owner,body.job_id,body.cursor));
      if(path==='cancel')return json(await cancelTransfer(db,owner,body.job_id));
    }
    return json({error:'Backup route not found.'},404);
  }catch(error){if(error instanceof ImportError)return json({error:error.message,code:'backup_transfer'},error.status);throw error;}
}
