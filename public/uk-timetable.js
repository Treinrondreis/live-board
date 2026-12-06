(()=>{'use strict';
 const $=id=>document.getElementById(id),params=new URLSearchParams(location.search),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const names=['London Paddington',"London King's Cross",'London Euston','London Waterloo','York','Newcastle','Edinburgh Waverley','Edinburgh Haymarket','Inverness','Fort William','Glasgow Central','Glasgow Queen Street','Kyle of Lochalsh','Brighton','Bath Spa','Bristol Temple Meads','Cardiff Central','Penzance','Aberdeen','Mallaig','Carlisle'];
 $('stations').innerHTML=names.map(n=>'<option value="'+esc(n)+'"></option>').join('');
 $('station').value=params.get('station')||'London Paddington';$('destination').value=params.get('to')||'';$('date').value=params.get('date')||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short'}).format(new Date());
 let offset=0,busy=false,token=0;
 const time=(v,date)=>v?esc(v.time)+(v.date!==date?' <small>'+esc(v.date)+'</small>':''):'—';
 async function load(append=false){
  if(busy)return;busy=true;const request=++token;$('more').disabled=true;$('status').textContent='Dienstregeling laden…';
  if(!append){offset=0;$('results').replaceChildren();$('more').hidden=true;}
  const q=new URLSearchParams({station:$('station').value,date:$('date').value,offset:String(offset),limit:'50'});if($('destination').value)q.set('to',$('destination').value);
  try{
   const r=await fetch('/api/uk-timetable?'+q),p=await r.json();if(request!==token)return;
   if(p.meta){$('date').min=p.meta.start;$('date').max=p.meta.end;$('details').textContent='Bronversie '+p.meta.version+' · bijgewerkt '+new Date(p.meta.built).toLocaleString('nl-NL')+' · dekking '+p.meta.start+' t/m '+p.meta.end;}
   if(!r.ok)throw Error(p.error||'Dienstregeling tijdelijk niet beschikbaar.');
   const liveSlug=({'KGX':'london-kings-cross','WAT':'london-waterloo','CDF':'cardiff-central','PAD':'london-paddington','YRK':'york','INV':'inverness','FTW':'fort-william','NCL':'newcastle','EDB':'edinburgh-waverley','GLC':'glasgow-central','GLQ':'glasgow-queen-street','HYM':'edinburgh-haymarket','KYL':'kyle-of-lochalsh','BTN':'brighton','BTH':'bath-spa','BRI':'bristol-temple-meads','PNZ':'penzance'})[p.station.code];$('live-link').hidden=!liveSlug;if(liveSlug)$('live-link').href='/embed/'+liveSlug;
   $('status').textContent=p.total+' ritten op '+p.date+'. '+p.notice;
   for(const t of p.trips){const d=document.createElement('details');d.className='uk-trip';d.innerHTML='<summary><span class="departure">'+esc(t.departure.time)+'</span><span>'+esc(t.destination)+'</span><span class="operator">'+esc(t.operator)+'</span></summary><p class="uk-ref">Ritreferentie '+esc(t.serviceReference||t.uid||t.tripId)+' · dienstregelingsdag '+esc(t.serviceDate)+'</p><table><thead><tr><th>Station</th><th>Aankomst</th><th>Vertrek</th></tr></thead><tbody>'+t.stops.map((s,i)=>'<tr><th>'+esc(s.name)+(!s.boarding&&!s.alighting?' (operationele stop)':'')+'</th><td>'+time(i?s.arrival:null,p.date)+'</td><td>'+time(i<t.stops.length-1?s.departure:null,p.date)+'</td></tr>').join('')+'</tbody></table>';$('results').append(d);}
   offset+=p.trips.length;$('more').hidden=!p.hasMore;
   const saved=new URLSearchParams(q);saved.delete('offset');saved.delete('limit');history.replaceState(null,'','?'+saved);
  }catch(e){$('status').textContent=e.message;}finally{busy=false;$('more').disabled=false;}
 }
 document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();void load();});$('more').addEventListener('click',()=>void load(true));$('date').addEventListener('change',()=>void load());void load();
})();
