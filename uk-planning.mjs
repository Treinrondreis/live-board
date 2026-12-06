import {darwinStations} from './darwin-board.mjs';
import {ukNorm} from './uk-timetable-db.mjs';
import {ukTimetableSource} from './uk-timetable-source.mjs';
const names=new Set([...Object.values(darwinStations).flatMap(s=>[ukNorm(s.name),ukNorm(s.crs)]),...['London Euston',"London King's Cross",'London Kings Cross','London Waterloo','Cardiff Central','Edinburgh','Stirling','Oban','Perth','Pitlochry','Kingussie'].map(ukNorm)]);
export const ukEligible=leg=>(leg.transport_type||'train')==='train'&&(['GB','UK'].includes(leg.from_country)&&['GB','UK'].includes(leg.to_country)||names.has(ukNorm(leg.from_station))&&names.has(ukNorm(leg.to_station)));
export function createUkPlanningSource({source=ukTimetableSource,now=Date.now}={}){return {async lookup(leg){
 if(!ukEligible(leg))return {reason:'Geen Britse ritselectie',sources:[]};
 const result=await source.query({station:leg.from_station,to:leg.to_station,date:leg.travel_date,limit:100,includeStops:false});
 const p=result.payload,meta=p.meta;
 const evidence=meta?[JSON.stringify({source:'GB Transit / RDG',feed_version:meta.version,source_modified:meta.built,downloaded_at:new Date(now()).toISOString(),valid_from:meta.start,valid_until:meta.end,planned_only:true,train_number_not_compared:true})]:[];
 if(result.status!==200)return {reason:p.error,sources:evidence};
 if(p.holidayUnverified)return {reason:'Britse feestdagafwijkingen zijn niet bevestigd; controleer bij de vervoerder.',sources:evidence};
 if(p.hasMore)return {reason:'Te veel Britse ritten voor een eenduidige controle; handmatig beoordelen.',sources:evidence};
 const matches=p.trips.filter(t=>t.departure.date===leg.travel_date&&t.departure.time===leg.departure_time&&t.arrival?.date===(leg.arrival_date||leg.travel_date)&&t.arrival.time===leg.arrival_time);
 if(matches.length!==1)return {reason:matches.length?'Meerdere Britse ritten met dezelfde tijden; handmatig beoordelen.':'Geen eenduidige Britse rit met dezelfde stations, datum en tijden. Mogelijke wijziging of ontbrekende dekking; niet automatisch opgeheven.',sources:evidence};
 const t=matches[0];if(t.holidayUnverified)return {reason:'Britse rit of dienstregelingsdag raakt een niet bevestigde feestdag; controleer bij de vervoerder.',sources:evidence};
 return {reason:'Geplande Britse stations, datum en tijden bevestigd; ritnummer niet afzonderlijk vergeleken.',observation:{departure_date:t.departure.date,departure_time:t.departure.time,arrival_date:t.arrival.date,arrival_time:t.arrival.time,train_number:leg.train_number||'',source:'GB Transit / RDG',observed_at:meta.built,cancelled:false,connection_broken:false,backup_communicated:false},sources:[...evidence,JSON.stringify({source:'GB Transit / RDG',downloaded_at:new Date(now()).toISOString(),trip_id:t.tripId,uid:t.uid,service_date:t.serviceDate,service_reference:t.serviceReference,planned_only:true,train_number_not_compared:true})]};
 }};}
