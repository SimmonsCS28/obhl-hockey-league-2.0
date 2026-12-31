const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const board = document.querySelector('#board');
const notice = document.querySelector('#notice');
const picker = document.querySelector('#persona');
let state, running=false, pollVersion=0;
const stamp = value => new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'
}).format(new Date(value));
async function api(path, data) {
  const response=await fetch('/api/'+path, data ? {method:'POST',headers:{'Content-Type':'application/json','X-OBHL-Demo':'1'},body:JSON.stringify(data)} : {});
  const json=await response.json();
  if(!response.ok) throw new Error(json.error || 'Request failed');
  return json;
}
function action(text, name, id, secondary=false) {
  const b=el('button',text,'cc-action-btn '+(secondary?'desk-muted':'desk-pending'));
  b.addEventListener('click',async()=> {
    if(running)return;
    running=true;pollVersion++;b.disabled=true;
    try {
      state=await api('action',{kind:'goalie',action:name,...(id?{offerId:id}:{})});
      notice.textContent={open:'Goalie callout recorded.',accept:'You are confirmed for this game.',pass:'Offer passed. The coordinator checked the next goalie.',cancel:'Request closed.'}[name];
      render();
    }catch(e){notice.textContent=e.message;b.disabled=false}finally{running=false}
  });
  return b;
}
const $ = id => document.getElementById(id);
const initials = name => name.split(/\s+/).slice(0,2).map(word => word[0]).join('');
let tab = 'schedule';
function block(tag, cls, ...children) {
  const node = el(tag,null,cls);
  node.append(...children);
  return node;
}
function tone(status) {
  return status === 'filled' || status==='accepted' ? 'desk-good' : status==='offering' || status==='active' ? 'desk-pending' : 'desk-muted';
}
function title(text, detail) {
  return block('div','desk-title',
    el('h2',text,'cc-banner-title desk-heading'),
    el('p',detail,'cc-banner-sub desk-lede'));
}
function pool(f) {
  const chips=el('div',null,'cc-goalie-pool-list');
  for(const c of f.candidates) {
    const summary=c.league+' League · rating '+c.rating+(c.offerPending?' · offer pending':'');
    const chip=block('div','cc-goalie-chip',
      el('span',initials(c.name),'cc-goalie-chip-dot '+(c.offerPending?'pending-initials':'free-initials')),
      block('div','',el('div',c.name,'cc-goalie-chip-name'),el('div',summary,'cc-goalie-chip-status')));
    chips.append(chip);
  }
  if(!f.candidates.length) {
    const empty={filled:'Replacement confirmed. No further offers will be sent.',
      closed:'This request is closed. No further offers will be sent.',
      exhausted:'No eligible goalies remain to contact. Check the coordinator inbox.'};
    chips.append(el('p',empty[f.status] || 'No eligible goalies are available for this game.','cc-empty'));
  }
  return block('section','cc-goalie-pool desk-pool',
    block('div','cc-goalie-pool-hd',el('span','Available Goalie Pool','cc-goalie-pool-title'),
      el('span','Closest to rating '+f.targetRating+' first. Includes eligible subs across leagues.','cc-goalie-pool-sub')),chips);
}
function gameCard(g,f) {
  const date = new Date(g.start);
  const fmt=options=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',...options}).format(date);
  const matchup=block('div','cc-game-teams',
    block('span','cc-team-pill',el('span',null,'cc-team-dot herons'),el('span',g.home,'cc-team-name')),
    el('span','vs','cc-vs'),
    block('span','cc-team-pill',el('span',g.away,'cc-team-name'),el('span',null,'cc-team-dot otters')));
  const assigned=g.goalie!=null;
  const pending=f.status==='offering';
  const titleByStatus={idle:'Assigned',offering:'Pending',filled:'Replacement confirmed',exhausted:'Needs coordinator',closed:'Closed',waiting:'Waiting'};
  const dateBlock=block('div','cc-game-date-block',el('div',fmt({weekday:'short'}).toUpperCase(),'cc-game-day'),el('div',fmt({month:'short',day:'numeric'}),'cc-game-date'));
  const card=block('section','cc-game-card',block('div','cc-game-hd',dateBlock,
    block('div','cc-game-matchup',matchup,el('div',fmt({hour:'numeric',minute:'2-digit',timeZoneName:'short'})+' · '+g.rink,'cc-game-meta')),
    el('span',assigned?'1 / 1 Set':'1 Open','cc-fill-badge '+(assigned?'desk-good':'desk-pending'))));
  const name=(assigned?g.goalie:f.offeredTo);
  const player=name?block('div','cc-slot-player',el('span',initials(name),'cc-player-avatar'),el('span',name,'cc-player-name')):el('span','Unassigned','cc-slot-empty');
  const acts=el('div',null,'cc-slot-actions');
  if(f.actions.includes('open'))acts.append(action(state.me.id==='sick'?'I can’t play this game':'Record goalie callout','open'));
  if(f.actions.includes('cancel'))acts.append(action('Close this request','cancel',null,true));
  const slot=block('div','cc-slot-row',block('div','cc-slot-inner',
    block('div','cc-slot-label-col',block('span','cc-slot-team-pill',el('span',null,'cc-slot-dot herons'),el('span',g.home,'cc-slot-label'))),
    block('div','cc-slot-player-col',player),el('span',titleByStatus[f.status],'cc-status-chip '+tone(f.status)),acts));
  let info='';
  if(pending&&f.offeredTo)info='Offer to '+f.offeredTo+' · expires '+stamp(f.expiresAt);
  if(f.status==='filled')info=g.goalie+' will play for the '+g.home+'.';
  if(f.status==='exhausted')info='The substitute list is exhausted. The coordinator has a follow-up notice.';
  if(info)slot.append(block('div','cc-slot-meta',el('div',info,'cc-slot-meta-line '+(pending?'is-warn':'is-muted'))));
  card.append(slot);
  return card;
}
function messages(){
  const area=el('div',null,'cc-game-card');
  if(!state.inbox.length)area.append(el('p','No messages for '+state.me.name+'.','cc-empty'));
  for(const m of state.inbox.slice().reverse()){
    const card=block('article','desk-message',
      el('span',m.status,'cc-status-chip '+tone(m.status)),el('h3',m.subject),el('pre',m.body));
    const controls=el('div',null,'desk-controls');
    if(m.status==='active')controls.append(action('I can play','accept',m.offerId),action('Pass on this game','pass',m.offerId,true));
    const link=el('a','Download email');link.href=m.download;controls.append(link);card.append(controls);area.append(card);
  }
  return area;
}
function render() {
  const f=state.workflow,g=state.game;
  const coord=state.me.role==='coordinator';
  const staff=coord || ['home-gm','away-gm'].includes(state.me.role);
  $('initials').textContent=initials(state.me.name);
  $('role-badge').textContent=coord?'Gated · Coordinator':state.me.role==='sub'?'Goalie · Substitute':state.me.role.replace('-',' ').toUpperCase();
  $('hero').textContent=coord?'Coordinator Console':'Goalie Scheduling';
  $('intro').textContent=coord?'Schedule goalies and track replacement requests for open game slots.':'Review your next game, answer a replacement invitation, or report a callout.';
  $('inbox-toggle').hidden=false;
  $('inbox-toggle').textContent='✉ My inbox'+(state.inbox.length?' ('+state.inbox.length+')':'');
  $('nav').hidden=false;
  $('role-tab').textContent=coord?'Goalie Coordinator':'Goalie';
  $('pool-nav').hidden=!staff;
  $('schedule-nav').classList.toggle('is-active',tab==='schedule');
  $('pool-nav').classList.toggle('is-active',tab==='pool');
  $('schedule-nav').setAttribute('aria-current',tab==='schedule'?'page':'false');
  $('pool-nav').setAttribute('aria-current',tab==='pool'?'page':'false');
  notice.className=notice.textContent?'cc-publish-result is-ok':'';
  if(tab==='inbox'){
    board.replaceChildren(title('My inbox','Replacement invitations and assignment updates for '+state.me.name+'.'),messages());
    return;
  }
  if(tab==='pool' && staff){
    board.replaceChildren(title('Goalie Management','Available goalies for this matchup, in replacement order.'),pool(f));
    return;
  }
  const cards=[
    title('Scheduling','Report a missing goalie, check a pending offer, or review the confirmed replacement.'),
    el('div','Goalie Assignments · '+g.league+' League','cc-section-hd'),
    gameCard(g,f)];
  if(staff)cards.push(pool(f));
  if(f.history.length){
    const log=block('details','cc-game-card',el('summary','Request history'));
    const items=el('ul',null,'desk-history');f.history.forEach(h=>items.append(el('li',h)));log.append(items);cards.push(log);
  }
  if(f.preview){
    const preview=block('details','cc-game-card',el('summary','Queued confirmation email'),
      block('div','desk-message',el('h3',f.preview.subject),el('pre',f.preview.body)));
    cards.push(preview);
  }
  board.replaceChildren(...cards);
}
function openTab(next) { tab=next;notice.textContent='';render(); }
$('schedule-nav').onclick=()=>openTab('schedule');
$('role-tab').onclick=()=>openTab('schedule');
$('pool-nav').onclick=()=>openTab('pool');
$('inbox-toggle').onclick=()=>openTab('inbox');
picker.addEventListener('change',async()=>{
  if(!picker.value)return;running=true;pollVersion++;picker.disabled=true;
  try{state=await api('login',{persona:picker.value});tab=state.me.role==='sub'?'inbox':'schedule';notice.textContent='';render()}
  catch(e){notice.textContent=e.message}finally{running=false;picker.disabled=false}
});
async function init(){
  try {
    const data=await api('personas');
    for(const person of data.personas){const option=el('option',person.name+' · '+person.role);option.value=person.id;picker.append(option)}
    try{state=await api('state');picker.value=state.me.id;tab=state.me.role==='sub'?'inbox':'schedule';render()}catch{}
  }catch(e){notice.textContent=e.message}
}
setInterval(async()=>{
  if(!state||running||document.hidden)return;
  const token=pollVersion;
  try{const next=await api('state');if(token!==pollVersion||running)return;
    if(JSON.stringify([next.workflow,next.inbox])!==JSON.stringify([state.workflow,state.inbox])){state=next;render()}
  }catch(e){notice.textContent=e.message}
},1750);
init();
