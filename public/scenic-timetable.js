(()=>{'use strict';
 const $=id=>document.getElementById(id),params=new URLSearchParams(location.search),route=location.pathname.split('/').filter(Boolean).at(-1);
 const routes={
  'goldenpass-express':['GoldenPass Express','Richting Interlaken','Richting Montreux'],
  'european-sleeper-praag':['European Sleeper Brussel – Praag','Richting Praag','Richting Brussel'],
  'european-sleeper-milaan':['European Sleeper Brussel – Milaan','Richting Milaan','Richting Brussel'],
  'hamburg-praag':['Railjet Hamburg – Praag','Richting Praag','Richting Hamburg']
 };
 const def=routes[route];if(!def)return;let direction=params.get('direction')==='back'?'back':'out',selected=params.get('train'),payload,sequence=0,controller,timer,retries=0;
 $('title').textContent=document.title=def[0];$('date').value=params.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(new Date());
 for(const [i,b] of [...$('directions').querySelectorAll('button')].entries())b.textContent=def[i+1];
 const node=(tag,text,className)=>{const e=document.createElement(tag);e.textContent=text;if(className)e.className=className;return e;};
 const updateUrl=()=>{const q=new URLSearchParams({date:$('date').value,direction});if(selected)q.set('train',selected);history.replaceState(null,'','?'+q);};
 function cell(event){const td=document.createElement('td');if(!event){td.textContent='–';return td;}const t=node('time',event.time,'time');t.dateTime=event.date+'T'+event.time;td.append(t);if(event.cancelled)td.append(node('span','Vervallen','change cancel'));return td;}
 function draw(){
  const tables=payload.tables.filter(t=>t.trip.number===selected),rendered=tables.map(({trip,rows},index)=>{
   const table=node('table','','table');table.setAttribute('aria-label','Dienstregeling '+trip.label);const header=table.createTHead().insertRow();for(const name of ['Station','Aankomst','Vertrek']){const th=node('th',name);th.scope='col';header.append(th);}
   const schedule=new Map();for(const r of rows){const t=r.times[0];if(!t)continue;const s=schedule.get(r.code)||{};s[r.event]=t;schedule.set(r.code,s);}
   const body=table.createTBody();let priorDay=payload.date;
   for(const stop of trip.stops){const times=schedule.get(stop.code)||{},row=body.insertRow(),th=node('th',stop.name);th.scope='row';const d=(times.arrival||times.departure)?.date;if(d&&d>priorDay){th.append(node('span','Volgende dag','day'));priorDay=d;}row.append(th,cell(times.arrival),cell(times.departure));}
   if(tables.length>1)table.createCaption().textContent=trip.label+' · variant '+(index+1);return table;
  });$('results').replaceChildren(...rendered);const trip=tables[0]?.trip;if(trip){$('route').textContent=trip.label+' · '+trip.stops[0].name+' → '+trip.stops.at(-1).name;$('route').hidden=false;}updateUrl();
 }
 async function load(automatic=false){
  clearTimeout(timer);if(!automatic)retries=0;controller?.abort();controller=new AbortController();const current=++sequence,date=$('date').value;
  for(const b of $('directions').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.value===direction));
  $('status').hidden=false;$('status').textContent='Dienstregeling ophalen…';for(const id of ['source','route','train-control','note'])$(id).hidden=true;$('results').replaceChildren();updateUrl();
  try{
   const r=await fetch('/api/scenic-timetable?'+new URLSearchParams({route,date,direction}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])}),p=await r.json();if(current!==sequence)return;
   if(!r.ok)throw Object.assign(Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.'),{retry:[502,503,504].includes(r.status)});
   if(p.route!==route||p.date!==date||p.direction!==direction||!Array.isArray(p.tables)||!Array.isArray(p.trips))throw Error('Ongeldige dienstregeling.');payload=p;
   $('source').textContent=(p.meta.stale?'Laatst bekende tijden · ':'')+(p.meta.source==='oebb'?'ÖBB / Scotty':p.meta.source);$('source').hidden=false;
   if(p.note){$('note').textContent=p.note;$('note').hidden=false;}
   if(!p.trips.length){$('status').textContent='Voor deze richting en datum is geen dienstregeling gevonden.';return;}
   const trains=[...new Map(p.trips.map(t=>[t.number,t])).values()];if(!trains.some(t=>t.number===selected))selected=trains[0].number;
   $('train').replaceChildren(...trains.map(t=>{const o=node('option',t.label+' · '+t.departure.time);o.value=t.number;return o;}));$('train').value=selected;$('train-control').hidden=trains.length<2;$('status').hidden=true;draw();
  }catch(e){if(current!==sequence||e.name==='AbortError')return;$('status').textContent=['TimeoutError','TypeError','SyntaxError'].includes(e.name)?'Dienstregeling tijdelijk niet beschikbaar.':e.message;if(e.retry||['TimeoutError','TypeError'].includes(e.name))if(retries++<3)timer=setTimeout(()=>{if(current===sequence)void load(true);},[2000,5000,15000][retries-1]);}
 }
 for(const b of $('directions').querySelectorAll('button'))b.addEventListener('click',()=>{direction=b.value;selected=null;void load();});
 $('date').addEventListener('change',()=>{if($('date').reportValidity())void load();});$('train').addEventListener('change',()=>{selected=$('train').value;draw();});
 if(window.parent!==window){let origin='*';try{if(document.referrer)origin=new URL(document.referrer).origin;}catch{}new ResizeObserver(()=>window.parent.postMessage({type:'treinbord:hoogte',hoogte:Math.ceil(document.querySelector('.board').getBoundingClientRect().height+8)},origin)).observe(document.querySelector('.board'));}
 void load();
})();
