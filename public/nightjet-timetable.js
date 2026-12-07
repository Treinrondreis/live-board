(()=>{'use strict';
 const $=id=>document.getElementById(id),params=new URLSearchParams(location.search),zurich=/\/nj403\/?$/.test(location.pathname);
 const trains=zurich?{out:{wien:'403'},back:{wien:'402'}}:{out:{wien:'40421',innsbruck:'421'},back:{wien:'40490',innsbruck:'420'}};
 let direction=params.get('direction')==='back'||['40490','420','402'].includes(params.get('train'))?'back':'out';
 let branch=!zurich&&(params.get('branch')==='innsbruck'||['421','420'].includes(params.get('train')))?'innsbruck':'wien';
 let sequence=0,controller,timer,retries=0;
 $('title').textContent=zurich?'Nachttrein Amsterdam – Zürich':'Nachttrein Amsterdam – Wien / Innsbruck';document.title=$('title').textContent;
 $('date').value=params.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(new Date());
 $('directions').querySelector('[value="out"]').textContent=zurich?'Richting Zürich':'Richting Oostenrijk';$('branches').hidden=zurich;
 const node=(tag,text,className)=>{const e=document.createElement(tag);e.textContent=text;if(className)e.className=className;return e;};
 function controls(){
  for(const tab of $('directions').querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab.value===direction));
  for(const tab of $('branches').querySelectorAll('button')){tab.setAttribute('aria-pressed',String(tab.value===branch));tab.textContent=(tab.value==='wien'?'Wien':'Innsbruck')+' · NJ '+trains[direction][tab.value];}
 }
 function timeCell(event){
  const cell=document.createElement('td');if(!event){cell.textContent='–';return cell;}
  const time=node('time',event.time,'time');time.dateTime=event.date+'T'+event.time;cell.append(time);
  if(event.cancelled)cell.append(node('span','Vervallen','change cancel'));return cell;
 }
 function draw(tables,date){
  const rendered=tables.map(({trip,rows},index)=>{
   const table=document.createElement('table');table.className='table';table.setAttribute('aria-label','Dienstregeling NJ '+trip.number);
   const head=table.createTHead().insertRow();for(const label of ['Station','Aankomst','Vertrek']){const th=node('th',label);th.scope='col';head.append(th);}
   const schedule=new Map();for(const row of rows){const t=row.times[0];if(!t)continue;const stop=schedule.get(row.code)||{};stop[row.event]=t;schedule.set(row.code,stop);}
   const body=table.createTBody();let priorDay=date;
   for(const stop of trip.stops){const times=schedule.get(stop.code)||{},row=body.insertRow(),label=node('th',stop.name);label.scope='row';
    const stopDay=(times.arrival||times.departure)?.date;if(stopDay&&stopDay>priorDay){label.append(node('span','Volgende dag','day'));priorDay=stopDay;}
    row.append(label,timeCell(times.arrival),timeCell(times.departure));
   }
   if(tables.length>1){const caption=table.createCaption();caption.textContent=trip.label+' · variant '+(index+1);}
   return table;
  });$('results').replaceChildren(...rendered);
 }
 async function load(automatic=false){
  clearTimeout(timer);if(!automatic)retries=0;controller?.abort();controller=new AbortController();const current=++sequence,date=$('date').value,train=trains[direction][branch];controls();
  $('status').hidden=false;$('status').textContent='Dienstregeling ophalen…';$('route').hidden=$('source').hidden=true;$('results').replaceChildren();
  try{
   const response=await fetch('/api/nightjet-timetable?'+new URLSearchParams({train,date}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])}),p=await response.json().catch(()=>({error:'Dienstregeling tijdelijk niet beschikbaar.'}));if(current!==sequence)return;
   if(!response.ok)throw Object.assign(Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.'),{retry:[502,503,504].includes(response.status)});
   if(p.train!==train||p.date!==date||!Array.isArray(p.trips)||!Array.isArray(p.tables))throw Error('Dienstregeling tijdelijk niet beschikbaar.');
   if(!p.trips.length){$('status').textContent='Voor deze richting en datum is geen dienstregeling gevonden.';return;}
   draw(p.tables,date);const first=p.trips[0].stops[0],last=p.trips[0].stops.at(-1);
   $('route').textContent='Nightjet '+train+' · '+first.name+' → '+last.name;$('route').hidden=false;$('status').hidden=true;
   $('source').textContent=(p.meta.stale?'Laatst bekende tijden · ':'')+'ÖBB / Scotty';$('source').hidden=false;
   const query=new URLSearchParams({date,direction});if(!zurich)query.set('branch',branch);history.replaceState(null,'','?'+query);
  }catch(e){if(current!==sequence||e.name==='AbortError')return;$('results').replaceChildren();$('status').hidden=false;$('status').textContent=['TimeoutError','TypeError'].includes(e.name)?'Dienstregeling tijdelijk niet beschikbaar.':e.message;
   if(e.retry||['TimeoutError','TypeError'].includes(e.name)){if(retries++<3)timer=setTimeout(()=>{if(current===sequence)void load(true);},[2000,5000,15000][retries-1]);}
  }
 }
 for(const button of $('directions').querySelectorAll('button'))button.addEventListener('click',()=>{direction=button.value;void load();});
 for(const button of $('branches').querySelectorAll('button'))button.addEventListener('click',()=>{branch=button.value;void load();});
 $('date').addEventListener('change',()=>{if($('date').reportValidity())void load();});
 if(window.parent!==window){let origin='*';try{if(document.referrer)origin=new URL(document.referrer).origin;}catch{}
  new ResizeObserver(()=>window.parent.postMessage({type:'treinbord:hoogte',hoogte:Math.ceil(document.querySelector('.board').getBoundingClientRect().height+8)},origin)).observe(document.querySelector('.board'));
 }
 void load();
})();
