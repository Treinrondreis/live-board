(()=>{'use strict';
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 $('date').value=q.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date());$('direction').value=q.get('direction')==='back'?'back':'out';
 let request=0,controller,retryTimer,retries=0,payload=null,allStops=q.get('allStops')==='1';
 function render(){
  $('toggle-stops').textContent=allStops?'Alleen hoofdhaltes tonen':'Alle haltes tonen';$('toggle-stops').setAttribute('aria-pressed',String(allStops));
  if(!payload)return;
  const p=payload,date=p.date,rows=allStops?p.allRows:p.rows;$('results').replaceChildren();
  const group=(trips,start)=>'<table class="west-table"><caption>'+esc(p.title)+' · '+esc(date)+'</caption><thead><tr><th>Station</th>'+trips.map((t,i)=>'<th>Trein '+(start+i+1)+'<small>'+esc(t.operator)+'</small>'+(t.local?'<small class="local-label">'+esc(t.partialLabel||'Vanaf/tot Fort William')+'</small>':'')+'<small>'+esc(t.serviceReference||t.uid||'')+'</small></th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr class="'+esc(row.event)+'"><th>'+esc(row.name)+' <span class="event">'+(row.event==='arrival'?'a.':'v.')+'</span></th>'+row.times.slice(start,start+trips.length).map(t=>'<td>'+esc(t?.time||'—')+(t&&t.date!==date?'<small>'+esc(t.date)+'</small>':'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  if(!p.trips.length)$('results').textContent='Geen trein gevonden in deze bron voor deze datum en richting.';
  for(let i=0;i<p.trips.length;i+=4)$('results').insertAdjacentHTML('beforeend',group(p.trips.slice(i,i+4),i));
  const params=new URLSearchParams({date,direction:p.direction});if(allStops)params.set('allStops','1');history.replaceState(null,'','?'+params);
 }
 async function load(automatic=false){
  clearTimeout(retryTimer);if(!automatic)retries=0;controller?.abort();controller=new AbortController();const current=++request;
  const date=$('date').value,direction=$('direction').value,params=new URLSearchParams({date,direction});payload=null;$('status').textContent='Dienstregeling laden…';$('results').replaceChildren();
  try{
   const r=await fetch('/api/glasgow-mallaig-timetable?'+params,{signal:controller.signal}),p=await r.json();if(current!==request)return;
   if(p.meta){$('date').min=p.meta.start;$('date').max=p.meta.end;}
   if(!r.ok){if(r.status===503&&retries++<12)retryTimer=setTimeout(()=>void load(true),5000);throw Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.');}
   $('title').textContent=p.title;$('status').textContent=p.trips.length+' treinen · '+p.date+'. '+p.notice;
   payload=p;render();
   $('details').textContent='Bronversie '+p.meta.version+' · bijgewerkt '+new Date(p.meta.built).toLocaleString('nl-NL')+' · dekking '+p.meta.start+' t/m '+p.meta.end+'. Geplande tijden; realtime-uitval en vertraging staan op het vertrekbord.';
  }catch(e){if(current===request&&e.name!=='AbortError')$('status').textContent=e.message;}
 }
 document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();void load();});$('date').addEventListener('change',()=>void load());$('direction').addEventListener('change',()=>void load());$('toggle-stops').addEventListener('click',()=>{allStops=!allStops;render();});render();void load();
})();
