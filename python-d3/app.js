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
const currentTab = () => ({'#counts':'counts','#topics':'counts','#matrix':'themes','#themes':'themes','#works':'works'}[location.hash] || 'network');
const get = async url => {
  const response=await fetch(url,{cache:'no-cache'});
  if(!response.ok)throw Error('Unable to read '+url);
  return response.json();
};
let library, view, focus, pageSize=18, generation=0, timer, fitNet, zoomBy, repaint;
let paperById, rosterNames, simulation, motion=false, layoutSeed=0;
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
function control(label,fn,cls){
  const btn=el('button',label,cls);
  btn.type='button'; btn.onclick=fn;
  return btn;
}
function rosterOnly(){return $('roster').getAttribute('aria-pressed')==='true'}
function setScope(team){
  $('roster').setAttribute('aria-pressed',String(team));
  $('everyone').setAttribute('aria-pressed',String(!team));
}
function toggleExtras(open){
  $('extras').hidden=!open;
  $('moreFilters').setAttribute('aria-expanded',String(open));
  if(currentTab()==='network' && view)draw();
}
function filterBadge(){
  const filters=[$('cls').value,$('product').value,$('y0').value||$('y1').value,
    $('pdf').checked,$('teamCredit').checked,$('byline').checked].filter(Boolean);
  $('moreFilters').textContent='More filters'+(filters.length?' ('+filters.length+')':'');
}
function params(){
  return {q:$('q').value.trim(), theme:$('theme').value,type:$('type').value,author:$('author').value,
    y0:$('year').value||$('y0').value,y1:$('year').value||$('y1').value, cls:$('cls').value,
    product:$('product').value, pdf:$('pdf').checked, byline:$('byline').checked, team:$('teamCredit').checked,
    roster_only:rosterOnly(), min_shared:Number($('min_shared').value)||1};
}
function openWorks(values){
  for(const [key,value] of Object.entries(values)){
    if(key==='year')$('y0').value=$('y1').value='';
    $(key).value=value;
    if(key==='author' && value && !rosterNames.has(value))setScope(false);
  }
  focus=null;
  if(currentTab()!=='works')location.hash='works';
  refresh();
  window.scrollTo(0,0);
}
function csv(){
  const quote=x=>'"'+String(x??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
  const rows=[['ID','Posted','Title','Byline','Publication class','Type','Topics','Product','URL','PDF']];
  for(const w of sortedWorks())rows.push([w.id,w.date,w.title,w.byline,w.cls.join(' | '),w.types.join(' | '),w.themes.join(' | '),w.product,w.url,w.pdf]);
  const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=el('a');a.download='NWEA-publications.csv';a.href=url;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function tables(){
  const {graph}=view;
  const nodes=graph.nodes.filter(n=>n.id!=='NWEA');
  const links=graph.links.filter(l=>l.source!=='NWEA'&&l.target!=='NWEA');
  const active=new Set(links.flatMap(l=>[l.source,l.target]));
  const isolated=nodes.filter(n=>!active.has(n.id)).length;
  $('scopeNote').textContent=(rosterOnly()?'Original roster':'All contributors')+' · '+isolated+' without a visible connection';
  const row=(btn,...values)=>{
    const tr=el('tr'),td=el('td');td.append(btn);tr.append(td,...values.map(value=>el('td',value)));return tr;
  };
  function openSelection(d){
    focus=d;pageSize=18;location.hash='works';window.scrollTo(0,0);
  }
  $('people').replaceChildren(...nodes.map(n=>row(control(n.id,()=>openSelection(n)),n.count,n.roster?'Yes':'—')));
  $('pairs').replaceChildren(...links.map(l=>row(control(l.source+' & '+l.target,()=>openSelection({
    ...l,source:{id:l.source},target:{id:l.target}
  })),l.shared)));
  for(const id of ['people','pairs']){
    const body=$(id);body.closest('.scroll').scrollTop=0;
    if(!body.children.length){const tr=el('tr'),td=el('td','No matches');td.colSpan=id==='people'?3:2;tr.append(td);body.append(tr)}
  }
}
function matrix(){
  const {types,rows}=view.matrix,host=$('matrix');
  $('matrixCount').textContent=rows.length+' topics · '+types.length+' publication types';
  host.replaceChildren();
  if(!rows.length){host.append(el('p','No tagged publications match these filters.','empty'));return}
  const table=el('table'), head=table.createTHead().insertRow();
  table.style.setProperty('--matrix-min',(250+types.length*57)+'px');
  function header(tr,button,scope){
    const th=el('th');th.scope=scope;th.append(button);tr.append(th);
  }
  header(head,'Research topic','col');
  header(head,'Total','col');
  types.forEach(type=>header(head,control(type,()=>openWorks({type})),'col'));
  const tbody=table.createTBody();
  const max=Math.max(1,...rows.flatMap(r=>r.cells));
  for(const r of rows){
    const tr=tbody.insertRow();
    const theme=r.theme;
    header(tr,control(theme,()=>openWorks({theme})),'row');
    const total=tr.insertCell();total.className='sum';
    const btn=control(r.total,()=>openWorks({theme}));
    btn.setAttribute('aria-label',theme+' · '+r.total+' publications');total.append(btn);
    r.cells.forEach((count,i)=>{
      const cell=tr.insertCell(),type=types[i];
      if(!count){cell.textContent='–';cell.style.color='#a8b7bc';return}
      const intensity=Math.sqrt(count/max);
      cell.style.background=d3.interpolateRgb('#edf6f6','#005c5d')(intensity);
      cell.style.color=intensity>.63?'white':'#123747';
      const button=control(count,()=>openWorks({theme,type}));
      button.title=theme+' · '+type+' · '+count;
      button.setAttribute('aria-label',button.title);cell.append(button);
    });
  }
  host.append(table);
}
function totals(){
  const {works,counts,summary:s}=view;
  const teamCount=works.filter(w=>w.nwea.length).length;
  const avg=works.length?(works.reduce((acc,w)=>acc+w.authors.length,0)/works.length).toFixed(1):'0';
  const list=[[s.records,'Publications'],[s.bylines,'With a byline'],[s.pdfs,'With a PDF'],[teamCount,'With a team member'],
    [counts.themes.length,'Research topics'],[s.contributors,'Contributors'],[s.roster_contributors,'Team members'],
    [s.contributors-s.roster_contributors,'Other contributors'],[avg,'Contributors per entry'],[counts.types.length,'Publication types']];
  $('stats').replaceChildren(...list.map(([n,label])=>{const item=el('span',label);item.prepend(el('strong',n));return item}));
}
function sortedWorks(){
  const arr=selection().slice();
  const sorters={title:(a,b)=>a.title.localeCompare(b.title),old:(a,b)=>latest(b,a),
    type:(a,b)=>a.type.localeCompare(b.type)||latest(a,b),
    authors:(a,b)=>b.authors.length-a.authors.length||latest(a,b)};
  return arr.sort(sorters[$('order').value]||latest);
}
function fail(e){
  console.error(e);
  $('status').hidden=false;
  $('status').textContent='The library could not load. Reopen the page or use the NWEA Research Library link below.';
}
async function refresh(){
  const request=++generation;
  try {
    filterBadge();const filters=params();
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
  if(small)meta.append(el('span',w.types.join(' · ')));
  else w.types.forEach(t=>meta.append(control(t,()=>openWorks({type:t}))));
  meta.append(date);
  if(!small && w.product)meta.append(control(w.product,()=>{toggleExtras(true);openWorks({product:w.product})}));
  const title=el('h3');title.append(link(w.title,w.url));row.append(meta,title);
  const byline=el('p');
  if(!w.byline)byline.textContent='No author listed';
  else if(small)byline.textContent=(w.editors?'Editors · ':'')+w.byline;
  else {
    if(w.editors)byline.append('Editors · ');
    w.authors.forEach((name,i)=>{
      if(i)byline.append(', ');
      byline.append(control(name,()=>openWorks({author:name}),rosterNames.has(name)?'member':''));
    });
  }
  row.append(byline);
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
  const works=sortedWorks();
  $('csv').disabled=!works.length;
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
  totals();
  const counts={...view.counts,products:NWEASnapshot.tally(view.works,'product'),
    members:view.counts.contributors.filter(c=>rosterNames.has(c.label))};
  for(const [part,key,filter] of [['topics','themes','theme'],['types','types','type'],['years','years','year'],['authors','contributors','author'],['members','members','author'],['classes','classes','cls'],['products','products','product']]){
    const target=$(part), data=counts[key].slice();
    const max=Math.max(...data.map(v=>v.count));
    if(part==='years')data.reverse();
    target.replaceChildren();
    for(const v of data){
      const item=el('button',v.label,'bar'),slot=el('div'),bar=el('i');
      bar.style.display='block';bar.style.width=(100*v.count/max)+'%';
      slot.append(bar);item.append(slot,el('span',v.count));item.onclick=()=>{if(['cls','product'].includes(filter))toggleExtras(true);openWorks({[filter]:v.label})};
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
  simulation?.stop();
  $('relations').hidden=tab!=='network';
  if(tab==='network'){draw();readList();tables()}
  else if(tab==='works')renderLibrary();
  else if(tab==='themes')matrix();
  else topics();
}
function draw(){
  simulation?.stop();
  $('motion').textContent=motion?'Pause motion':'Start motion';
  const svg=d3.select('#net'),{width:W,height:H}=$('net').getBoundingClientRect();
  if(!W||!H)return;
  svg.selectAll('*').remove();svg.on('.zoom',null);$('tip').hidden=true;
  const links=view.graph.links.filter(l=>l.source!=='NWEA'&&l.target!=='NWEA').map(l=>({...l}));
  const connected=new Set(links.flatMap(l=>[l.source,l.target]));
  const nodes=view.graph.nodes.filter(n=>n.id!=='NWEA'&&(rosterOnly()||connected.has(n.id))).map(n=>({...n,area:areaFor(n)}));
  $('totals').textContent=nodes.length+' contributors · '+links.length+' connections';
  $('noLinks').hidden=!!nodes.length;
  for(const key of ['minus','plus','fit','reheat','motion'])$(key).disabled=!nodes.length;
  if(!nodes.length){
    $('noLinks').textContent=view.works.length?'No shared credits for this selection. See the publication list for individual works.':'No publications match these filters.';
    repaint=fitNet=zoomBy=focus=null;return;
  }
  const prev=focus;
  if(prev)focus=prev.id?nodes.find(n=>n.id===prev.id):links.find(l=>l.source===prev.source.id&&l.target===prev.target.id);
  const r=d3.scaleSqrt([1,Math.max(4,d3.max(nodes,n=>n.count))],[nodes.length>100?3.5:7,Math.min(W/20,23)]);
  const rng=d3.randomLcg(layoutSeed);
  nodes.forEach(n=>{
    n.r=r(n.count);
    if(layoutSeed){n.x=(rng()-.5)*310;n.y=(rng()-.5)*240}
  });
  const sw=d3.scaleSqrt([1,Math.max(5,d3.max(links,l=>l.shared))],[nodes.length>100?.8:1.5,5]);
  const strength=nodes.length>100?1:.65;
  const sim=d3.forceSimulation(nodes).stop().randomSource(rng)
    .force('link',d3.forceLink(links).id(n=>n.id).distance(l=>35+l.source.r+l.target.r+12/Math.sqrt(l.shared)).strength(l=>Math.min(.66,.15+.085*l.shared)))
    .force('repel',d3.forceManyBody().strength(n=>-strength*(33+n.r*6)))
    .force('x',d3.forceX(0).strength(.026))
    .force('y',d3.forceY(0).strength(.026*Math.max(1,W/H)))
    .force('space',d3.forceCollide(n=>n.r+4).iterations(2));
  sim.tick(205);
  const range=(axis,span,pad)=>{
    const limits=d3.extent(nodes,n=>n[axis]);
    if(nodes.length<5)pad=span*.27;
    return d3.scaleLinear(limits,[pad,span-pad]);
  };
  const sx=range('x',W,Math.min(68,W*.13)),sy=range('y',H,Math.min(51,H*.14));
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
    if(nodes.length>40 && placed.length>=Math.max(6,Math.round(W*H/26000)))break;
    const width=ctx.measureText(n.id).width+4, h=17;
    const candidates=[[n.x-width/2,n.y-n.r-h-2],[n.x-width/2,n.y+n.r+2],[n.x+n.r+4,n.y-h/2],[n.x-n.r-width-4,n.y-h/2]];
    if(nodes.length<=40){
      const pad=n.r+3;
      candidates.push([n.x+pad,n.y-h-2],[n.x-pad-width,n.y-h-2],[n.x+pad,n.y+2],[n.x-pad-width,n.y+2]);
    }
    for(const [x,y] of candidates){
      if(x<2||x+width>W-2||y<1||y+h>H-1)continue;
      if(boxes.some(([l,t,right,b])=>x<right&&x+width>l&&y<b&&y+h>t))continue;
      boxes.push([x-4,y-2,x+width+4,y+h+2]);placed.push({n,x:x+2,y:y+13});break;
    }
  }
  const text=labels.selectAll('text').data(placed).join('text').attr('x',p=>p.x).attr('y',p=>p.y).text(p=>p.n.id);
  // Keep labels and both visible and clickable edges attached when a user moves a circle.
  for(const p of placed){p.dx=p.x-p.n.x;p.dy=p.y-p.n.y}
  function position(){
    for(const n of nodes){
      n.x=Math.max(n.r+2,Math.min(W-n.r-2,n.x));
      n.y=Math.max(n.r+2,Math.min(H-n.r-2,n.y));
    }
    segment(lines);segment(hits);
    dots.attr('cx',n=>n.x).attr('cy',n=>n.y);
    text.attr('x',p=>Math.max(1,Math.min(W-ctx.measureText(p.n.id).width,p.n.x+p.dx)))
      .attr('y',p=>Math.max(13,Math.min(H-3,p.n.y+p.dy)));
  }
  simulation=d3.forceSimulation(nodes).stop()
    .force('x',d3.forceX(n=>n.x).strength(.14))
    .force('y',d3.forceY(n=>n.y).strength(.14))
    .force('repel',d3.forceManyBody().strength(-34))
    .force('collision',d3.forceCollide(n=>n.r+3))
    .on('tick',position);
  if(motion)simulation.alphaTarget(.12).restart();
  dots.call(d3.drag().clickDistance(3)
    .on('start',(event,n)=>{n.fx=n.x;n.fy=n.y;$('tip').hidden=true})
    .on('drag',(event,n)=>{
      n.fx=n.x=Math.max(n.r+2,Math.min(W-n.r-2,event.x));
      n.fy=n.y=Math.max(n.r+2,Math.min(H-n.r-2,event.y));position();
      if(motion)simulation.alpha(.35).restart();
    })
    .on('end',()=>{repaint(focus)}));
  repaint=d=>{
    const active=l=>!d||(d.id?l.source===d||l.target===d:l===d);
    const near=d ? new Set(links.filter(active).flatMap(l=>[l.source,l.target])) : new Set(nodes);
    if(d?.id)near.add(d);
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
    library={works,index:update.index,meta:{...base.meta,n:update.total,pulled:update.checked}};
  }
  rosterNames=new Set(library.meta.roster);
  paperById=new Map(library.works.map(w=>[w.id,w]));
  $('edition').textContent=library.works.length+' library entries · Checked '+fmt(library.meta.pulled)+' · Dates shown are NWEA posting dates.';
  for(const [id,key] of [['theme','themes'],['type','types'],['year','year'],['y0','year'],['y1','year'],['author','authors'],['cls','cls'],['product','product']]){
    const all=[...new Set(library.works.flatMap(w=>w[key]).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    for(const name of id==='year'?all.reverse():all)$(id).append(new Option(name,name));
    $(id).onchange=()=>{
      if(id==='year')$('y0').value=$('y1').value='';
      if(id==='y0'||id==='y1'){
        $('year').value='';
        if($('y0').value && $('y1').value && $('y1').value<$('y0').value){
          $(id==='y0'?'y1':'y0').value=$(id).value;
        }
      }
      if(id==='author' && $('author').value && !rosterNames.has($('author').value))setScope(false);
      refresh();
    };
  }
  $('year').firstElementChild.textContent='All years';
  $('moreFilters').onclick=()=>toggleExtras($('extras').hidden);
  for(const key of ['teamCredit','pdf','byline'])$(key).onchange=refresh;
  $('roster').onclick=()=>{setScope(true);refresh()};
  $('everyone').onclick=()=>{setScope(false);refresh()};
  $('min_shared').onchange=()=>{
    $('min_shared').value=Math.max(1,Math.min(317,Math.trunc(Number($('min_shared').value)||1)));
    refresh();
  };
  $('motion').onclick=()=>{
    motion=!motion;
    $('motion').textContent=motion?'Pause motion':'Start motion';
    if(motion)simulation?.alpha(.45).alphaTarget(.12).restart();
    else simulation?.stop();
  };
  $('reheat').onclick=()=>{layoutSeed++;draw()};
  $('csv').onclick=csv;
  $('filters').hidden=false;
  $('filters').onsubmit=ev=>{ev.preventDefault();refresh()};
  $('filters').onreset=()=>{clearTimeout(timer);$('order').value='new';$('min_shared').value=1;
    layoutSeed=0;motion=false;setScope(true);toggleExtras(false);setTimeout(refresh,0)};
  $('q').oninput=()=>{clearTimeout(timer);timer=setTimeout(refresh,230)};
  $('plus').onclick=()=>zoomBy?.(1.4);$('minus').onclick=()=>zoomBy?.(.72);$('fit').onclick=()=>fitNet?.();
  $('unfocus').onclick=()=>{focus=null;paintFocus()};
  $('all').onclick=()=>{ $('order').value='new';location.hash='works' };
  $('order').onchange=renderLibrary;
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
