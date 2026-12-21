'use strict';
{
const DAYS = [['0','London'],['1','London and Portsmouth'],['2','D-Day beaches'],['3','Utah to Cherbourg'],['4','Caen to Falaise'],['5','Paris']];
const TRIP='trip', TRIP_NAME='London to Paris';   // the Whole Trip tab
// The Channel crossing, drawn between the last stop of day 1 and the first stop of day 2. Points are [longitude, latitude].
const FERRY={after:'1', name:'Ferry across the Channel', detail:'Portsmouth to Ouistreham', boat:[-.70,50.15],
  path:[[-1.0925,50.8115],[-1.1075,50.795],[-1.10,50.775],[-1.05,50.735],[-.98,50.68],[-.90,50.55],[-.78,50.3],[-.70,50.15],[-.62,50],[-.45,49.7],[-.33,49.45],[-.245,49.33],[-.2485,49.284]]};
// front.json: approximate Allied front lines by date, traced from U.S. Army and West Point maps (sources inside the file).
let FRONT=[];
function readFront(text){
  const j=JSON.parse(text), ok=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
  return (j.snapshots||[]).slice(0,40).filter(f=>f&&typeof f.date==='string'&&Array.isArray(f.lines)&&f.lines.every(l=>Array.isArray(l)&&l.length<3000&&l.every(ok)))
    .map(f=>({date:f.date.slice(0,40),title:String(f.title||'').slice(0,120),source:String(f.source||'').slice(0,400),lines:f.lines})).sort((a,b)=>dateKey(a.date)-dateKey(b.date));
}
// days.csv: a real 1944 front-page headline for each day.
let HEADS={};
function readHeads(text){
  const rows=parseCSV(text.replace(/^\uFEFF/,'')), head=(rows.shift()||[]).map(x=>x.trim().toLowerCase()), out=Object.create(null);
  rows.slice(0,40).forEach(r=>{ const o=Object.create(null); head.forEach((k,j)=>{ o[k]=(r[j]||'').trim().slice(0,300) }); if(o.day&&o.headline) out[o.day]=o });
  return out;
}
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
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
// Google Sheets may turn "June 6, 1944" into 6/6/1944 or 1944-06-06; show every form the same way.
function niceDate(t){
  t=(t||'').trim(); let m=/^(\d{4})-(\d\d?)-(\d\d?)$/.exec(t), y,mo,d;
  if(m) [,y,mo,d]=m; else if((m=/^(\d\d?)[\/.](\d\d?)[\/.](\d{4})$/.exec(t))){ [,mo,d,y]=m; if(+mo>12) [mo,d]=[d,mo] } else return t.replace(/(\d)-(\d)/,'$1–$2');
  return MONTHS[mo-1]?`${MONTHS[mo-1]} ${+d}, ${y}`:t;
}
const dateKey = t => { const m=/([A-Za-z]+)\s+(\d+).*?(\d{4})/.exec(t||''); return m?+m[3]*10000+(MONTHS.indexOf(m[1])+1)*100+ +m[2]:99999999 };
const byOrder = (a,b) => a.order===b.order ? 0 : a.order-b.order;
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);

const EXTRA=['stand_date','service','rank','pairs_with'];   // columns the Sheet may not have yet: stands.csv fills them in
const words = t => (t||'').split(/[;\n]/).map(x=>x.trim()).filter(Boolean);
function derive(s){
  s.date=niceDate(s.stand_date); s.services=words(s.service); s.rank=(s.rank||'').trim(); s.pairs=words(s.pairs_with);
  s.nat=(s.nationality||'').replace(/\s*\(.*?\)/g,'').trim();
}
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
    derive(s); list.push(s);
  });
  if(!list.length) throw new Error('No usable rows');
  const count={}, used=new Set(); list.forEach(s=>{ const k=slug(s.character)||'stand'; count[k]=(count[k]||0)+1 });
  list.forEach(s=>{ let k=slug(s.character)||'stand'; if(count[k]>1) k+='-day-'+s.day; let id=k; for(let n=2;used.has(id);n++) id=k+'-'+n; used.add(id); s.id=id });
  return {list:list.sort((a,b)=>a.day-b.day||byOrder(a,b)), problems};
}

// places.csv: one row per place (site, photo, caption, photo_credit). "site" must match the site name in the Sheet.
let places={};
function readPlaces(text){
  const rows=parseCSV(text.replace(/^\uFEFF/,'')), head=(rows.shift()||[]).map(x=>x.trim().toLowerCase()), out=Object.create(null);
  rows.slice(0,LIMIT.rows).forEach(r=>{ const p=Object.create(null); head.forEach((k,j)=>{ p[k]=(r[j]||'').trim().slice(0,1000) });
    if(!/^[\w][\w .-]*\.(jpe?g|png|webp)$/i.test(p.photo||'')) p.photo=''; if(p.site) out[slug(p.site)]=p });
  return out;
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
    else try{
      const live=readStands(await getText(url));
      if(live.list.some(s=>EXTRA.some(k=>!s[k]))) try{   // blanks in these columns: use what stands.csv has
        const saved=new Map(readStands(await getText('stands.csv')).list.map(s=>[s.day+slug(s.character),s]));
        live.list.forEach(s=>{ const o=saved.get(s.day+slug(s.character)); if(o){ EXTRA.forEach(k=>{ if(!s[k]) s[k]=o[k] }); derive(s) } });
      }catch{}
      return live;
    }catch(e){ notes.push('The Google Sheet could not be read ('+e.message+'), so stands.csv is used instead') }
  }
  const d=readStands(await getText('stands.csv')); d.problems.unshift(...notes); return d;
}

