'use strict';
{
const DAYS = [['0','London'],['1','London and Portsmouth'],['2','D-Day beaches'],['3','Utah to Cherbourg'],['4','Caen to Falaise'],['5','Paris']];
const LIMIT = {bytes:2e6, rows:400, cell:12000};
const $ = id => document.getElementById(id);
const CHECK = new URLSearchParams(location.search).has('check');   // ?check=1 lists rows that could not be shown

// Everything from the Sheet is inserted as plain text, never as HTML, so a row can't run code.
function h(tag, attrs, ...kids){
  const e = document.createElement(tag);
  for(const k in attrs||{}){
    const v = attrs[k];
    if(v===false||v==null) continue;
    if(k==='on') for(const t in v) e.addEventListener(t, v[t]);
    else if(k==='class') e.className = v;
    else e.setAttribute(k, v===true?'':v);
  }
  e.append(...kids.flat().filter(x=>x!=null&&x!==false&&x!==''));
  return e;
}

/* ---------- data ---------- */
function parseCSV(t){
  const rows=[]; let row=[], f='', q=false;
  for(let i=0;i<t.length;i++){
    const c=t[i];
    if(q){ if(c!=='"') f+=c; else if(t[i+1]==='"'){ f+='"'; i++ } else q=false }
    else if(c==='"') q=true;
    else if(c===','){ row.push(f); f='' }
    else if(c==='\n'){ row.push(f); rows.push(row); row=[]; f='' }
    else if(c!=='\r') f+=c;
  }
  if(f||row.length){ row.push(f); rows.push(row) }
  return rows;
}
const byOrder = (a,b) => a.order===b.order ? 0 : a.order-b.order;
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);

function readStands(text){
  const rows=parseCSV(text.replace(/^\uFEFF/,'')), head=(rows.shift()||[]).map(x=>x.trim().toLowerCase());
  for(const need of ['day','character','coordinates']) if(!head.includes(need)) throw new Error('Missing column: '+need);
  const problems=[], list=[];
  rows.slice(0,LIMIT.rows).forEach((r,i)=>{
    if(!r.some(x=>x.trim())) return;
    const s=Object.create(null), say=m=>problems.push(`Row ${i+2} (${s.character||'no name'}): ${m}`);
    head.forEach((k,j)=>{ s[k]=(r[j]||'').trim().slice(0,LIMIT.cell) });
    const status=(s.status||'').toLowerCase();
    if(status.startsWith('hid')) return;
    if(!s.character) return say('no character name, so it is not shown');
    s.day=(s.day||'').replace(/^day\s*/i,'');
    if(!DAYS.some(d=>d[0]===s.day)) return say('day must be a number from 0 to 5, so it is not shown');
    s.order=parseFloat(s.order); if(!isFinite(s.order)){ s.order=Infinity; say('order is not a number, so it is listed last') }
    s.label=isFinite(s.order)?String(s.order):'?';
    s.tbc=status.includes('tbc')||status.includes('tbd');
    const m=/^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/.exec(s.coordinates||'');
    if(m && Math.abs(+m[1])<=85 && Math.abs(+m[2])<=180) s.ll=[+m[2],+m[1]];
    else { s.ll=null; say('coordinates are missing or not in the form 49.36176, -0.84702, so it has no pin') }
    s.site=s.site||'Location to be confirmed';
    s.photo=(s.photo||'').replace(/^images\//,'');
    if(s.photo && !/^[\w][\w .-]*\.(jpe?g|png|webp)$/i.test(s.photo)){ say('photo must be the name of a file in the images folder, such as rudder.jpg'); s.photo='' }
    list.push(s);
  });
  if(!list.length) throw new Error('No usable rows');
  const count={}, used=new Set(); list.forEach(s=>{ const k=slug(s.character)||'stand'; count[k]=(count[k]||0)+1 });
  list.forEach(s=>{ let k=slug(s.character)||'stand'; if(count[k]>1) k+='-day-'+s.day; let id=k; for(let n=2;used.has(id);n++) id=k+'-'+n; used.add(id); s.id=id });
  return {list:list.sort((a,b)=>byOrder(a,b)), problems};
}

async function getText(url){
  const r=await fetch(url,{credentials:'omit', signal:AbortSignal.timeout(8000)});   // never sends the visitor's Google cookies
  if(!r.ok) throw new Error('HTTP '+r.status);
  const t=await r.text(); if(t.length>LIMIT.bytes) throw new Error('File too large');
  return t;
}
async function loadStands(){
  const url=String(window.SHEET_CSV_URL||'').trim(), notes=[];
  if(url){
    if(!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/e\/[\w-]+\/pub\?[\w=&%.-]*$/.test(url)) notes.push('config.js: the link is not a "Publish to web" link, so stands.csv is used instead');
    else if(!/[?&]output=csv(&|$)/.test(url)) notes.push('config.js: publish as "Comma-separated values", not a web page. stands.csv is used instead');
    else try{ return readStands(await getText(url)) }catch(e){ notes.push('The Google Sheet could not be read ('+e.message+'), so stands.csv is used instead') }
  }
  const d=readStands(await getText('stands.csv')); d.problems.unshift(...notes); return d;
}

/* ---------- map ---------- */
let stands=[], problems=[], day='2', groups=[], marks={}, hubs=[], selected=null, map=null, styled=false;
try{
  maplibregl.setWorkerUrl('vendor/maplibre-gl-csp-worker.js');
  map=new maplibregl.Map({container:'map', style:'map-style.json', center:[-0.6,49.33], zoom:8, minZoom:4, maxZoom:18, attributionControl:false, dragRotate:false, pitchWithRotate:false, touchPitch:false});
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  map.addControl(new maplibregl.AttributionControl({compact:true}),'bottom-left');
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),'bottom-right');
  map.on('load',()=>{
    map.addSource('route',{type:'geojson',data:routeData()});
    map.addLayer({id:'route',type:'line',source:'route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#1d2b45','line-width':3,'line-opacity':.8,'line-dasharray':[.2,2.2]}});
    styled=true; drawRoute();
  });
  let queued=false;
  map.on('zoom',()=>{ if(!queued){ queued=true; requestAnimationFrame(()=>{ queued=false; layout() }) } });
  map.on('resize',()=>layout());
}catch(e){
  console.warn('Map could not start', e);
  $('mapbox').append(h('p',{class:'maperr'},'The map can’t be drawn in this browser. You can still read every stand in the list.'));
}

