(()=>{'use strict';
 const titles={'brussel-lyon':'Brussel – Lyon','brussel-montpellier':'Brussel – Montpellier en verder','basel-milaan':'Basel – Milaan','hamburg-kopenhagen':'Hamburg – Kopenhagen'};
 const sources={sncf:['SNCF','https://ressources.data.sncf.com/'],oebb:['ÖBB / Scotty','https://fahrplan.oebb.at/'],dk:['Rejseplanen','https://labs.rejseplan.dk/']};
 const $=id=>document.getElementById(id),route=location.pathname.split('/').filter(Boolean).at(-1),q=new URLSearchParams(location.search),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const title=titles[route]||'Dienstregeling',back=title.split(' – ').reverse().join(' – ');$('title').textContent=title;document.title=title;
 $('direction').options[0].textContent=title;$('direction').options[1].textContent=back;
 $('date').value=q.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short'}).format(new Date());$('direction').value=q.get('direction')==='back'?'back':'out';
 let request=0,controller,timer,retries=0,startedAt=0;
 const retry=current=>{if(retries++<60&&Date.now()-startedAt<300000)timer=setTimeout(()=>{if(current===request)void load(true);},5000);};
 const clock=(t,date)=>t?esc(t.time)+(t.date!==date?'<small>'+esc(t.date.split('-').reverse().join('-'))+'</small>':''):'—';
 async function load(automatic=false){
  clearTimeout(timer);if(!automatic){retries=0;startedAt=Date.now();}controller?.abort();controller=new AbortController();const current=++request;
  const date=$('date').value,direction=$('direction').value;$('status').textContent='Dienstregeling laden…';$('results').replaceChildren();$('source').replaceChildren();
  try{
   const r=await fetch('/api/europe-timetable?'+new URLSearchParams({route,date,direction}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}),p=await r.json().catch(()=>({error:'Dienstregeling tijdelijk niet beschikbaar.'}));if(current!==request)return;
   if(!r.ok){if([502,503,504].includes(r.status))retry(current);throw Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.');}
   $('title').textContent=direction==='back'?back:title;document.title=$('title').textContent;$('status').textContent=p.trips.length?p.trips.length+' '+(p.trips.length===1?'trein':'treinen'):'Geen rechtstreekse treinen in deze bron.';
   for(let start=0;start<p.trips.length;start+=4){const trips=p.trips.slice(start,start+4);$('results').insertAdjacentHTML('beforeend','<table class="west-table" style="--trains:'+trips.length+'"><caption>'+esc(date.split('-').reverse().join('-'))+'</caption><thead><tr><th>Halte</th>'+trips.map(t=>'<th>'+esc(t.label||'Trein')+'</th>').join('')+'</tr></thead><tbody>'+p.rows.map(row=>'<tr class="'+esc(row.event)+'"><th>'+esc(row.name)+(row.event==='arrival'||row.event==='departure'?' <span class="event">'+(row.event==='arrival'?'a.':'v.')+'</span>':'')+'</th>'+row.times.slice(start,start+4).map(t=>'<td>'+clock(t,date)+(row.event==='mixed'&&t?' <span class="event">'+(t.event==='arrival'?'a.':'v.')+'</span>':'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>');}
   const source=sources[p.meta.source];if(source)$('source').innerHTML='Geplande tijden · <a target="_blank" rel="noopener" href="'+source[1]+'">'+source[0]+'</a>';
   history.replaceState(null,'','?'+new URLSearchParams({date,direction}));
  }catch(e){if(current===request&&e.name!=='AbortError'){if(['TimeoutError','TypeError'].includes(e.name)){retry(current);$('status').textContent='Dienstregeling tijdelijk niet beschikbaar.';}else $('status').textContent=e.message;}}
 }
 document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();void load();});$('date').addEventListener('change',()=>void load());$('direction').addEventListener('change',()=>void load());void load();
})();
