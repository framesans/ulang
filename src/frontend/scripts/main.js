// Connects responsive navigation, private summaries, and the existing editing dialogs.
import { connectPracticeHistory,hasPendingPractice,practiceSaveStatus } from './practice/tracking.js';
import { api,connectSession } from './api.js';
import { connectConfirmations } from './dialogs/confirmation.js';
import { connectCancelButtons } from './dialogs/forms.js';
import { connectDataManagement } from './dialogs/data-management.js';
import { connectImport } from './dialogs/import-cards.js';
import { library } from './library-state.js';
import { $,announce } from './utils/dom.js';
import { studyTimezone } from './utils/study-day.js';
import { connectCards,cancelCardsLoad } from './views/cards.js';
import { connectDecks,renderDecks,showDecks,refreshDecks } from './views/decks.js';
import { connectStudy,startStudy,leaveStudy,hasPendingReview } from './views/study.js';
import { renderInsights } from './views/insights.js';
import { connectBuildUpdates } from './utils/build-updates.js';
import { renderHome } from './views/home.js';
import { renderSettings,leaveSettings } from './views/settings.js';
import { renderPractice,leavePractice,pausePractice } from './views/practice.js';
import { connectNavigation,navigate,routeLocation } from './navigation.js';
import { applyAppearance } from './utils/device-settings.js';
import { speech } from './audio/speech.js';
import { icon } from './components/elements.js';
let routeVersion=0;
async function render(route) {
  const version=++routeVersion;
  speech().stop();leaveStudy();leavePractice();leaveSettings();cancelCardsLoad();
  for(const id of ['home-page','library','library-heading','study-heading','study-page','practice-page','settings-page','insights-page'])$(id).hidden=true;
  document.body.classList.toggle('focused-session',route.page==='study');
  const selectedNavigation=route.page==='study'?(route.deck?'decks':'home'):route.page;
  document.querySelectorAll('[data-nav]').forEach(item=>item.setAttribute('aria-current',item.dataset.nav===selectedNavigation?'page':'false'));
  document.title=({home:'Today',decks:'Decks',study:'Study',practice:'Practice',settings:'Settings',insights:'Insights'}[route.page]??'Today')+' — Ulang';
  $('retry').hidden=true;announce('Loading…');
  try {
    await connectSession();
    connectPracticeHistory();
    const prefs=await api('preferences');
    if(!prefs.initialized) await api('preferences/initialize',{time_zone:studyTimezone()});
    await refreshDecks();if(version!==routeVersion)return;
    if(route.page==='decks') {
      $('library-heading').hidden=$('library').hidden=false;
      await showDecks(route.deck,route.globalOnly);
    } else if(route.page==='study') {
      $('study-heading').hidden=false;
      $('back-to-deck').href=route.deck?'/decks?deck='+encodeURIComponent(route.deck):'/';
      await startStudy(library.decks.find(deck=>deck.id===route.deck),{all:!route.deck,newSession:true});
    } else if(route.page==='practice') {
      $('practice-page').hidden=false;await renderPractice(route);
    } else if(route.page==='insights') {
      $('insights-page').hidden=false;await renderInsights();
    } else if(route.page==='settings') {
      $('settings-page').hidden=false;await renderSettings();
    } else {
      $('home-page').hidden=false;await renderHome();
    }
    if(version===routeVersion)$('main').focus({preventScroll:true});
  } catch(error){if(version===routeVersion){announce(error.message);$('retry').hidden=false;if(error.code==='restore_in_progress')$('data-management').click();}}
}
function connectCreate() {
  $('create-menu').onclick=()=>{
    if(hasPendingReview()){announce('Retry the pending review before opening Create.');return;}
    speech().stop();pausePractice();
    $('create-deck').replaceChildren(...library.decks.map(deck=>new Option(deck.name,deck.id)));
    $('create-deck').value=library.selected??library.decks[0]?.id??'';
    $('create-card').disabled=$('create-import').disabled=!library.decks.length;
    $('create-help').textContent=library.decks.length?'':'Create a deck first, or bring in a CSV/JSON file.';
    $('create-dialog').showModal();
  };
  for(const [source,target] of [['create-card','add'],['create-import','import-cards'],['create-new-deck','new-deck'],['create-csv','data-management'],['create-restore','data-management']]) {
    $(source).onclick=async()=>{
      const id=$('create-deck').value;
      $('create-dialog').close();
      if(target==='add'||target==='import-cards'){
        if(!id||!await navigate('/decks?deck='+encodeURIComponent(id))||library.selected!==id||$('library').hidden)return;
      }
      if(target==='add'||target==='import-cards')$(target).disabled=false;
      $(target).click();
      if(source==='create-csv'||source==='create-restore') {$('data-format').value=source==='create-csv'?'csv':'v2';$('data-format').onchange();}
    };
  }
}
document.querySelector('.skip-link').onclick=event=>{event.preventDefault();$('main').focus();};
$('sign-in-again').onclick=()=>window.open(location.href,'_blank','noopener');
applyAppearance();
document.querySelectorAll('[data-icon]').forEach(node=>node.append(icon(node.dataset.icon)));
function afterMutation(){
  if(!$('home-page').hidden)void renderHome().catch(error=>announce(error.message));
  else if(!$('settings-page').hidden)void refreshDecks().catch(error=>announce(error.message));
  else renderDecks();
}
const historyStatus=practiceSaveStatus();document.body.append(historyStatus.element);
historyStatus.element.classList.add('global-practice-status');
connectDecks();connectCards(afterMutation);connectImport(afterMutation);connectDataManagement(afterMutation);
connectConfirmations();connectStudy({navigate});connectCancelButtons();connectCreate();
$('retry').onclick=()=>render(routeLocation());
void connectNavigation(render,()=>!hasPendingReview()&&!hasPendingPractice());

connectBuildUpdates(()=>!hasPendingReview()&&!hasPendingPractice()&&!document.querySelector('dialog[open]')&&!document.body.classList.contains('focused-session'));
