(()=>{
 const $=id=>document.getElementById(id),date=$('date'),direction=$('direction'),table=$('timetable');
 const query=new URLSearchParams(location.search);
 date.value=query.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(Date.now());
 direction.value=['berlin','amsterdam'].includes(query.get('direction'))?query.get('direction'):'berlin';
 const fmt=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'});
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 let request=0;
 async function load(){
  const seq=++request;table.hidden=true;$('status').textContent='Dienstregeling ophalen…';$('details').textContent='';
  const params=new URLSearchParams({date:date.value,direction:direction.value});
  history.replaceState(null,'','?'+params);
  try{
   const response=await fetch('/api/ice-berlin-timetable?'+params,{signal:AbortSignal.timeout(20000)}),data=await response.json();
   if(seq!==request)return;
   if(data.min)date.min=data.min;if(data.max)date.max=data.max;
   if(!response.ok)throw Error(data.error||'Dienstregeling tijdelijk niet beschikbaar.');
   const head=node('tr'),station=node('th','Station');station.scope='col';station.colSpan=2;station.className='station';head.append(station);
   for(const train of data.trains){const th=node('th','ICE '+train.number);th.scope='col';th.append(node('small',train.from+' → '+train.to));head.append(th);}
   table.tHead.replaceChildren(head);const rows=[];
   for(const [index,s] of data.stations.entries()){
    for(const [kind,label] of [['arrival','a.'],['departure','v.']]){
     const tr=node('tr');tr.className=(s.code==='HGL'?'hengelo':index%2?'alternate':'')+(kind==='arrival'?' arrival':'');
     if(kind==='arrival'){const th=node('th',s.name);th.scope='rowgroup';th.rowSpan=2;th.className='station';tr.append(th);}
     const event=node('th',label);event.scope='row';event.className='event';event.title=kind==='arrival'?'Aankomst':'Vertrek';tr.append(event);
     for(const train of data.trains){const stop=train.stops.find(x=>x.code===s.code),td=node('td'),time=stop?.[kind];
      td.textContent=time?fmt.format(time):'—';td.title=!stop?'Geen halte':time?(kind==='arrival'?'Aankomst':'Vertrek'):'Niet van toepassing';tr.append(td);
     }rows.push(tr);
    }
   }
   table.tBodies[0].replaceChildren(...rows);table.hidden=!data.trains.length;
   $('status').textContent=data.trains.length?data.trains.length+' ICE-treinen · a. aankomst · v. vertrek · — geen halte / niet van toepassing':'Geen ICE-treinen met een stop in Hengelo gevonden voor deze datum en richting.';
   $('details').textContent='Bron: NDOV IFF · bijgewerkt '+new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'}).format(new Date(data.loadedAt))+'. Beschikbaar: '+data.min+' t/m '+data.max+'. Dit zijn dienstregelingstijden, geen actuele vertragingen.';
  }catch(error){if(seq===request)$('status').textContent=error.message;}
 }
 date.addEventListener('change',load);direction.addEventListener('change',load);
 new ResizeObserver(()=>{if(parent!==window){let target='*';try{target=new URL(document.referrer).origin;}catch{}parent.postMessage({type:'treinbord:hoogte',hoogte:Math.ceil(document.querySelector('.board').getBoundingClientRect().height+8)},target);}}).observe(document.querySelector('.board'));
 setInterval(()=>{if(!document.hidden)void load();},300000);void load();
})();