const routeData = () => ({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:groups.length>1?groups.map(g=>g.ll):[]}});
function drawRoute(){
  if(!styled) return;
  map.getSource('route').setData(routeData());
  map.setLayoutProperty('route','visibility',$('route').checked?'visible':'none');
}

// Pins that share a site, or sit too close at this zoom, fan out around one point.
const radius = n => n<2 ? 0 : Math.max(24, 22/Math.sin(Math.PI/n));
function layout(){
  if(!map) return;
  hubs.forEach(x=>x.remove()); hubs=[];
  let cl=groups.map(g=>({p:map.project(g.ll), w:1, items:[...g.items]}));
  for(let again=true; again;){
    again=false;
    scan: for(let i=0;i<cl.length;i++) for(let j=i+1;j<cl.length;j++){
      const a=cl[i], b=cl[j];
      if(Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y) < radius(a.items.length)+radius(b.items.length)+40){
        const w=a.w+b.w; a.p=new maplibregl.Point((a.p.x*a.w+b.p.x*b.w)/w,(a.p.y*a.w+b.p.y*b.w)/w);
        a.w=w; a.items.push(...b.items); cl.splice(j,1); again=true; break scan;
      }
    }
  }
  cl.forEach(k=>{
    const n=k.items.length, r=radius(n), at=map.unproject(k.p); k.items.sort((a,b)=>byOrder(a,b));
    const off=k.items.map((s,i)=>{ const a=n===2?Math.PI*(1-i):-Math.PI/2+2*Math.PI*i/n; return n<2?[0,0]:[r*Math.cos(a),r*Math.sin(a)] });
    k.items.forEach((s,i)=>marks[s.id].setLngLat(at).setOffset(off[i]));
    if(n>1){
      const NS='http://www.w3.org/2000/svg', svg=document.createElementNS(NS,'svg'), el=h('div',{class:'hub','aria-hidden':'true'},svg);
      const add=(t,o)=>{ const e=document.createElementNS(NS,t); for(const q in o) e.setAttribute(q,o[q]); svg.append(e) };
      svg.setAttribute('width',2); svg.setAttribute('height',2);
      off.forEach(([x,y])=>add('line',{x1:1,y1:1,x2:1+x,y2:1+y})); add('circle',{cx:1,cy:1,r:5});
      hubs.push(new maplibregl.Marker({element:el}).setLngLat(at).addTo(map));
    }
  });
}