/* ---------- map ---------- */
let stands=[], problems=[], day=TRIP, groups=[], stops=[], boat=null, marks={}, hubs=[], selected=null, place=null, map=null, styled=false;
try{
  maplibregl.setWorkerUrl('vendor/maplibre-gl-csp-worker.js');
  map=new maplibregl.Map({container:'map', center:[-0.6,49.33], zoom:8, minZoom:4, maxZoom:18, attributionControl:false, dragRotate:false, pitchWithRotate:false, touchPitch:false});
  map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
  // Labels are drawn with the page's own font, so load it before the map style.
  const fonts=['400 20px "Old Standard Regular"','italic 400 20px "Old Standard Italic"','700 20px "Old Standard Bold"'].map(f=>document.fonts.load(f));
  Promise.race([Promise.allSettled(fonts),new Promise(r=>setTimeout(r,3000))]).then(()=>map.setStyle('map-style.json'));
  map.addControl(new maplibregl.AttributionControl({compact:true}),'bottom-left');
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),'bottom-right');
  map.once('style.load',()=>{
    map.addSource('route',{type:'geojson',data:routeData()});
    map.addLayer({id:'route',type:'line',source:'route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#1d2b45','line-width':3,'line-opacity':.8,'line-dasharray':[.2,2.2]}});
    map.addSource('ferry',{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:FERRY.path}}});
    map.addLayer({id:'ferry',type:'line',source:'ferry',layout:{'line-cap':'butt','line-join':'round'},paint:{'line-color':'#f5efe3','line-width':3,'line-dasharray':[3,2]}});
    map.addSource('front',{type:'geojson',data:line('MultiLineString',[])});
    map.addLayer({id:'front-band',type:'line',source:'front',layout:{'line-join':'round'},paint:{'line-color':'#4a5530','line-width':16,'line-opacity':.25,'line-offset':-9}});
    map.addLayer({id:'front-line',type:'line',source:'front',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#8c2f23','line-width':2.5}});
    map.addSource('stops',{type:'geojson',data:stopData()});
    map.addLayer({id:'stops',type:'circle',source:'stops',paint:{'circle-radius':5,'circle-color':'#4a5530','circle-stroke-color':'#f5efe3','circle-stroke-width':1.5}});
    styled=true; drawRoute();
    setTimeout(()=>{ if(innerWidth<600){ const c=document.querySelector('.maplibregl-ctrl-attrib'); c?.removeAttribute('open'); c?.classList.remove('maplibregl-compact-show') } },5000);   // small screens: fold the credits into the "i" button
  });
  let queued=false;
  map.on('zoom',()=>{ if(!queued){ queued=true; requestAnimationFrame(()=>{ queued=false; layout() }) } });
  map.on('resize',()=>layout());
}catch(e){
  console.warn('Map could not start', e);
  $('mapbox').append(h('p',{class:'maperr'},'The map can’t be drawn in this browser. You can still read every stand in the list.'));
}

const placeOf = s => places[slug(s.site)]||{};
const line = (type,coordinates) => ({type:'Feature',properties:{},geometry:{type,coordinates}});
// routes.json holds road shapes between pairs of places. A pair that isn't in it (a moved or new place) gets a straight line.
let roads={};
function readRoads(text){
  const out=Object.create(null), j=JSON.parse(text);
  for(const k in j) if(Array.isArray(j[k])&&j[k].length<5000&&j[k].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))) out[k]=j[k];
  return out;
}
const llKey = p => p[0].toFixed(4)+','+p[1].toFixed(4);
const along = list => list.slice(1).flatMap((q,i)=>roads[llKey(list[i])+'>'+llKey(q)]||[list[i],q]);
function routeData(){
  if(day!==TRIP) return line('LineString',along(groups.map(g=>g.ll)));
  const before=stops.filter(x=>x.day<=FERRY.after).map(x=>x.ll), after=stops.filter(x=>x.day>FERRY.after).map(x=>x.ll);
  return line('MultiLineString',before.length&&after.length?[along([...before,FERRY.path[0]]),along([FERRY.path[FERRY.path.length-1],...after])]:[along([...before,...after])]);
}
const stopData = () => line('MultiPoint',day===TRIP?stops.map(x=>x.ll):[]);
function drawRoute(){
  if(boat) boat.getElement().hidden=!$('route').checked;
  if(!styled) return;
  const on=$('route').checked, vis=(id,x)=>map.setLayoutProperty(id,'visibility',x?'visible':'none');
  map.getSource('route').setData(routeData()); map.getSource('stops').setData(stopData());
  vis('route',on); vis('ferry',on&&!!boat); drawFront();
}
let frontAt=0;
function drawFront(){
  const on=$('front').checked&&FRONT.length>0, f=FRONT[frontAt], box=$('frontbox'); box.hidden=!on;
  if(styled) map.getSource('front').setData(line('MultiLineString',on&&f?f.lines:[]));
  if(!on) return;
  $('frontdate').textContent=f?f.date:'Before June 6, 1944'; $('fronttitle').textContent=f?f.title:'No front in France yet';
  $('fprev').disabled=frontAt<0; $('fnext').disabled=frontAt>=FRONT.length-1;
  $('fsource').textContent=f?'Approximate line. Source: '+f.source:'';
}
const frontFor = date => { const k=dateKey(date); if(k===99999999) return frontAt; let i=-1; FRONT.forEach((f,n)=>{ if(dateKey(f.date)<=k) i=n }); return i };
function followFront(date){ frontAt=frontFor(date); drawFront() }

