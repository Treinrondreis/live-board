(()=>{
 const $=id=>document.getElementById(id),date=$('date'),direction=$('direction'),table=$('timetable');
 const corridor=document.body.dataset.corridor||'berlin';
 const query=new URLSearchParams(location.search);
 date.value=query.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(Date.now());
 direction.value=[corridor,'amsterdam'].includes(query.get('direction'))?query.get('direction'):corridor;
 const fmt=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'});
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 let request=0,current=null,expanded=false;
 const important=(s,data)=>s.primary??(s.code==='HGL'||data.trains.some(t=>t.stops.some(x=>x.code===s.code&&x.country==='NL'))||/^(?:Hamburg (?:Hbf|Harburg)|Hamburg-Harburg|Bremen Hbf|Hannover Hbf)$/.test(s.name)||/^Berlin(?:\s|-)/.test(s.name));
 function draw(data){
   const head=node('tr'),station=node('th','Station');station.scope='col';station.colSpan=2;station.className='station';head.append(station);
   const columns=node('colgroup'),stationCol=node('col'),eventCol=node('col');stationCol.className='station-col';eventCol.className='event-col';columns.append(stationCol,eventCol);
   for(const train of data.trains){const th=node('th');th.scope='col';th.title='ICE '+train.number;th.append(node('span','ICE'),node('span',train.number));head.append(th);columns.append(node('col'));}
   table.querySelector('colgroup')?.remove();table.prepend(columns);
   table.tHead.replaceChildren(head);const rows=[];
   const stations=data.stations.filter(s=>expanded||important(s,data));
   for(const [index,s] of stations.entries()){
    const calls=data.trains.map(train=>{const i=train.stops.findIndex(x=>x.code===s.code);if(i<0)return null;return {...train.stops[i],arrival:i===0?null:train.stops[i].arrival,departure:i===train.stops.length-1?null:train.stops[i].departure};});
    const events=[['arrival','a.'],['departure','v.']].filter(([kind])=>calls.some(stop=>stop?.[kind]));
    for(const [row,[kind,label]] of events.entries()){
     const tr=node('tr');tr.className=(s.code==='HGL'?'hengelo':index%2?'alternate':'')+(events.length>1&&kind==='arrival'?' arrival':'');
     if(row===0){const th=node('th',s.name);th.scope='rowgroup';th.rowSpan=events.length;th.className='station';tr.append(th);}
     const event=node('th',label);event.scope='row';event.className='event';event.title=kind==='arrival'?'Aankomst':'Vertrek';tr.append(event);
     for(const stop of calls){const td=node('td'),time=stop?.[kind];
      td.textContent=time?fmt.format(time):'—';td.title=!stop?'Geen halte':time?(kind==='arrival'?'Aankomst':'Vertrek'):'Niet van toepassing';tr.append(td);
     }rows.push(tr);
    }
   }
   table.tBodies[0].replaceChildren(...rows);table.hidden=!data.trains.length;
   $('more').hidden=!data.trains.length||data.stations.every(s=>important(s,data));
   $('more').textContent=expanded?'Toon belangrijkste haltes':'Toon alle haltes';$('more').setAttribute('aria-expanded',String(expanded));
   $('status').textContent=data.trains.length?data.trains.length+' ICE-treinen · a. aankomst · v. vertrek · — geen halte / n.v.t.':'Geen ICE-treinen gevonden voor deze datum en richting.';
 }
 async function load(){
  const seq=++request;table.hidden=true;$('more').hidden=true;$('status').textContent='Dienstregeling ophalen…';$('details').textContent='';
  const params=new URLSearchParams({date:date.value,direction:direction.value});
  history.replaceState(null,'','?'+params);
  try{
   const response=await fetch('/api/ice-'+corridor+'-timetable?'+params,{signal:AbortSignal.timeout(20000)}),data=await response.json();
   if(seq!==request)return;
   if(data.min)date.min=data.min;if(data.max)date.max=data.max;
   if(!response.ok)throw Error(data.error||'Dienstregeling tijdelijk niet beschikbaar.');
   current=data;draw(data);
   $('details').textContent='Bron: NDOV IFF · bijgewerkt '+new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'}).format(new Date(data.loadedAt))+'. Beschikbaar: '+data.min+' t/m '+data.max+'. Dit zijn dienstregelingstijden, geen actuele vertragingen.';
  }catch(error){if(seq===request)$('status').textContent=error.message;}
 }
 date.addEventListener('change',load);direction.addEventListener('change',load);
 $('more').addEventListener('click',()=>{expanded=!expanded;if(current)draw(current);});
 new ResizeObserver(()=>{if(parent!==window){let target='*';try{target=new URL(document.referrer).origin;}catch{}parent.postMessage({type:'treinbord:hoogte',hoogte:Math.ceil(document.querySelector('.board').getBoundingClientRect().height+8)},target);}}).observe(document.querySelector('.board'));
 setInterval(()=>{if(!document.hidden)void load();},300000);void load();
})();
