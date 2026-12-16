(() => {
'use strict';
const $ = id => document.getElementById(id);
const api = document.documentElement.dataset.mode === 'api';
const fmt = d => new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const el = (tag,text,cls) => {
  const e=document.createElement(tag);
  if(text!=null)e.textContent=text;
  if(cls)e.className=cls;
  return e;
};
const link = (label,url) => {
  const e=el('a',label);
  if(/^https?:\/\//i.test(url)){e.href=url;e.target='_blank';e.rel='noopener noreferrer'}
  return e;
};
const latest = (a,b) => b.date.localeCompare(a.date) ||
  Number(/^technical appendix/i.test(a.title))-Number(/^technical appendix/i.test(b.title)) ||
  Number(b.id)-Number(a.id);
const currentTab = () => ({'#counts':'themes','#themes':'themes','#works':'works'}[location.hash] || 'network');
const get = async url => {
  const response=await fetch(url,{cache:'no-cache'});
  if(!response.ok)throw Error('Unable to read '+url);
  return response.json();
};
let library, view, focus, pageSize=18, generation=0, timer, fitNet, zoomBy, repaint;
let paperById;
const empty = () => el('p','No publications match these filters.','empty');
const areaMap=[
  ['Growth','Seasonal learning patterns & summer loss','Math & STEM','Reading & language arts','Early learning','Advanced Learning','Learning standards & alignment'],
  ['Measurement & scaling','Innovations in reporting & assessment','Computer adaptive testing','Item response theory','Test design','Growth modeling','Assessment','Assessments in Spanish'],
  ['COVID-19 & schools','School & test engagement','Empowering educators','Student growth & accountability policies','Social-emotional learning','High-growth schools & practices','Informing instruction','Middle school','High school','Guidance','School leadership'],
  ['Equity','Accessibility','English Language Learners','College & career readiness']
];
function areaFor(n){
  const counts=[0,0,0,0,0];
  for(const id of n.record_ids){
    const groups=new Set(paperById.get(id).themes.map(t=>areaMap.findIndex(group=>group.includes(t))));
    if(!groups.size) groups.add(-1);
    for(const i of groups)counts[i<0?4:i]++;
  }
  return counts.indexOf(Math.max(...counts));
}
function params(){
  return {q:$('q').value.trim(), theme:$('theme').value,type:$('type').value,author:$('author').value,
    y0:$('year').value, y1:$('year').value, roster_only:false};
}
function fail(e){
  console.error(e);
  $('status').hidden=false;
  $('status').textContent='The library could not load. Reopen the page or use the NWEA Research Library link below.';
}
async function refresh(){
  const request=++generation;
  try {
    const filters=params();
    const response=api?await get('./api/view?'+new URLSearchParams(filters)):NWEASnapshot.deriveView(library,filters);
    if(request!==generation)return;
    view=response;focus=null;pageSize=18;
    $('status').hidden=true;
    show();
  }catch(e){if(request===generation)fail(e)}
}
function drill(field,value){
  $(field).value=value;
  if(currentTab()!=='network')location.hash='network';
  refresh();
}
function article(w,small){
  const row=el('article');
  const meta=el('div',null,'metadata');
  const date=el('time',fmt(w.date));date.dateTime=w.date;
  meta.append(el('span',w.types.join(' · ')),date);
  const title=el('h3');title.append(link(w.title,w.url));row.append(meta,title);
  row.append(el('p',w.byline?(w.editors?'Editors · ':'')+w.byline:''));
  const topics=el('div');
  for(const t of w.themes.slice(0,small?2:undefined)){
    const b=el('button',t);b.onclick=()=>drill('theme',t);topics.append(b);
  }
  if(!small && w.pdf)topics.append(link('PDF ↗',w.pdf));
  row.append(topics);
  return row;
}
function selection(){
  if(!focus)return view.works;
  const ids=new Set(focus.record_ids);
  return view.works.filter(w=>ids.has(w.id));
}
function readList(){
  const works=selection().slice().sort(latest);
  $('feedTitle').textContent=focus?.source?'Shared publications':'Latest publications';
  $('feedCount').textContent=works.length;
  $('selection').hidden=!focus;
  $('selection').firstElementChild.textContent=focus?.id || (focus?focus.source.id+' & '+focus.target.id:'');
  $('feed').replaceChildren(...works.slice(0,10).map(w=>article(w,true)));
  if(!works.length)$('feed').append(empty());
  $('feed').scrollTop=0;
  $('all').textContent='View '+(focus?'selected':'all')+' publications →';
}
function selectNode(d){
  focus=focus===d?null:d;
  paintFocus();
  if(focus && window.innerWidth<=820)$('feedTitle').scrollIntoView({block:'nearest'});
}
function paintFocus(){
  repaint?.(focus);
  readList();
}
function renderLibrary(){
  let works=selection().filter(w=>!$('pdf').checked||w.pdf);
  const order=$('order').value;
  works.sort(order==='title'?(a,b)=>a.title.localeCompare(b.title):order==='old'?(a,b)=>latest(b,a):latest);
  $('number').textContent=works.length;
  const list=$('workList');list.replaceChildren();
  if(focus){
    const unset=el('button',(focus.id || focus.source.id+' & '+focus.target.id)+'  ×');
    unset.onclick=()=>{focus=null;renderLibrary()};
    list.append(unset);
  }
  list.append(...works.slice(0,pageSize).map(w=>article(w,false)));
  if(!works.length)list.append(empty());
  $('more').hidden=works.length<=pageSize;
}
function topics(){
  for(const [part,key,filter] of [['topics','themes','theme'],['types','types','type'],['years','years','year']]){
    const target=$(part), data=view.counts[key].slice();
    const max=Math.max(...data.map(v=>v.count));
    if(part==='years')data.reverse();
    target.replaceChildren();
    for(const v of data){
      const item=el('button',v.label,'bar'),slot=el('div'),bar=el('i');
      bar.style.display='block';bar.style.width=(100*v.count/max)+'%';
      slot.append(bar);item.append(slot,el('span',v.count));item.onclick=()=>drill(filter,v.label);
      target.append(item);
    }
    if(!data.length)target.append(empty());
  }
}
function show(){
  if(!view)return;
  const tab=currentTab();
  for(const s of document.querySelectorAll('.screen'))s.hidden=s.id!==tab;
  for(const a of document.querySelectorAll('nav a')){
    if(a.hash==='#'+tab)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  if(tab==='network'){draw();readList()}else if(tab==='works')renderLibrary();else topics();
}
function draw(){
  const svg=d3.select('#net'),{width:W,height:H}=$('net').getBoundingClientRect();
  if(!W||!H)return;
  svg.selectAll('*').remove();svg.on('.zoom',null);$('tip').hidden=true;
  const links=view.graph.links.filter(l=>l.source!=='NWEA'&&l.target!=='NWEA').map(l=>({...l}));
  const connected=new Set(links.flatMap(l=>[l.source,l.target]));
  const nodes=view.graph.nodes.filter(n=>connected.has(n.id)).map(n=>({...n,area:areaFor(n)}));
  $('totals').textContent=nodes.length+' contributors · '+links.length+' connections';
  $('noLinks').hidden=!!nodes.length;
  for(const key of ['minus','plus','fit'])$(key).disabled=!nodes.length;
  if(!nodes.length){
    $('noLinks').textContent=view.works.length?'No shared credits for this selection. See the publication list for individual works.':'No publications match these filters.';
    repaint=fitNet=zoomBy=null;return;
  }
  const prev=focus;
  if(prev)focus=prev.id?nodes.find(n=>n.id===prev.id):links.find(l=>l.source===prev.source.id&&l.target===prev.target.id);
  const r=d3.scaleSqrt([1,Math.max(4,d3.max(nodes,n=>n.count))],[nodes.length>100?3.5:5.5,Math.min(W/23,21)]);
  nodes.forEach(n=>n.r=r(n.count));
  const sw=d3.scaleSqrt([1,Math.max(5,d3.max(links,l=>l.shared))],[nodes.length>100?.8:1.5,5]);
  const strength=nodes.length>100?1:.65;
  const sim=d3.forceSimulation(nodes).stop()
    .force('link',d3.forceLink(links).id(n=>n.id).distance(l=>35+l.source.r+l.target.r+12/Math.sqrt(l.shared)).strength(l=>Math.min(.66,.15+.085*l.shared)))
    .force('repel',d3.forceManyBody().strength(n=>-strength*(33+n.r*6)))
    .force('x',d3.forceX(0).strength(.026))
    .force('y',d3.forceY(0).strength(.026*Math.max(1,W/H)))
    .force('space',d3.forceCollide(n=>n.r+4).iterations(2));
  sim.tick(205);
  const range=(axis,span,pad)=>d3.scaleLinear(d3.extent(nodes,n=>n[axis]),[pad,span-pad]);
  const sx=range('x',W,Math.min(62,W*.1)),sy=range('y',H,Math.min(39,H*.12));
  nodes.forEach(n=>{n.x=sx(n.x);n.y=sy(n.y);n.vx=0;n.vy=0});
  d3.forceSimulation(nodes).stop().force('collide',d3.forceCollide(n=>n.r+2).iterations(4)).tick(16);
  const stage=svg.append('g');
  const zoom=d3.zoom().scaleExtent([.6,6]).on('zoom',e=>{stage.attr('transform',e.transform);$('tip').hidden=true});
  svg.call(zoom).call(zoom.transform,d3.zoomIdentity).on('dblclick.zoom',null);
  fitNet=()=>svg.call(zoom.transform,d3.zoomIdentity);
  zoomBy=k=>svg.call(zoom.scaleBy,k);
  const segment=s=>s.attr('x1',l=>l.source.x).attr('x2',l=>l.target.x).attr('y1',l=>l.source.y).attr('y2',l=>l.target.y);
  const lines=stage.append('g').selectAll('line').data(links).join('line').call(segment)
    .attr('stroke-linecap','round').attr('stroke-width',l=>sw(l.shared));
  const hits=stage.append('g').selectAll('line').data(links).join('line').call(segment)
    .attr('stroke','transparent').attr('stroke-width',9).attr('class','hit');
  const labelFor=d=>d.id?d.id+' · '+d.count+' publication'+(d.count===1?'':'s'):
    d.source.id+' & '+d.target.id+' · '+d.shared+' shared publication'+(d.shared===1?'':'s');
  const dots=stage.append('g').selectAll('circle').data(nodes).join('circle')
    .attr('cx',n=>n.x).attr('cy',n=>n.y).attr('r',n=>n.r).attr('fill',n=>'var(--c'+(n.area+1)+')')
    .attr('tabindex',0).attr('role','button').attr('aria-label',labelFor);
  const labels=stage.append('g');
  const boxes=nodes.map(n=>[n.x-n.r,n.y-n.r,n.x+n.r,n.y+n.r]);
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font='600 12px "Segoe UI", Arial, sans-serif';
  const placed=[];
  for(const n of nodes){
    if(placed.length>=Math.max(4,Math.round(W*H/26000)))break;
    const width=ctx.measureText(n.id).width+4, h=17;
    const candidates=[[n.x-width/2,n.y-n.r-h-2],[n.x-width/2,n.y+n.r+2],[n.x+n.r+4,n.y-h/2],[n.x-n.r-width-4,n.y-h/2]];
    for(const [x,y] of candidates){
      if(x<2||x+width>W-2||y<1||y+h>H-1)continue;
      if(boxes.some(([l,t,right,b])=>x<right&&x+width>l&&y<b&&y+h>t))continue;
      boxes.push([x-4,y-2,x+width+4,y+h+2]);placed.push({n,x:x+2,y:y+13});break;
    }
  }
  const text=labels.selectAll('text').data(placed).join('text').attr('x',p=>p.x).attr('y',p=>p.y).text(p=>p.n.id);
  repaint=d=>{
    const active=l=>!d||(d.id?l.source===d||l.target===d:l===d);
    const near=new Set(links.filter(active).flatMap(l=>[l.source,l.target]));
    lines.attr('stroke',l=>d&&active(l)?'#246078':'#7898af')
      .attr('opacity',l=>!active(l)?.065:d?.91:Math.min(.79,.36+l.shared*.056));
    dots.attr('opacity',n=>near.has(n)?1:.18).attr('stroke',n=>d===n?'#132e43':'white').attr('stroke-width',n=>d===n?2.5:1.1);
    text.attr('opacity',p=>near.has(p.n)?1:.12);
  };
  repaint(focus);
  function hover(ev,d){
    repaint(d);
    const tip=$('tip');tip.hidden=false;tip.textContent=labelFor(d);
    const [x,y]=ev.type==='focus'?[d.x,d.y]:d3.pointer(ev,$('net'));
    tip.style.left=Math.max(0,Math.min(W-tip.offsetWidth,x+12))+'px';
    tip.style.top=Math.max(0,Math.min(H-tip.offsetHeight,y-42))+'px';
  }
  const leave=()=>{$('tip').hidden=true;repaint(focus)};
  for(const s of [hits,dots]){
    s.on('pointerenter',hover).on('pointerleave',leave)
      .on('click',(ev,d)=>{ev.stopPropagation();$('tip').hidden=true;selectNode(d)});
  }
  dots.on('focus',hover).on('blur',leave).on('keydown',(ev,d)=>{
    if(['Enter',' '].includes(ev.key)){ev.preventDefault();selectNode(d)}
  });
  svg.on('click',()=>{focus=null;paintFocus()});
}
async function init(){
  if(window.researchData)library=window.researchData;
  else if(api) library=await get('./api/bootstrap');
  else {
    const [base,update]=await Promise.all([get('./data.json'),get('./updates.json')]);
    const changed=new Set([...update.removed,...update.works.map(w=>w.id)]);
    const works=base.works.filter(w=>!changed.has(w.id)).concat(update.works);
    if(update.base_date!==base.meta.pulled||works.length!==update.total)throw Error('Mismatched editions');
    library={works,index:update.index,meta:{pulled:update.checked}};
  }
  paperById=new Map(library.works.map(w=>[w.id,w]));
  $('edition').textContent=library.works.length+' library entries · Checked '+fmt(library.meta.pulled)+' · Dates shown are NWEA posting dates.';
  for(const [id,key] of [['theme','themes'],['type','types'],['year','year'],['author','authors']]){
    const all=[...new Set(library.works.flatMap(w=>w[key]))].sort((a,b)=>a.localeCompare(b));
    for(const name of id==='year'?all.reverse():all)$(id).append(new Option(name,name));
    $(id).onchange=refresh;
  }
  $('filters').hidden=false;
  $('filters').onsubmit=ev=>{ev.preventDefault();refresh()};
  $('filters').onreset=()=>{clearTimeout(timer);$('order').value='new';$('pdf').checked=false;setTimeout(refresh,0)};
  $('q').oninput=()=>{clearTimeout(timer);timer=setTimeout(refresh,230)};
  $('plus').onclick=()=>zoomBy?.(1.4);$('minus').onclick=()=>zoomBy?.(.72);$('fit').onclick=()=>fitNet?.();
  $('unfocus').onclick=()=>{focus=null;paintFocus()};
  $('all').onclick=()=>{ $('pdf').checked=false;$('order').value='new';location.hash='works' };
  $('order').onchange=$('pdf').onchange=renderLibrary;
  $('more').onclick=()=>{pageSize+=20;renderLibrary()};
  $('about').onclick=()=>$('method').showModal();$('close').onclick=()=>$('method').close();
  window.addEventListener('hashchange',()=>{show();window.scrollTo(0,0)});
  let resized;
  window.addEventListener('resize',()=>{clearTimeout(resized);resized=setTimeout(()=>{if(view&&currentTab()==='network')draw()},160)});
  await refresh();
  window.scrollTo(0,0);
}
init().catch(fail);
})();