/* ---------- whole trip ---------- */
const SVG='http://www.w3.org/2000/svg';
function draw(tag,attrs,...kids){ const e=document.createElementNS(SVG,tag); for(const k in attrs) e.setAttribute(k,attrs[k]); e.append(...kids); return e }
const ferryIcon = () => draw('svg',{viewBox:'0 0 66 46',class:'ferry-icon','aria-hidden':'true'},
  draw('path',{class:'funnel',d:'M34 3h9v9h-9z'}), draw('path',{class:'deck',d:'M22 11h25v7H22zM13 18h40v9H13z'}),
  draw('path',{class:'windows',d:'M25 14.5h19M17 22.5h32'}), draw('path',{class:'hull',d:'M3 27h60l-7 12H12z'}),
  draw('path',{class:'wave',d:'M2 42q5-4 10 0t10 0 10 0 10 0 10 0 10 0'}));

// Same-day places that sit close together share one day pin; pins of different days then push apart so none overlap.
function layoutTrip(){
  const focused=document.activeElement?.closest?.('.trip')?.dataset.k;
  hubs.forEach(x=>x.remove()); hubs=[];
  const pins=[];
  for(const [d] of DAYS){
    const cl=stops.filter(x=>x.day===d).map(x=>({d,p:map.project(x.ll),w:1,sites:[x.site]}));
    for(let again=true; again;){
      again=false;
      scan: for(let i=0;i<cl.length;i++) for(let j=i+1;j<cl.length;j++){ const a=cl[i], b=cl[j];
        if(Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y)<62){ const w=a.w+b.w; a.p=new maplibregl.Point((a.p.x*a.w+b.p.x*b.w)/w,(a.p.y*a.w+b.p.y*b.w)/w); a.w=w; a.sites.push(...b.sites); cl.splice(j,1); again=true; break scan }
      }
    }
    cl.forEach((c,i)=>pins.push({...c,k:d+':'+i,x:c.p.x+23+i*.01,y:c.p.y-46}));
  }
  pins.forEach((a,i)=>pins.slice(i+1).forEach(b=>{ if(a.d!==b.d&&Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y)<16&&a.x>a.p.x) a.x=a.p.x-23 }));   // two days at one spot: flags fly in opposite directions
  const sea=boat&&map.project(FERRY.boat), small=map.getContainer().clientWidth<600;
  const apart=(a,b,w,h,both)=>{   // slide two boxes apart along the shorter way out
    const dx=b.x-a.x, dy=b.y-a.y, ox=w-Math.abs(dx), oy=h-Math.abs(dy); if(ox<=0||oy<=0) return false;
    const k=both?.5:1, mx=ox<=oy?(dx<0?-1:1)*(ox+.5):0, my=ox<=oy?0:(dy<0?-1:1)*(oy+.5);
    b.x+=mx*k; b.y+=my*k; if(both){ a.x-=mx*k; a.y-=my*k } return true;
  };
  for(let n=0;n<200;n++){
    let moved=false;
    pins.forEach((a,i)=>{ pins.slice(i+1).forEach(b=>{ if(apart(a,b,45,34,true)) moved=true }); if(sea&&apart(sea,a,small?48:62,small?36:46,false)) moved=true });
    if(!moved) break;
  }
  pins.forEach(c=>{
    const ox=c.x-c.p.x, oy=c.y-c.p.y, left=ox<0, edge=1+(left?22:-22),   // the pole stands on the place; a flag pushed to the left flies the other way
      svg=draw('svg',{width:2,height:2,'aria-hidden':'true'},draw('path',{d:`M${1-ox} ${1-oy}L${edge} 17V-18`}),draw('circle',{cx:edge,cy:-19,r:3}));
    const btn=h('button',{class:'daypin',type:'button','aria-label':`Open day ${c.d}, ${dayName(c.d)}: ${c.sites.join(', ')}`,on:{click:e=>{ e.stopPropagation(); openDay(c.d) }}},c.d);
    const any=stands.some(s=>s.day===c.d&&c.sites.includes(s.site)&&matches(s)), el=h('div',{class:'trip'+(left?' left':'')+(any?'':' dim'),'data-k':c.k,'data-day':c.d},svg,btn,h('div',{class:'tip','aria-hidden':'true'},h('b',{},`Day ${c.d}: ${dayName(c.d)}`),h('span',{},c.sites.join(', '))));
    placeTip(el,btn);
    const m=new maplibregl.Marker({element:el,offset:[ox,oy]}).setLngLat(map.unproject(c.p)).addTo(map);
    el.removeAttribute('aria-label'); el.setAttribute('role','presentation'); hubs.push(m);
    if(focused===c.k) btn.focus({preventScroll:true});
  });
}
function makeBoat(){
  const pic=h('div',{class:'boat',role:'img','aria-label':FERRY.name+', '+FERRY.detail},ferryIcon());
  const el=h('div',{class:'sea'},pic,h('div',{class:'tip','aria-hidden':'true'},h('b',{},FERRY.name),h('span',{},FERRY.detail)));
  placeTip(el,pic); const m=new maplibregl.Marker({element:el}).setLngLat(FERRY.boat).addTo(map); el.removeAttribute('aria-label'); return m;
}
// From the trip map, glide down into the chosen day.
function openDay(d){
  if(!map) return showDay(d);
  const from={center:map.getCenter(),zoom:map.getZoom()}; showDay(d);
  const to={center:map.getCenter(),zoom:map.getZoom()}; map.jumpTo(from); map.flyTo({...to,duration:1300});
}
function dateRange(list){
  const d=list.map(s=>s.date).filter(Boolean).sort((a,b)=>dateKey(a)-dateKey(b)); if(!d.length) return '';
  const a=d[0], b=d[d.length-1], short=a.replace(/,\s*\d{4}$/,''), same=a.slice(-4)===b.slice(-4);
  return a===b?a:`${same?short:a} to ${b}`;
}
function showTripList(){
  const of=d=>stands.filter(s=>s.day===d), sites=l=>new Set(l.map(s=>s.site)).size, have=DAYS.filter(([d])=>of(d).length);
  const hot=(d,on)=>document.querySelectorAll(`.trip[data-day="${d}"]`).forEach(e=>e.classList.toggle('hot',on));
  $('panel').classList.remove('open');
  show(h('div',{}, checkBox(),
    h('p',{class:'kicker'},'The whole trip'), h('h2',{},TRIP_NAME),
    h('p',{class:'sub'},`${stands.length} stands at ${sites(stands)} places in England and France. Choose a day to open it.`),
    h('ul',{class:'triplist'},have.flatMap(([d,name])=>[
      h('li',{},h('button',{class:'row',type:'button',on:{click:()=>openDay(d),pointerenter:()=>hot(d,true),pointerleave:()=>hot(d,false)}},
        h('span',{class:'daybadge'},d),
        h('span',{},h('b',{},`Day ${d}: ${name}`),h('small',{},filtering()?`${of(d).filter(matches).length} of ${of(d).length} stands match`:`${of(d).length} stands at ${sites(of(d))} places`),dateRange(of(d))&&h('small',{},h('i',{},dateRange(of(d))))))),
      d===FERRY.after&&have.some(x=>x[0]>d)&&h('li',{class:'crossing'},ferryIcon(),h('span',{},h('b',{},FERRY.name),h('small',{},FERRY.detail)))])),
    h('p',{class:'note'},'Routes are approximate, and stands and places may still change.')));
  updateBar();
}

