(()=>{'use strict';
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 $('date').value=q.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date());$('direction').value=q.get('direction')==='back'?'back':'out';
 let request=0,controller,retryTimer,retries=0;
 async function load(automatic=false){
  clearTimeout(retryTimer);if(!automatic)retries=0;controller?.abort();controller=new AbortController();const current=++request;
  const date=$('date').value,direction=$('direction').value,params=new URLSearchParams({date,direction});$('status').textContent='Dienstregeling laden…';$('results').replaceChildren();
  try{
   const r=await fetch('/api/glasgow-mallaig-timetable?'+params,{signal:controller.signal}),p=await r.json();if(current!==request)return;
   if(p.meta){$('date').min=p.meta.start;$('date').max=p.meta.end;}
   if(!r.ok){if(r.status===503&&retries++<12)retryTimer=setTimeout(()=>void load(true),5000);throw Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.');}
   $('title').textContent=p.title;$('status').textContent=p.trips.length+' treinen · '+p.date+'. '+p.notice;
   const group=(trips,start)=>'<table class="west-table"><caption>'+esc(p.title)+' · '+esc(p.date)+'</caption><thead><tr><th>Station</th>'+trips.map((t,i)=>'<th>Trein '+(start+i+1)+'<small>'+esc(t.operator)+'</small><small>'+esc(t.serviceReference||t.uid||'')+'</small></th>').join('')+'</tr></thead><tbody>'+p.rows.map(row=>'<tr class="'+esc(row.event)+'"><th>'+esc(row.name)+' <span class="event">'+(row.event==='arrival'?'a.':'v.')+'</span></th>'+row.times.slice(start,start+trips.length).map(t=>'<td>'+esc(t?.time||'—')+(t&&t.date!==date?'<small>'+esc(t.date)+'</small>':'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
   if(!p.trips.length)$('results').textContent='Geen doorgaande trein gevonden in deze bron voor deze datum en richting.';
   // Small column groups fit a narrow embed without horizontal scrolling.
   for(let i=0;i<p.trips.length;i+=4)$('results').insertAdjacentHTML('beforeend',group(p.trips.slice(i,i+4),i));
   $('details').textContent='Bronversie '+p.meta.version+' · bijgewerkt '+new Date(p.meta.built).toLocaleString('nl-NL')+' · dekking '+p.meta.start+' t/m '+p.meta.end+'. Geplande tijden; realtime-uitval en vertraging staan op het vertrekbord.';
   history.replaceState(null,'','?'+params);
  }catch(e){if(current===request&&e.name!=='AbortError')$('status').textContent=e.message;}
 }
 document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();void load();});$('date').addEventListener('change',()=>void load());$('direction').addEventListener('change',()=>void load());void load();
})();