function fitDay(){
  if(!map||!groups.length) return;
  const b=new maplibregl.LngLatBounds(); groups.forEach(g=>b.extend(g.ll));
  map.resize(); map.stop();
  map.jumpTo(map.cameraForBounds(b,{padding:{top:60,bottom:64,left:40,right:40},maxZoom:14.5}));
  const c=map.getContainer(), W=c.clientWidth, H=c.clientHeight;
  for(let i=0;i<14;i++){           // fans reach past the true points: zoom out until every pin is in view
    layout();
    const out=Object.values(marks).some(m=>{ const p=map.project(m.getLngLat()), o=m.getOffset(), x=p.x+o.x, y=p.y+o.y; return x<26||x>W-26||y<(y<80&&x<250?80:26)||y>H-(x>W-70?100:60) });
    if(!out) break;
    map.jumpTo({zoom:map.getZoom()-.2});
  }
}

/* ---------- views ---------- */
const today = () => stands.filter(s=>s.day===day);
const mark = (id,cls,on) => marks[id]?.getElement().classList.toggle(cls,on);
const setHash = id => { try{ history.replaceState(null,'',location.pathname+location.search+(id?'#'+id:'')) }catch{} };

function makePin(s){
  const btn=h('button',{class:'pin',type:'button','aria-label':`Stand ${s.label}: ${s.character}, ${s.site}`,on:{click:e=>{ e.stopPropagation(); select(s.id) }}},s.label);
  const el=h('div',{class:'mk'+(s.tbc?' tbc':'')},btn,h('div',{class:'tip','aria-hidden':'true'},h('b',{},s.character),h('span',{},s.site+(s.tbc?' (location to be confirmed)':''))));
  const place=()=>{ const r=btn.getBoundingClientRect(), m=$('mapbox').getBoundingClientRect(), x=r.left+r.width/2-m.left;
    el.classList.toggle('below',r.top-m.top<90); el.classList.toggle('toright',x<120); el.classList.toggle('toleft',x>m.width-120) };
  el.addEventListener('pointerenter',place); el.addEventListener('focusin',place); el.place=place;
  const m=new maplibregl.Marker({element:el}).setLngLat(s.ll).addTo(map);
  el.removeAttribute('aria-label'); el.setAttribute('role','presentation');   // the button inside carries the name
  return m;
}

function showDay(d, fit=true){
  day=d; selected=null;
  Object.values(marks).forEach(m=>m.remove()); marks={};
  document.querySelectorAll('.day').forEach(b=>{ const on=b.dataset.d===d; b.setAttribute('aria-pressed',on);
    if(on){ const n=$('days'); n.scrollLeft=b.offsetLeft-n.offsetLeft-(n.clientWidth-b.offsetWidth)/2 } });
  const bySite=new Map();
  today().filter(s=>s.ll).forEach(s=>{ const k=s.ll.map(x=>x.toFixed(4)).join(); if(!bySite.has(k)) bySite.set(k,{ll:s.ll,items:[]}); bySite.get(k).items.push(s) });
  groups=[...bySite.values()];
  if(map) today().filter(s=>s.ll).forEach(s=>{ marks[s.id]=makePin(s) });
  drawRoute(); layout(); showList(); setHash('');
  if(fit) fitDay();
}

function showList(){
  const list=today(), sites=new Map(); list.forEach(s=>{ if(!sites.has(s.site)) sites.set(s.site,[]); sites.get(s.site).push(s) });
  $('panel').classList.remove('open');
  $('pane').replaceChildren(h('div',{},
    CHECK&&h('div',{class:'card'},h('p',{class:'slot'},h('b',{},'Data check: '),problems.length?'':'every row is fine.',problems.map(p=>h('span',{},h('br'),p)))),
    h('h2',{},`Day ${day}: ${DAYS.find(x=>x[0]===day)[1]}`),
    h('p',{class:'sub'},`${list.length} stands at ${sites.size} site${sites.size===1?'':'s'}`),
    ...[...sites].flatMap(([site,items])=>[h('h3',{},site),h('ul',{},items.map(s=>h('li',{},
      h('button',{class:'row',type:'button','data-id':s.id,on:{click:()=>select(s.id),pointerenter:()=>{ marks[s.id]?.getElement().place(); mark(s.id,'hot',true) },pointerleave:()=>mark(s.id,'hot',false)}},
        h('span',{class:'badge'+(s.tbc?' tbc':'')},s.label),h('span',{},h('b',{},s.character),h('small',{},[s.role,s.tbc&&'Location to be confirmed'].filter(Boolean).join('. ')||'Details to come')))))) ]),
    h('p',{class:'note'},'The route line shows the order of visits, not the roads driven.')));
  $('panel').scrollTop=0;
}