// Every place has an anchor (the green dot). Its pins fan out around it; places too close together at this zoom share one anchor.
function fan(n){
  if(n===1) return [[0,-42]];
  const r=n===2?42:Math.max(42,22/Math.sin(Math.PI/n));
  return Array.from({length:n},(_,i)=>{ const a=n===2?Math.PI*(1-i):-Math.PI/2+2*Math.PI*i/n; return [r*Math.cos(a),r*Math.sin(a)] });
}
const spots = c => [[0,0],...fan(c.items.length)].map(([x,y])=>[c.p.x+x,c.p.y+y]);
function layout(){
  if(!map) return;
  if(day===TRIP) return layoutTrip();
  const focused=document.activeElement?.closest?.('.hub')?.dataset.k;
  hubs.forEach(x=>x.remove()); hubs=[];
  let cl=groups.map(g=>({p:map.project(g.ll), w:1, items:[...g.items], groups:[g]}));
  for(let again=true; again;){
    again=false;
    scan: for(let i=0;i<cl.length;i++) for(let j=i+1;j<cl.length;j++){
      const a=cl[i], b=cl[j];
      if(Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y)<260 && spots(a).some(p=>spots(b).some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<40))){
        const w=a.w+b.w; a.p=new maplibregl.Point((a.p.x*a.w+b.p.x*b.w)/w,(a.p.y*a.w+b.p.y*b.w)/w);
        a.w=w; a.items.push(...b.items); a.groups.push(...b.groups); cl.splice(j,1); again=true; break scan;
      }
    }
  }
  cl.forEach(k=>{
    const at=map.unproject(k.p), off=fan(k.items.length); k.items.sort((a,b)=>byOrder(a,b));
    k.items.forEach((s,i)=>marks[s.id].setLngLat(at).setOffset(off[i]));
    hubs.push(makeHub(k,off,at));
    if(focused&&focused===hubs[hubs.length-1].getElement().dataset.k) hubs[hubs.length-1].getElement().querySelector('button').focus({preventScroll:true});
  });
}

function makeHub(k,off,at){
  const NS='http://www.w3.org/2000/svg', svg=document.createElementNS(NS,'svg'), many=k.groups.length>1, names=k.groups.map(g=>g.items[0].site), key=slug(names[0]);
  svg.setAttribute('width',2); svg.setAttribute('height',2); svg.setAttribute('aria-hidden','true');
  off.forEach(([x,y])=>{ const e=document.createElementNS(NS,'line'), o={x1:1,y1:1,x2:1+x,y2:1+y}; for(const q in o) e.setAttribute(q,o[q]); svg.append(e) });
  const btn=h('button',{class:'anchor',type:'button','aria-label':many?'Zoom in to '+names.join(' and '):'About this place: '+names[0],
    on:{click:e=>{ e.stopPropagation(); many?zoomTo(k.groups):showPlace(key) }}});
  const el=h('div',{class:'hub'+(many?' many':key===place?' sel':'')+(k.items.some(matches)?'':' dim'),'data-k':many?'':key},svg,btn,h('div',{class:'tip','aria-hidden':'true'},h('b',{},many?names.length+' places':names[0]),h('span',{},many?names.join(', ')+'. Click to zoom in':'About this place')));
  placeTip(el,btn);
  const m=new maplibregl.Marker({element:el}).setLngLat(at).addTo(map);
  el.removeAttribute('aria-label'); el.setAttribute('role','presentation');
  return m;
}
function zoomTo(gs){
  const b=new maplibregl.LngLatBounds(); gs.forEach(g=>b.extend(g.ll));
  const cam=map.cameraForBounds(b,{padding:110,maxZoom:17});
  map.flyTo({...cam,zoom:Math.max(cam.zoom,map.getZoom()+1),duration:800});
}

