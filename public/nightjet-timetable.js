(()=>{'use strict';
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search),titles={'40421':'Amsterdam – Wien','40490':'Wien – Amsterdam','403':'Amsterdam – Zürich','402':'Zürich – Amsterdam'},esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 $('date').value=q.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(new Date());$('train').value=Object.hasOwn(titles,q.get('train'))?q.get('train'):'40421';
 let sequence=0,controller,timer,retries=0;
 const clock=(t,date)=>t?(t.cancelled?'✕':esc(t.time))+(t.date!==date?'<small class="day-offset" title="'+esc(t.date.split('-').reverse().join('-'))+'">+'+Math.round((Date.parse(t.date)-Date.parse(date))/86400000)+'</small>':''):'—';
 async function load(automatic=false){
  clearTimeout(timer);if(!automatic)retries=0;controller?.abort();controller=new AbortController();const current=++sequence,date=$('date').value,train=$('train').value;
  $('title').textContent='NJ '+train+' · '+titles[train];document.title=$('title').textContent;$('status').textContent='Dienstregeling laden…';$('results').setAttribute('aria-busy','true');
  try{
   const response=await fetch('/api/nightjet-timetable?'+new URLSearchParams({train,date}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])}),p=await response.json().catch(()=>({error:'Dienstregeling tijdelijk niet beschikbaar.'}));if(current!==sequence)return;
   if(!response.ok)throw Object.assign(Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.'),{retry:[502,503,504].includes(response.status)});
   if(p.train!==train||p.date!==date||!Array.isArray(p.trips)||!Array.isArray(p.tables))throw Error('Dienstregeling tijdelijk niet beschikbaar.');
   const shortened=p.trips.filter(t=>t.shortened);$('status').textContent=shortened.length?shortened.map(t=>t.stops[0].name+' → '+t.stops.at(-1).name).join(' · '):p.trips.length?'':'Geen dienstregeling voor dit treinnummer en deze datum gevonden.';
   $('results').innerHTML=p.tables.map(({trip:t,rows})=>'<table class="west-table" style="--trains:1"><caption>'+esc(date.split('-').reverse().join('-'))+'</caption><thead><tr><th>Halte</th><th>'+esc(t.label)+(t.cancelled?'<small>Opgeheven</small>':'')+'</th></tr></thead><tbody>'+rows.map(row=>'<tr class="'+esc(row.event)+'"><th>'+esc(row.name)+(row.event==='arrival'||row.event==='departure'?' <span class="event">'+(row.event==='arrival'?'a.':'v.')+'</span>':'')+'</th><td>'+clock(row.times[0],date)+'</td></tr>').join('')+'</tbody></table>').join('');
   $('source').innerHTML=(p.meta.stale?'Laatst bekende geplande tijden':'Geplande tijden')+' · <a target="_blank" rel="noopener" href="https://fahrplan.oebb.at/">ÖBB / Scotty</a>';
   history.replaceState(null,'','?'+new URLSearchParams({train,date}));
  }catch(e){if(current!==sequence||e.name==='AbortError')return;$('results').replaceChildren();$('source').replaceChildren();$('status').textContent=['TimeoutError','TypeError'].includes(e.name)?'Dienstregeling tijdelijk niet beschikbaar.':e.message;if(e.retry||['TimeoutError','TypeError'].includes(e.name)){if(retries++<3)timer=setTimeout(()=>{if(current===sequence)void load(true);},[2000,5000,15000][retries-1]);}}
  finally{if(current===sequence)$('results').removeAttribute('aria-busy');}
 }
 document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();void load();});for(const id of ['date','train'])$(id).addEventListener('change',()=>void load());void load();
})();
