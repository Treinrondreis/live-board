import {aliasesFor,normalizeStation} from './public/train-report-config.mjs';

const localDay = ms => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short'}).format(ms);

// Reuse the compact 90-day realization archive. No provider request, estimates,
// timetable-as-zero or aliases between the through train and its Luleå portion.
export function swedishReportRows(records,selection,now=Date.now()) {
  const stations=new Set(aliasesFor(selection.station)),numbers=new Set(selection.group.trains),rows=[];
  for(const record of records){
    const planned=Number(record.planned_at),actual=record.actual_at==null?null:Number(record.actual_at);
    const observed=Number(record.source_modified_at||record.collected_at),cancelled=Number(record.cancelled)===1;
    const station=normalizeStation(String(record.station_name||'')),number=String(record.train_number);
    if(!stations.has(station)||!numbers.has(number)||!['arrival','departure'].includes(record.event_mode)||
       !Number.isFinite(planned)||planned<=0||planned>now||!Number.isFinite(observed)||observed<=0||
       (!cancelled&&(!Number.isFinite(actual)||actual<=0||actual>now)))continue;
    const date=localDay(planned);if(date<selection.from||date>selection.to)continue;
    const event={date,number,category:'SJ',source:'Trafikverket',station:record.station_name,
      mode:record.event_mode,planned,observedAt:observed,actual:cancelled?null:actual,
      cancelled,realtime:true,delay:cancelled?null:Math.round((actual-planned)/60000)};
    rows.push({event_date:date,train_number:number,category:'SJ',station,source:'Trafikverket',
      event_mode:record.event_mode,last_seen:observed,measured_at:observed,
      payload:JSON.stringify(event),measured_payload:JSON.stringify(event)});
  }
  return rows;
}

export async function readSwedishReportRows(q,selection,now) {
  // Use the existing train/planned index. The broad UTC bounds include local
  // midnight across DST; exact planned local dates are checked above.
  const args=[Date.parse(selection.from)-3*3600000,Date.parse(selection.to)+27*3600000];
  const bind=values=>values.map(value=>{args.push(value);return '$'+args.length;}).join(',');
  const numbers=bind(selection.group.trains),stations=bind(aliasesFor(selection.station));
  const records=await q(`SELECT train_number,station_name,event_mode,planned_at,actual_at,cancelled,source_modified_at,collected_at
    FROM swedish_train_realizations WHERE planned_at >= $1 AND planned_at <= $2
    AND train_number IN (${numbers}) AND LOWER(station_name) IN (${stations})`,args);
  return swedishReportRows(records,selection,now);
}