const boxRoom = () => $('frontbox').hidden||innerWidth<=760&&$('panel').classList.contains('open')?0:$('frontbox').offsetHeight+8;
function fitTrip(){
  if(!map||!stops.length) return;
  const b=new maplibregl.LngLatBounds(); stops.forEach(x=>b.extend(x.ll)); if(boat) FERRY.path.forEach(x=>b.extend(x));
  map.resize(); map.stop(); const c=map.getContainer();
  map.jumpTo(map.cameraForBounds(b,{padding:{top:Math.round($('tools').getBoundingClientRect().bottom-c.getBoundingClientRect().top)+(c.clientWidth<600?70:66),bottom:(c.clientWidth<600?26:44)+boxRoom(),left:30,right:40}})); layout();
}
function fitDay(){
  if(day===TRIP) return fitTrip();
  if(!map||!groups.length) return;
  const b=new maplibregl.LngLatBounds(); groups.forEach(g=>b.extend(g.ll));
  map.resize(); map.stop();
  const room=boxRoom(), c=map.getContainer(), box=c.getBoundingClientRect(), tb=$('tools').getBoundingClientRect(), tools={right:tb.right-box.left,bottom:tb.bottom-box.top}, W=c.clientWidth, H=c.clientHeight-room;
  map.jumpTo(map.cameraForBounds(b,{padding:{top:60,bottom:64+room,left:40,right:40},maxZoom:14.5}));
  for(let i=0;i<14;i++){           // fans reach past the true points: zoom out until every pin is in view
    layout();
    const out=Object.values(marks).some(m=>{ const p=map.project(m.getLngLat()), o=m.getOffset(), x=p.x+o.x, y=p.y+o.y; return x<26||x>W-26||y<(x<tools.right+22?tools.bottom+20:26)||y>H-(x>W-70?100:60) });
    if(!out) break;
    if(hubs.length===1&&groups.length>1){   // all in one ring: zooming out won't shrink it, so center it in the free space instead
      const p=map.project(hubs[0].getLngLat()); map.panBy([p.x-W/2,p.y-(H+46)/2],{animate:false}); layout(); break;
    }
    map.jumpTo({zoom:map.getZoom()-.2});
  }
}

/* ---------- views ---------- */
const today = () => stands.filter(s=>s.day===day);
const mark = (id,cls,on) => marks[id]?.getElement().classList.toggle(cls,on);
const setHash = id => { try{ history.replaceState(null,'',location.pathname+location.search+(id?'#'+id:'')) }catch{} };

function placeTip(el,btn){   // keeps the name label inside the map
  el.place=()=>{ const r=btn.getBoundingClientRect(), m=$('mapbox').getBoundingClientRect(), x=r.left+r.width/2-m.left;
    el.classList.toggle('below',r.top-m.top<90); el.classList.toggle('toright',x<130); el.classList.toggle('toleft',x>m.width-130) };
  el.addEventListener('pointerenter',el.place); el.addEventListener('focusin',el.place);
}
function makePin(s){
  const btn=h('button',{class:'pin',type:'button','aria-label':`Stand ${s.label}: ${s.character}, ${s.site}`,on:{click:e=>{ e.stopPropagation(); select(s.id) }}},s.label);
  const el=h('div',{class:'mk'+(matches(s)?'':' dim')},btn,h('div',{class:'tip','aria-hidden':'true'},h('b',{},s.character),h('span',{},s.site)));
  placeTip(el,btn);
  const m=new maplibregl.Marker({element:el}).setLngLat(s.ll).addTo(map);
  el.removeAttribute('aria-label'); el.setAttribute('role','presentation');   // the button inside carries the name
  return m;
}

function showDay(d, fit=true){
  day=d; selected=null; place=null;
  Object.values(marks).forEach(m=>m.remove()); marks={};
  document.querySelectorAll('.day').forEach(b=>{ const on=b.dataset.d===d; b.setAttribute('aria-pressed',on);
    if(on){ const n=$('days'); n.scrollLeft=b.offsetLeft-n.offsetLeft-(n.clientWidth-b.offsetWidth)/2 } });
  const bySite=new Map();
  today().filter(s=>s.ll).forEach(s=>{ const k=s.ll.map(x=>x.toFixed(4)).join(); if(!bySite.has(k)) bySite.set(k,{ll:s.ll,items:[]}); bySite.get(k).items.push(s) });
  groups=[...bySite.values()]; boat?.remove(); boat=null; stops=[];
  if(d===TRIP){
    const seen=new Set(); stands.filter(s=>s.ll).forEach(s=>{ const k=s.day+s.site; if(!seen.has(k)){ seen.add(k); stops.push({day:s.day,site:s.site,ll:s.ll}) } });
    if(map&&stops.some(x=>x.day===FERRY.after)&&stops.some(x=>x.day>FERRY.after)) boat=makeBoat();
  }
  $('reset').textContent=d===TRIP?'Show whole trip':'Show whole day';
  if(map) today().filter(s=>s.ll).forEach(s=>{ marks[s.id]=makePin(s) });
  if(d!==TRIP){ const ds=today().map(s=>s.date).filter(Boolean).sort((a,b)=>dateKey(a)-dateKey(b)); if(ds.length) frontAt=frontFor(ds[0]) }
  drawRoute(); layout(); showList(); setHash(d===TRIP?'':'day-'+d);
  if(fit) fitDay();
}

