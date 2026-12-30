// Renders the Today dashboard from authenticated aggregates without loading vocabulary.
import { activityChart } from '../components/activity.js';
import { api } from '../api.js';
import { $,announce } from '../utils/dom.js';
import { studyDayQuery } from '../utils/study-day.js';
import { element,link,button } from '../components/elements.js';
export const languageName={de:'German',en:'English',id:'Indonesian'};
export const languagePair=deck=>(languageName[deck.source_lang]??deck.source_lang??'German')+' → '+(languageName[deck.target_lang]??deck.target_lang??'English');
export const dueTime=time=>time?new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short'}).format(time):'';
let timedSeconds=null,version=0;
export function observedTiming(seconds,events) {if(events>=5&&seconds>0) timedSeconds=Math.max(5,Math.min(120,seconds/events));}
export async function renderHome() {
  const request=++version;
  const data=await api('dashboard'+studyDayQuery());
  const root=$('home-page');
  if(request!==version||root.hidden)return;
  root.replaceChildren();
  const hour=new Date().getHours();
  const heading=element('div',undefined,'page-heading');
  heading.append(element('p',new Intl.DateTimeFormat('en',{weekday:'long',month:'long',day:'numeric'}).format(new Date()),'eyebrow'),element('h1','Today'),element('p',hour<12?'Good morning. Ready to learn?':hour<18?'Good afternoon. Ready to learn?':'Good evening. Ready to learn?','intro'));
  root.append(heading);
  if(!data.cards) {
    const empty=element('section',undefined,'panel welcome');
    empty.append(element('p','YOUR FIRST WORDS','eyebrow'),element('h2','Create your vocabulary library'),element('p','Create a deck for a language or topic. Add a few words, then let Ulang bring them back when it’s time.'));
    const actions=element('div',undefined,'actions');
    actions.append(button(data.decks?'Add your first card':'Create your first deck',()=>$(data.decks?'create-menu':'new-deck').click(),'primary'),button('Import vocabulary',()=>$('create-menu').click()),button('Restore a backup',()=>$('data-management').click()));
    const logo=element('img',undefined,'welcome-logo');logo.src='/assets/brand/stacked-u.svg';logo.alt='';logo.width=logo.height=48;
    empty.append(logo,actions,link('Scheduled review (SRS)','/study','text-link'));root.append(empty);announce('');return;
  }
  const grid=element('div',undefined,'home-grid'),today=element('section',undefined,'panel today-panel');
  today.append(element('p','YOUR DAILY SESSION','eyebrow'),element('h2',data.due_count+data.new_count?'A few words, a little progress.':'You’re caught up for now.'));
  const progress=element('div',undefined,'goal-line');
  progress.append(element('strong',String(data.completed)),element('span',' / '+data.preferences.daily_review_goal+' reviews'));

  const bar=element('progress');bar.max=data.preferences.daily_review_goal;bar.value=Math.min(data.completed,bar.max);bar.setAttribute('aria-label','Today’s review goal');
  const stats=element('div',undefined,'today-stats');
  for(const [count,label] of [[data.due_count,'due now'],[data.new_count,'new available'],[data.later_count,'later today']]) {
    const stat=element('div');stat.append(element('strong',String(count)),element('span',label));stats.append(stat);
  }
  today.append(stats);
  const available=data.due_count+data.new_count;
  today.append(link(available?(data.completed?'Continue learning':'Start daily session')+' · '+available:'Practice now',available?'/study':'/practice','link primary learning-action'));
  if(available) today.append(element('p','About '+Math.max(1,Math.ceil(available*(timedSeconds??20)/60))+' min · '+(timedSeconds?'estimate based on this tab’s review pace':'estimate at 20 seconds per card'),'caption'));
  today.append(progress,bar,link('Scheduled review (SRS)','/study','text-link'));
  if(data.next_scheduled_at)today.append(element('p','Next scheduled review: '+dueTime(data.next_scheduled_at),'caption'));
  if(data.next_new_at)today.append(element('p','New-card allowance resets '+dueTime(data.next_new_at),'caption'));
  if(!available&&!data.next_scheduled_at&&!data.next_new_at)today.append(element('p','You’re caught up for now.','caption'));
  const help=element('details',undefined,'details-note');help.append(element('summary','About your daily session'),element('p','New cards share one daily allowance across your decks. Your review goal is a guide, never a limit.','small muted'));today.append(help);
  const quick=element('section',undefined,'quick-panel');quick.append(element('h2','Make room for practice'),element('p','Build a skill without changing your schedule.','section-copy'));
  const quickLinks=element('div',undefined,'quick-practice');
  for(const [name,path] of [['Difficult words · '+(data.difficult_count??0),'?mode=flashcards&difficult=true'],['Reverse recall','?mode=reverse'],['Listening','?mode=listening'],['Typing','?mode=typing'],['Artikel Trainer','?mode=articles']]) quickLinks.append(link(name,'/practice'+path,'practice-shortcut'));
  quick.append(quickLinks,link('Explore all nine modes →','/practice','text-link'));grid.append(today,quick);root.append(grid);
  const recent=element('section',undefined,'section-block'),barTitle=element('div',undefined,'bar');
  barTitle.append(element('h2','Your recent decks'),link('All decks →','/decks','text-link'));recent.append(barTitle);
  const list=element('ul',undefined,'recent-decks');
  for(const deck of data.recent_decks) {
    const row=element('li',undefined,'recent-deck'),copy=element('div');
    copy.append(link(deck.name,'/decks?deck='+encodeURIComponent(deck.id),'deck-name'),element('p',languagePair(deck)+' · '+deck.card_count+' cards','small'),element('span',deck.due_count+' due · '+deck.new_count+' new','due-badge'));
    row.append(copy,link('SRS review','/study?deck='+encodeURIComponent(deck.id),'button-link'));list.append(row);
  }
  recent.append(list,element('p','Recent scheduled activity; alphabetical order when a deck has no review history.','caption'));root.append(recent);
  const supporting=element('div',undefined,'insights-grid');
  const activity=element('section',undefined,'activity-panel');
  const reviews=(data.activity??[]).reduce((sum,day)=>sum+day.count,0);
  activity.append(element('h2','Your week in words'),element('p',reviews?reviews+' scheduled review events over the last seven learning days.':'No reviews yet. Your first session will start the story.','section-copy'),activityChart(data.activity??[],data.time_zone),link('View insights →','/insights','text-link'));
  const forecast=element('details',undefined,'activity-panel');forecast.append(element('summary','Upcoming review forecast'),element('p','Existing due dates, not a prediction. Overdue cards are included in “due now” above.','section-copy'),activityChart(data.forecast,data.time_zone,{forecast:true}));
  supporting.append(activity,forecast);root.append(supporting);announce('');
}
