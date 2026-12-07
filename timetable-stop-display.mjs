// Display projection only. Never remove arrival/departure data from source trips.
const timestamp=value=>{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value?.date||'')||!/^\d{2}:[0-5]\d$/.test(value?.time||''))return NaN;
 const t=Date.parse(value.date+'T'+value.time+':00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value.date?t:NaN;
};
function choice(arrival,departure,trip){
 if(!arrival)return departure?'departure':null;if(!departure)return 'arrival';
 const a=timestamp(arrival),d=timestamp(departure),start=timestamp(trip?.departure),end=timestamp(trip?.arrival);
 // Unknown/contradictory clocks and dwells of exactly five minutes stay intact.
 if(![a,d,start,end].every(Number.isFinite)||d<a||d-a>=5*60000||end<=start||a<start||d>end)return 'both';
 // Compare the stop's scheduled midpoint with the selected journey's midpoint.
 // Arrival wins an exact tie. Dates are included for overnight journeys.
 return a+d<start+end?'departure':'arrival';
}
export function compactStopRows(rows,trips){
 const result=[];
 for(let i=0;i<rows.length;i++){
  const a=rows[i],d=rows[i+1];
  if(a.event!=='arrival'||d?.event!=='departure'||a.code!==d.code){result.push(a);continue;}i++;
  const choices=trips.map((trip,index)=>choice(a.times[index],d.times[index],trip));
  if(choices.includes('both')){
   for(const row of [a,d])result.push({...row,times:row.times.map((time,index)=>choices[index]==='both'||choices[index]===row.event?time:null)});
  }else{
   const events=[...new Set(choices.filter(Boolean))],event=events.length===1?events[0]:events.length?'mixed':'none';
   result.push({...a,event,times:choices.map((kind,index)=>kind?{...(kind==='arrival'?a:d).times[index],event:kind}:null)});
  }
 }
 return result;
}