/* ---------- filter ---------- */
const filt={service:new Set(),rank:new Set(),nat:new Set()};
const filtering = () => Object.values(filt).some(x=>x.size);
const matches = s => (!filt.service.size||s.services.some(x=>filt.service.has(x)))&&(!filt.rank.size||filt.rank.has(s.rank))&&(!filt.nat.size||filt.nat.has(s.nat));
const RANKS={Commander:'Commanders',Troops:'Troops'};
function buildFilter(){
  const count=f=>{ const c=new Map(); stands.forEach(s=>[].concat(f(s)).filter(Boolean).forEach(v=>c.set(v,(c.get(v)||0)+1))); return [...c].sort((a,b)=>b[1]-a[1]) };
  const ORDER=['Army','Airborne','Navy','Air force','Resistance','Intelligence','Science','Press','Political leader','Civilian'];
  const group=(key,title,pairs,label=v=>v)=>h('fieldset',{},h('legend',{},title),...pairs.map(([v,n])=>h('button',{type:'button',class:'chip','aria-pressed':'false','data-k':key,'data-v':v,on:{click:e=>{ const b=e.currentTarget, on=!filt[key].has(v); on?filt[key].add(v):filt[key].delete(v); b.setAttribute('aria-pressed',on); applyFilter() }}},label(v),h('small',{},n))));
  const sv=count(s=>s.services).sort((a,b)=>(ORDER.indexOf(a[0])+99)%99-(ORDER.indexOf(b[0])+99)%99);
  $('filterbox').replaceChildren(group('service','Service',sv),group('rank','Rank',count(s=>s.rank).filter(x=>RANKS[x[0]]),v=>RANKS[v]),group('nat','Nationality',count(s=>s.nat)),
    h('div',{class:'fend'},h('span',{id:'fcount'}),h('button',{type:'button',class:'clear',on:{click:()=>{ Object.values(filt).forEach(x=>x.clear()); document.querySelectorAll('.chip').forEach(b=>b.setAttribute('aria-pressed','false')); applyFilter() }}},'Clear all')));
}
function applyFilter(){
  const n=Object.values(filt).reduce((a,x)=>a+x.size,0), hits=stands.filter(matches).length;
  $('filterbtn').querySelector('span').textContent=n?`Filter (${n})`:'Filter'; $('filterbtn').classList.toggle('on',n>0);
  $('fcount').textContent=`${hits} of ${stands.length} stands match`;
  stands.forEach(s=>mark(s.id,'dim',!matches(s))); layout();
  if(!selected&&!place) showList(); else updateBar();
}
$('filterbtn').addEventListener('click',e=>{ const b=$('filterbox'), open=b.hidden; b.hidden=!open; e.currentTarget.setAttribute('aria-expanded',open) });
document.addEventListener('pointerdown',e=>{ if(!$('filterbox').hidden&&!e.target.closest?.('#filterbox,#filterbtn')){ $('filterbox').hidden=true; $('filterbtn').setAttribute('aria-expanded','false') } });
$('front').addEventListener('change',()=>{ drawFront(); if(!selected&&!place) fitDay() });
$('fsrcbtn').addEventListener('click',e=>{ const b=$('fsource'); b.hidden=!b.hidden; e.currentTarget.setAttribute('aria-expanded',!b.hidden) });
$('fprev').addEventListener('click',()=>{ frontAt=Math.max(-1,frontAt-1); drawFront() });
$('fnext').addEventListener('click',()=>{ frontAt=Math.min(FRONT.length-1,frontAt+1); drawFront() });

/* ---------- search ---------- */
const plain = t => (t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').toLowerCase();
let hitList=[], hitAt=-1;
function openFind(open){
  $('findbox').hidden=!open; $('findbtn').setAttribute('aria-expanded',open);
  if(open){ $('q').value=''; runFind(); $('q').focus() }
}
function runFind(){
  const q=plain($('q').value).trim().split(/\s+/).filter(Boolean), seen=new Set();
  const all=[...stands.map(s=>({name:s.character,sub:`Day ${s.day}, ${s.site}`,hay:plain(s.character+' '+s.role),go:()=>select(s.id)})),
    ...stands.filter(s=>!seen.has(s.site)&&seen.add(s.site)).map(s=>({name:s.site,sub:`Place, Day ${s.day}`,hay:plain(s.site),place:1,go:()=>showPlace(slug(s.site))}))];
  hitList=q.length?all.filter(x=>q.every(w=>x.hay.includes(w))).sort((a,b)=>(plain(b.name).startsWith(q[0]))-(plain(a.name).startsWith(q[0]))).slice(0,8):[];
  hitAt=hitList.length?0:-1;
  $('hits').replaceChildren(...(q.length&&!hitList.length?[h('li',{class:'none'},'No matches')]:hitList.map((x,i)=>h('li',{role:'option',id:'hit'+i,'aria-selected':i===hitAt,class:x.place?'isplace':'',on:{pointerdown:e=>{ e.preventDefault(); pick(i) }}},h('b',{},x.name),h('small',{},x.sub)))));
  $('q').setAttribute('aria-activedescendant',hitAt>=0?'hit'+hitAt:'');
}
function pick(i){ const x=hitList[i]; if(!x) return; openFind(false); x.go() }
$('findbtn').addEventListener('click',()=>openFind($('findbox').hidden));
$('q').addEventListener('input',runFind);
$('q').addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault(); if(!hitList.length) return; hitAt=(hitAt+(e.key==='ArrowDown'?1:-1)+hitList.length)%hitList.length;
    [...$('hits').children].forEach((li,i)=>li.setAttribute('aria-selected',i===hitAt)); $('q').setAttribute('aria-activedescendant','hit'+hitAt) }
  else if(e.key==='Enter'){ e.preventDefault(); pick(hitAt) }
  else if(e.key==='Escape'){ e.stopPropagation(); openFind(false); $('findbtn').focus() }
});
document.addEventListener('pointerdown',e=>{ if(!$('findbox').hidden&&!e.target.closest?.('#find')) openFind(false) });

const dayName = d => DAYS.find(x=>x[0]===d)[1];
const show = (...kids) => { $('pane').replaceChildren(...kids); $('pane').scrollTop=0 };
const standRow = (s,small) => h('li',{},
  h('button',{class:'row'+(matches(s)?'':' dim'),type:'button','data-id':s.id,on:{click:()=>select(s.id),pointerenter:()=>{ marks[s.id]?.getElement().place(); mark(s.id,'hot',true) },pointerleave:()=>mark(s.id,'hot',false)}},
    h('span',{class:'badge'},s.label),h('span',{},h('b',{},s.character),h('small',{},small))));

