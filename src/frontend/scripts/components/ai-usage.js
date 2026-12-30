// Displays real server usage metadata without inventing billed prices or saved-card attribution.
import {api} from '../api.js';
import {element,button} from './elements.js';
export function aiUsagePanel(){
  const panel=element('section',undefined,'panel'),content=element('div');panel.append(element('h2','AI Usage'),element('p','Last 30 days. OpenAI generation only; local speech and practice analytics do not use these API requests.','section-copy'),content);
  async function load(){
    content.replaceChildren(element('p','Loading usage…'));
    try{const usage=await api('ai/usage');
      content.replaceChildren(element('p',usage.operations+' generation operations · '+usage.upstream_requests+' dispatched upstream requests'),element('p',usage.accepted_cards+' cards accepted into previews · '+usage.partial_results+' partial results · '+usage.failures+' failures/interrupted operations'),element('p','Reported tokens: '+usage.input_tokens+' input · '+usage.output_tokens+' output (usage available for '+usage.usage_reports+' of '+usage.upstream_requests+' requests).'),element('p','Token counts are not billed cost. Saved generated cards are not attributed; edited previews may be saved or discarded.','small'));
      if(!usage.operations)content.append(element('p','No AI generation operations recorded yet.'));
      for(const row of usage.recent){const item=element('p',new Date(row.started_at).toLocaleString()+' · '+row.mode+' / '+row.quality+' · '+row.status+' · '+row.accepted_count+'/'+row.requested_count+' accepted · '+row.upstream_requests+' requests','small');content.append(item);}
    }catch(error){content.replaceChildren(element('p',error.message,'error'));}
  }
  panel.append(button('Refresh AI usage',()=>void load()));void load();return panel;
}