const initials = n => { const w=n.replace(/[“”"()]/g,'').replace(/\b(Jr|Sr)\.?$/,'').trim().split(/\s+/); return (w[0][0]+(w.length>1?w[w.length-1][0]:'')).toUpperCase() };
function select(id){
  const s=stands.find(x=>x.id===id); if(!s) return;
  if(s.day!==day) showDay(s.day,false);
  if(selected) mark(selected,'sel',false);
  selected=id; mark(id,'hot',false); mark(id,'sel',true);
  const list=today(), i=list.indexOf(s), paras=(s.bio||'').split(/\n+/).filter(x=>x.trim()), qs=(s.questions||'').split(/\n+|\s\|\s/).map(x=>x.replace(/^\s*(?:\d+[.)]|[-•])\s*/,'').trim()).filter(Boolean);
  const box=h('div',{class:'photo'+(s.photo?'':' none')});
  const blank=()=>{ box.className='photo none'; box.replaceChildren(initials(s.character)) };
  if(s.photo) box.append(h('img',{src:'images/'+encodeURIComponent(s.photo),alt:'Portrait of '+s.character,on:{error:blank}})); else blank();
  const back=h('button',{class:'back',type:'button',on:{click:goBack}},`← All Day ${day} stands`);
  $('pane').replaceChildren(h('article',{class:'card'},back,box,
    h('p',{class:'meta'},`Stand ${i+1} of ${list.length}, ${s.site}`),
    h('h2',{},s.character),
    h('p',{class:'sub'},[s.role,s.nationality].filter(Boolean).join(' · ')),
    s.tbc&&h('p',{class:'slot'},'The location of this stand is still to be confirmed.'),
    s.why_here&&h('p',{class:'why'},h('b',{},'Why here: '),s.why_here),
    h('h3',{},'Biography'), ...(paras.length?paras.map(p=>h('p',{class:'para'},p)):[h('p',{class:'slot'},'Biography to come.')]),
    h('h3',{},'Research questions'), qs.length?h('ol',{},qs.map(q=>h('li',{},q))):h('p',{class:'slot'},'Research questions to come.'),
    s.photo&&s.photo_credit&&h('p',{class:'credit'},'Photo: '+s.photo_credit),
    h('div',{class:'pn'},h('button',{type:'button',disabled:i===0,on:{click:()=>select(list[i-1].id)}},'← Previous'),h('button',{type:'button',disabled:i===list.length-1,on:{click:()=>select(list[i+1].id)}},'Next →'))));
  $('panel').classList.add('open'); $('panel').scrollTop=0; setHash(id); back.focus({preventScroll:true});
  if(map&&s.ll){ map.resize(); map.flyTo({center:s.ll,zoom:Math.max(map.getZoom(),14),duration:900}) }
}
function goBack(){
  const was=selected; mark(was,'sel',false); selected=null; showList(); setHash(''); fitDay();
  document.querySelector(`[data-id="${CSS.escape(was||'')}"]`)?.focus();
}

$('route').addEventListener('change',drawRoute);
$('reset').addEventListener('click',()=>selected?goBack():fitDay());
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&selected) goBack() });
window.addEventListener('hashchange',()=>{ const id=location.hash.slice(1); if(id&&id!==selected) select(id) });

loadStands().then(d=>{
  stands=d.list; problems=d.problems; problems.forEach(p=>console.warn(p));
  const have=DAYS.filter(x=>stands.some(s=>s.day===x[0]));
  $('days').replaceChildren(...have.map(([d,name])=>h('button',{class:'day',type:'button','data-d':d,'aria-pressed':'false',on:{click:()=>showDay(d)}},'Day '+d,h('span',{},name))));
  const id=location.hash.slice(1), hit=stands.find(s=>s.id===id);
  showDay(hit?hit.day:have[0][0]); if(hit) select(hit.id);
}).catch(e=>{ console.error(e); $('pane').textContent='The stands could not be loaded. Please try again in a few minutes.' });
}
