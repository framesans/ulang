// Displays real dated review counts with readable numbers, including zero-activity days.
import { element } from './elements.js';
export function activityChart(days,timeZone,{forecast=false}={}) {
  const list=element('ol',undefined,'forecast');
  list.setAttribute('aria-label',forecast?'Upcoming scheduled cards by day':'Completed scheduled review events by day');
  const max=Math.max(1,...days.map(day=>day.count));
  for(const day of days) {
    const date=new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric',timeZone}).format(day.start);
    const row=element('li'),bar=element('div',undefined,'forecast-column');
    row.setAttribute('aria-label',date+': '+day.count+(forecast?' scheduled cards':' reviews'));
    bar.style.setProperty('--fill',(day.count?Math.max(3,day.count/max*100):0)+'%');bar.setAttribute('aria-hidden','true');
    row.append(element('span',String(day.count),'forecast-count'),bar,element('span',new Intl.DateTimeFormat('en',{weekday:'short',timeZone}).format(day.start),'small'));list.append(row);
  }
  return list;
}
