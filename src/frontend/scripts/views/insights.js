// Shows the last seven learning days from actual review events, without proficiency claims.
import { api } from '../api.js';
import { $,announce } from '../utils/dom.js';
import { studyDayQuery } from '../utils/study-day.js';
import { element,link } from '../components/elements.js';
import { activityChart } from '../components/activity.js';
let version=0;
export async function renderInsights() {
  const current=++version,data=await api('dashboard'+studyDayQuery()),root=$('insights-page');
  if(current!==version||root.hidden)return;
  const days=data.activity??[],total=days.reduce((sum,day)=>sum+day.count,0),active=days.filter(day=>day.count>0).length;
  root.replaceChildren(element('h1','Insights'),element('p','A little practice, made visible.','intro'));
  const activity=element('section',undefined,'panel');
  activity.append(element('p','LAST SEVEN LEARNING DAYS','eyebrow'),element('h2','Your review rhythm'));
  const summary=element('div',undefined,'activity-summary');
  for(const [value,label] of [[total,'review events'],[active,'days with reviews'],[data.completed,'reviews today']]) {
    const item=element('div');item.append(element('strong',String(value)),element('span',label));summary.append(item);
  }
  activity.append(summary,activityChart(days,data.time_zone));
  if(!total)activity.append(element('p','Your first review will appear here. Free practice stays separate from your scheduled history.','section-copy'),link('Start scheduled review','/study','link primary'));
  const ratings=element('section',undefined,'section-block');ratings.append(element('h2','How your reviews felt'),element('p','Your own recall ratings during these seven days. These are not proficiency scores.','section-copy'));
  const list=element('ul',undefined,'rating-breakdown');
  for(const rating of ['again','hard','good','easy']) {
    const item=element('li');item.dataset.rating=rating;
    item.append(element('strong',String(days.reduce((sum,day)=>sum+(day[rating]??0),0))),element('span',rating[0].toUpperCase()+rating.slice(1)));list.append(item);
  }
  ratings.append(list);
  const next=element('section',undefined,'activity-panel');next.append(element('h2','What comes next'),element('p','Existing due dates for the next seven days. Overdue cards are included in Today’s due count.','section-copy'),activityChart(data.forecast,data.time_zone,{forecast:true}),link('Scheduled review (SRS)','/study','text-link'));
  root.append(activity,ratings,next,element('p','Learning timezone: '+data.time_zone+'. Repeated reviews count as separate events. Undo and deleted cards remove their events. Practice attempts are not stored.','caption'));
  announce('');
}
