(()=>{'use strict';
 const titles={'inverness-kyle-fort-william':'Inverness – Kyle – Fort William','inverness-newcastle':'Inverness – Newcastle','edinburgh-newcastle':'Edinburgh – Newcastle','portree-armadale-mallaig':'Portree – Armadale – Mallaig'};
 const $=id=>document.getElementById(id),route=location.pathname.split('/').filter(Boolean).at(-1),q=new URLSearchParams(location.search),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const title=titles[route]||'Dienstregeling';$('title').textContent=title;document.title=title;
 $('direction').options[0].textContent=title;$('direction').options[1].textContent=title.split(' – ').reverse().join(' – ');
 $('date').value=q.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date());$('direction').value=q.get('direction')==='back'?'back':'out';
 let request=0,controller,timer,retries=0,startedAt=0;
 const retry=current=>{if(retries++<60&&Date.now()-startedAt<300000)timer=setTimeout(()=>{if(current===request)void load(true);},5000);};
 const clock=(t,date)=>t?esc(t.time)+(t.date!==date?'<small>'+esc(t.date)+'</small>':''):'—';
 const label=leg=>(leg.mode==='bus'?'Bus '+(leg.line||''):leg.mode==='ferry'?'Boot':leg.operator||'Trein');
 async function load(automatic=false){
  clearTimeout(timer);if(!automatic){retries=0;startedAt=Date.now();}controller?.abort();controller=new AbortController();const current=++request;
  const date=$('date').value,direction=$('direction').value;$('status').textContent='Dienstregeling laden…';$('results').replaceChildren();
  try{
   const r=await fetch('/api/uk-route-timetable?'+new URLSearchParams({route,date,direction}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}),p=await r.json().catch(()=>({error:'Dienstregeling tijdelijk niet beschikbaar.'}));if(current!==request)return;
   if(p.meta?.start)$('date').min=p.meta.start;if(p.meta?.end)$('date').max=p.meta.end;
   if(!r.ok){if([502,503,504].includes(r.status))retry(current);throw Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.');}
   $('title').textContent=p.title;document.title=p.title;$('status').textContent=p.trips.length?(p.trips.length+' '+(p.route==='inverness-newcastle'||p.route==='edinburgh-newcastle'?(p.trips.length===1?'trein':'treinen'):(p.trips.length===1?'verbinding':'verbindingen'))):'Geen rechtstreekse ritten in deze bron.';
   if(p.holidayUnverified)$('status').textContent+=' Feestdag: tijden controleren.';
   for(let start=0;start<p.trips.length;start+=4){const trips=p.trips.slice(start,start+4);$('results').insertAdjacentHTML('beforeend','<table class="west-table" style="--trains:'+trips.length+'"><caption>'+esc(p.date.split('-').reverse().join('-'))+'</caption><thead><tr><th>Halte</th>'+trips.map((t,i)=>'<th>Rit '+(start+i+1)+t.legs.map(l=>'<small>'+esc(label(l))+'</small>').join('')+(t.connection===null?'<small>Geen aansluiting</small>':'')+'</th>').join('')+'</tr></thead><tbody>'+p.rows.map(row=>'<tr class="'+(row.event==='transfer'?'wait':esc(row.event))+'"><th>'+esc(row.name)+(row.event==='transfer'?'':' <span class="event">'+(row.event==='arrival'?'a.':'v.')+'</span>')+'</th>'+row.times.slice(start,start+4).map(t=>'<td>'+(row.event==='transfer'?(t?esc(t.minutes)+' min':'—'):clock(t,date))+'</td>').join('')+'</tr>').join('')+'</tbody></table>');}
   history.replaceState(null,'','?'+new URLSearchParams({date,direction}));
  }catch(e){if(current===request&&e.name!=='AbortError'){if(['TimeoutError','TypeError'].includes(e.name)){retry(current);$('status').textContent='Dienstregeling tijdelijk niet beschikbaar.';}else $('status').textContent=e.message;}}
 }
 document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();void load();});$('date').addEventListener('change',()=>void load());$('direction').addEventListener('change',()=>void load());void load();
})();