const checkBox = () => CHECK&&h('div',{class:'card'},h('p',{class:'slot'},h('b',{},'Data check: '),problems.length?'':'every row is fine.',problems.map(p=>h('span',{},h('br'),p))));
const banner = d => { const x=HEADS[d]; return x&&h('div',{class:'news'},h('div',{class:'sheet'},
  x.paper&&h('p',{class:'mast'},x.paper), x.date&&h('p',{class:'issue'},x.date), h('strong',{},x.headline),
  h('div',{class:'cols','aria-hidden':'true'},h('i',{}),h('i',{}),h('i',{})))) };
function showList(){
  if(day===TRIP) return showTripList();
  const all=today(), list=all.filter(matches), sites=new Map(); list.forEach(s=>{ if(!sites.has(s.site)) sites.set(s.site,[]); sites.get(s.site).push(s) });
  $('panel').classList.remove('open');
  show(h('div',{},
    banner(day), checkBox(),
    h('p',{class:'kicker'},'Day '+day), h('h2',{},dayName(day)),
    h('p',{class:'sub'},filtering()?`${list.length} of ${all.length} stands match your filter`:`${list.length} stands at ${sites.size} place${sites.size===1?'':'s'}`),
    ...[...sites].flatMap(([site,items])=>[
      h('h3',{class:'site'},h('button',{type:'button','aria-label':'About this place: '+site,on:{click:()=>showPlace(slug(site))}},h('i',{class:'dot'}),h('span',{},site))),
      h('ul',{},items.map(s=>standRow(s,s.role||'Details to come')))]),
    ));
  updateBar();
}

