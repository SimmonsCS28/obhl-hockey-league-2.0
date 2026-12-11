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
function section(title, cls) {
  const s=el('section',null,cls);s.append(el('h2',title));return s;
}
function action(text, name, id, secondary=false) {
  const b=el('button',text,secondary?'secondary':null);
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
function render() {
  const f=state.workflow,g=state.game;
  const values={idle:'Scheduled goalie',offering:'Asking a substitute',filled:'Replacement confirmed',exhausted:'Coordinator follow-up needed',closed:'Request closed',waiting:'Waiting'};
  const grid=el('div',null,'grid'),left=el('div'),right=el('div');
  const game=section(g.home+' vs. '+g.away,'status');
  game.prepend(el('div',g.league+' LEAGUE   ·   '+g.rink,'label'));
  game.append(el('p',stamp(g.start)),el('h3',values[f.status]));
  if(f.status==='idle')game.append(el('p',g.goalie+' · '+g.home+' goalie'));
  if(f.status==='offering'&&f.offeredTo)game.append(el('p','Offer to '+f.offeredTo+' · expires '+stamp(f.expiresAt)));
  if(f.status==='filled')game.append(el('p',g.goalie+' will play for the '+g.home+'.'));
  if(f.status==='exhausted')game.append(el('p','The released goalies have all passed or timed out. The coordinator has an inbox notice.'));
  if(f.actions.includes('open'))game.append(action(state.me.id==='sick'?'I can’t play this game':'Record goalie callout','open'));
  if(f.actions.includes('cancel'))game.append(action('Close this request','cancel',null,true));
  left.append(game);
  const inbox=section('My inbox');
  if(!state.inbox.length)inbox.append(el('p','No messages for '+state.me.name+'.'));
  for(const msg of state.inbox.slice().reverse()){
    inbox.append(el('div',msg.status.toUpperCase(),'label'),el('h3',msg.subject),el('pre',msg.body));
    if(msg.status==='active'){
      inbox.append(action('I can play','accept',msg.offerId),action('Pass on this game','pass',msg.offerId,true));
    }
    const a=el('a','Download email');a.href=msg.download;inbox.append(a,el('hr'));
  }
  left.append(inbox);
  if(f.candidates.length){
    const pool=section('Eligible goalies');pool.append(el('p','Target rating '+f.targetRating+' · closest skill first'));
    for(const c of f.candidates){const row=el('div',null,'row');row.append(el('b',c.name),el('span',c.league+' league · '+c.rating));pool.append(row)}
    right.append(pool);
  }
  if(f.history.length){const log=section('Request history');for(const h of f.history)log.append(el('div',h,'row'));right.append(log)}
  if(f.preview){const p=section('Queued email');p.append(el('h3',f.preview.subject),el('pre',f.preview.body));right.append(p)}
  grid.append(left,right);board.replaceChildren(grid);
}
picker.addEventListener('change',async()=>{
  if(!picker.value)return;running=true;pollVersion++;picker.disabled=true;
  try{state=await api('login',{persona:picker.value});notice.textContent='';render()}
  catch(e){notice.textContent=e.message}finally{running=false;picker.disabled=false}
});
async function init(){
  try {
    const data=await api('personas');
    for(const person of data.personas){const option=el('option',person.name+' · '+person.role);option.value=person.id;picker.append(option)}
    try{state=await api('state');picker.value=state.me.id;render()}catch{}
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
