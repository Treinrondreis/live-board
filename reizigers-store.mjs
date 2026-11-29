import {analyticsQuery} from './train-analytics.mjs';
import {trainIdentity} from './reizigers-gtfsrt.mjs';

// Existing operational archives only: SELECT queries, no itinerary/control writes.
export async function travellerMeasurements(legs){
 const numbers=[...new Set(legs.flatMap(l=>trainIdentity(l.train_number).numbers))];if(!numbers.length)return [];
 const begin=Math.min(...legs.map(l=>Date.parse(l.travel_date)))-86400000,end=Math.max(...legs.map(l=>Date.parse(l.arrival_date||l.travel_date)))+2*86400000;
 const placeholders=numbers.map((_,i)=>'$'+(i+1)).join(','),args=[...numbers,begin,end];
 const rows=await analyticsQuery('SELECT measured_payload,measured_at FROM train_stop_summaries WHERE train_number IN ('+placeholders+') AND planned >= $'+(numbers.length+1)+' AND planned < $'+(numbers.length+2)+' AND measured_payload IS NOT NULL ORDER BY measured_at DESC LIMIT 10001',args);
 if(rows.length>10000)throw Error('Measurement selection too large');
 const out=rows.map(r=>({...JSON.parse(r.measured_payload),observedAt:Number(r.measured_at)}));
 const days=legs.flatMap(l=>[l.travel_date,l.arrival_date||l.travel_date]).sort(),from=new Date(Date.parse(days[0])-86400000).toISOString().slice(0,10),through=days.at(-1);
 const snapshots=await analyticsQuery('SELECT state_json FROM journey_archive WHERE train_number IN ('+placeholders+') AND service_date >= $'+(numbers.length+1)+' AND service_date <= $'+(numbers.length+2),[...numbers,from,through]);
 for(const row of snapshots){const s=JSON.parse(row.state_json),route=(s.stops||[]).filter(x=>x.inLatestPlan!==false).map(x=>x.station);
  for(const stop of s.stops||[]){if(stop.inLatestPlan===false)continue;for(const mode of ['arrival','departure']){const e=stop[mode],m=e?.realized||e?.realtime;if(!m)continue;
   out.push({source:m.source||s.archiveSource||'NDOV',number:s.trainNumber,category:s.category,station:stop.station,mode,planned:e.planning?.time||e.original?.time,expected:e.realtime?.expectedTime,actual:e.realized?.time||null,realtime:true,cancelled:m.cancelled===true,observedAt:m.sourceTimestamp||m.recordedAt,route,runId:s.journeyId,serviceDate:s.serviceDate,platform:m.platform});
  }}
 }
 return out;
}