const initials = n => { const w=n.replace(/[“”"()]/g,'').replace(/\b(Jr|Sr)\.?$/,'').trim().split(/\s+/); return (w[0][0]+(w.length>1?w[w.length-1][0]:'')).toUpperCase() };
const backBtn = () => h('button',{class:'back',type:'button',on:{click:goBack}},`All Day ${day} stands`);
const pairsOf = s => s.pairs.map(n=>stands.find(o=>o.day===s.day&&plain(o.character)===plain(n))||stands.find(o=>plain(o.character)===plain(n))).filter(Boolean);
function clearSel(){ if(selected) mark(selected,'sel',false); selected=null; place=null }

function select(id,focus=true){
  const s=stands.find(x=>x.id===id); if(!s) return;
  if(s.day!==day) showDay(s.day,false);
  const hadPlace=place; clearSel(); selected=id; mark(id,'hot',false); mark(id,'sel',true); if(hadPlace) layout();
  const list=today(), i=list.indexOf(s), paras=(s.bio||'').split(/\n+/).filter(x=>x.trim()), qs=(s.questions||'').split(/\n+|\s\|\s/).map(x=>x.replace(/^\s*(?:\d+[.)]|[-•])\s*/,'').trim()).filter(Boolean);
  const box=h('div',{class:'photo'+(s.photo?'':' none')});
  const blank=()=>{ box.className='photo none'; box.replaceChildren(initials(s.character)) };
  if(s.photo) box.append(h('img',{src:'images/'+encodeURIComponent(s.photo),alt:'Portrait of '+s.character,on:{error:blank}})); else blank();
  const back=backBtn();
  show(h('article',{class:'card'},back,
    h('p',{class:'kicker'},`Day ${day}, stand ${i+1} of ${list.length}`),
    h('h2',{},s.character),
    h('p',{class:'sub'},[s.role,s.nationality].filter(Boolean).join(' · ')),
    box,
    h('p',{class:'dateline'},h('button',{type:'button','aria-label':'About this place: '+s.site,on:{click:()=>showPlace(slug(s.site))}},s.site),s.date&&', '+s.date),
    s.tbc&&h('p',{class:'change'},'This location may still change.'),
    pairsOf(s).length>0&&h('p',{class:'pair'},'Read alongside: ',...pairsOf(s).flatMap((o,n)=>[n?', ':'',h('button',{type:'button',on:{click:()=>select(o.id)}},o.character)])),
    s.why_here&&h('p',{class:'why'},h('b',{},'Why here: '),s.why_here),
    h('h3',{},'Biography'), ...(paras.length?paras.map((p,n)=>h('p',{class:'para'+(n?'':' first')},p)):[h('p',{class:'slot'},'Biography to come.')]),
    h('h3',{},'Research Questions'), qs.length?h('ol',{},qs.map(q=>h('li',{},q))):h('p',{class:'slot'},'Research questions to come.'),
    s.photo&&s.photo_credit&&h('p',{class:'credit'},'Photo: '+s.photo_credit)));
  $('panel').classList.add('open'); setHash(id); updateBar(); followFront(s.date); if(focus) back.focus({preventScroll:true});
  if(map&&s.ll){ map.resize(); map.flyTo({center:s.ll,zoom:Math.max(map.getZoom(),14),duration:900}) }
}

function showPlace(key){
  let items=today().filter(s=>slug(s.site)===key);
  if(!items.length){ const any=stands.find(s=>slug(s.site)===key); if(!any) return; showDay(any.day,false); items=today().filter(s=>slug(s.site)===key) }
  clearSel(); place=key;
  const p=placeOf(items[0]), dates=new Map(); [...items].sort((a,b)=>dateKey(a.date)-dateKey(b.date)||byOrder(a,b)).forEach(s=>{ const d=s.date||'Date to come'; if(!dates.has(d)) dates.set(d,[]); dates.get(d).push(s) });
  const fig=h('figure',{}), blank=()=>fig.replaceChildren(h('p',{class:'slot'},'1944 photo to come.')), back=backBtn();
  if(p.photo) fig.append(h('img',{src:'images/'+encodeURIComponent(p.photo),alt:p.caption||items[0].site,on:{error:blank}}),h('figcaption',{},p.caption)); else blank();
  show(h('article',{class:'card place'},back,
    h('p',{class:'kicker'},`Day ${day}, about this place`), h('h2',{},items[0].site), fig,
    items.some(s=>s.tbc)&&h('p',{class:'change'},'This location may still change.'),
    h('h3',{},'Dates covered here'),
    ...[...dates].flatMap(([d,list])=>[h('h4',{},d),h('ul',{},list.map(s=>standRow(s,s.role||'Details to come')))]),
    p.photo&&p.photo_credit&&h('p',{class:'credit'},'Photo: '+p.photo_credit)));
  $('panel').classList.add('open'); setHash('place-'+key); updateBar(); layout(); back.focus({preventScroll:true});
  if(map&&items[0].ll){ map.resize(); map.flyTo({center:items[0].ll,zoom:Math.max(map.getZoom(),14),duration:900}) }
}
function goBack(){
  const was=selected; clearSel(); showList(); setHash('day-'+day); fitDay();
  document.querySelector(`[data-id="${CSS.escape(was||'')}"]`)?.focus();
}

// Previous / next bar: walks through every stand, from one day into the next.
function neighbours(){   // with a filter on, only matching stands
  const ok=(s,i)=>matches(s);
  if(selected){ const i=stands.findIndex(s=>s.id===selected); return [stands.slice(0,i).filter(ok).pop(),stands.slice(i+1).find(ok)] }
  const first=stands.findIndex(s=>s.day===day&&(!place||slug(s.site)===place)); return [stands.slice(0,first).filter(ok).pop(),stands.slice(first).find(s=>ok(s)&&(s.day===day||!place))];
}
function moves(){   // what the two buttons do: [small text, name, action]
  const trip=word=>[word,'Whole Trip',()=>showDay(TRIP)];
  if(day===TRIP){ const d=stands[0].day; return [null,['Start the trip',`Day ${d}: ${dayName(d)}`,()=>openDay(d)]] }
  const [a,b]=neighbours(), go=(s,word,far)=>[s.day!==day?`${far}, Day ${s.day}`:word,s.character,()=>select(s.id,false)];
  return [a?go(a,'Previous stand','Previous'):trip('Back to'), b?go(b,selected?'Next stand':place?'First stand here':'Start here','Next'):trip('The end. Back to')];
}
function updateBar(){
  moves().forEach((m,i)=>{ const e=$(i?'next':'prev'); e.disabled=!m; e.querySelector('small').textContent=m?m[0]:''; e.querySelector('b').textContent=m?m[1]:'' });
  $('bar').classList.toggle('one',day===TRIP);
}
const step = i => moves()[i]?.[2]();

$('prev').addEventListener('click',()=>step(0)); $('next').addEventListener('click',()=>step(1));
$('route').addEventListener('change',drawRoute);
$('reset').addEventListener('click',()=>selected||place?goBack():fitDay());
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!e.target.closest?.('input')){ e.preventDefault(); return openFind(true) }
  if(e.key==='Escape'&&!$('filterbox').hidden){ $('filterbox').hidden=true; return }
  if(e.key==='Escape'&&(selected||place)) return goBack();
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest?.('.maplibregl-canvas,input')) return;   // on the map itself, arrow keys pan
  if(e.key==='ArrowRight') step(1); else if(e.key==='ArrowLeft') step(0);
});
window.addEventListener('hashchange',()=>{ const id=location.hash.slice(1); if(/^day-\d$/.test(id)){ if(id.slice(4)!==day||selected||place) showDay(id.slice(4)) } else if(id.startsWith('place-')){ if(id.slice(6)!==place) showPlace(id.slice(6)) } else if(id&&id!==selected) select(id) });

const optional=(f,read,empty)=>getText(f).then(read).catch(e=>{ console.warn(f,e); return empty });
Promise.all([loadStands(),optional('places.csv',readPlaces,{}),optional('routes.json',readRoads,{}),optional('front.json',readFront,[]),optional('days.csv',readHeads,{})]).then(([d,pl,rd,fr,hd])=>{
  stands=d.list; places=pl; roads=rd; FRONT=fr; HEADS=hd; problems=d.problems;
  [...new Set(stands.map(s=>s.site))].forEach(x=>{ if(!places[slug(x)]) problems.push(`places.csv has no row for "${x}", so it has no 1944 photo`) });
  problems.forEach(p=>console.warn(p)); buildFilter(); $('fcount').textContent=`${stands.length} of ${stands.length} stands match`;
  const have=DAYS.filter(x=>stands.some(s=>s.day===x[0]));
  const tab=(d,title,name)=>h('button',{class:'day',type:'button','data-d':d,'aria-pressed':'false',on:{click:()=>d===day&&(selected||place)?goBack():showDay(d)}},title,h('span',{},name));
  $('days').replaceChildren(tab(TRIP,'Whole Trip',TRIP_NAME),...have.map(([d,name])=>tab(d,'Day '+d,name)));
  const id=location.hash.slice(1), hit=stands.find(s=>s.id===id);
  const asked=/^day-(\d)$/.exec(id)?.[1];
  showDay(hit?hit.day:have.some(x=>x[0]===asked)?asked:TRIP); if(hit) select(hit.id); else if(id.startsWith('place-')) showPlace(id.slice(6));
}).catch(e=>{ console.error(e); $('pane').textContent='The stands could not be loaded. Please try again in a few minutes.' });
}
