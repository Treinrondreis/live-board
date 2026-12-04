import {unzipSync,zipSync} from 'fflate';
import {iceTimetableNumbers} from './ice-timetable-config.mjs';

export const validCalendarDate=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;

// Retain the source calendar and only Dutch ICE blocks, not one copy of every
// journey for every day. Reuse the already downloaded NDOV archive.
export function buildDutchIceCalendar(bytes,loadedAt){
 const allowed=['delivery.dat','footnote.dat','stations.dat','timetbls.dat'];
 const files=unzipSync(bytes,{filter:f=>allowed.includes(f.name)&&f.originalSize<100*1024*1024});
 const read=name=>{if(!files[name])throw Error('IFF-bestand ontbreekt');return new TextDecoder('windows-1252').decode(files[name]);};
 const delivery=read('delivery.dat').trim().split(','),date=s=>s?.slice(4,8)+'-'+s?.slice(2,4)+'-'+s?.slice(0,2);
 const min=date(delivery[1]),max=date(delivery[2]);
 if(!validCalendarDate(min)||!validCalendarDate(max)||min>max)throw Error('Ongeldige IFF-periode');
 const stations=read('stations.dat').split(/[\r\n]+/).filter(l=>l&&!l.startsWith('@')).map(l=>l.split(',').map(f=>f.trim())).filter(f=>f[4]==='NL').map(f=>({code:f[1].toUpperCase(),name:f.at(-1)}));
 const dutchCodes=new Set(stations.map(s=>s.code));
 const numbers=new Set(iceTimetableNumbers);
 const blocks=read('timetbls.dat').split('#').slice(1).filter(b=>{
  const lines=b.split(/[\r\n]+/),code=l=>l.slice(1).split(',')[0].trim().toUpperCase();
  const selectedNumber=lines.some(l=>l[0]==='%'&&numbers.has(String(Number(l.slice(1).split(',')[1]))));
  return lines.some(l=>l[0]==='&'&&code(l)==='ICE')&&(selectedNumber||lines.some(l=>['>','+','<'].includes(l[0])&&dutchCodes.has(code(l))));
 });
 if(!blocks.length)throw Error('Geen Nederlandse ICE-dienstregeling');
 // Encode the reduced text as UTF-8, explicitly decoded by the existing parser.
 const encoder=new TextEncoder(),subset={};
 for(const name of allowed)subset[name]=name==='timetbls.dat'?encoder.encode(blocks.map(b=>'#'+b).join('')):encoder.encode(read(name));
 return {format:3,encoding:'utf-8',stations,min,max,loadedAt,archive:Buffer.from(zipSync(subset)).toString('base64')};
}

// Bound both retained dates and queued work. Concurrent requests for the same
// date share one parse, both directions reuse that result, and parsing is serial.
export function createDutchIceDateCache(parseDate,{maxDates=8,maxPending=4}={}){
 let source=null,tail=Promise.resolve();const cache=new Map(),pending=new Map();
 return async(calendar,date)=>{
  if(!calendar?.archive)return calendar||null; // Previous cache during startup.
  const meta={min:calendar.min,max:calendar.max,loadedAt:calendar.loadedAt};
  if(!validCalendarDate(date)||date<meta.min||date>meta.max)return {...meta,journeys:[]};
  if(source!==calendar){source=calendar;cache.clear();pending.clear();}
  if(cache.has(date)){const result=cache.get(date);cache.delete(date);cache.set(date,result);return result;}
  if(pending.has(date))return pending.get(date);
  if(pending.size>=maxPending)throw Error('Dienstregeling wordt verwerkt');
  const work=tail.catch(()=>{}).then(async()=>{
   const result={...meta,journeys:await parseDate(calendar,date)};
   if(source===calendar){cache.set(date,result);while(cache.size>maxDates)cache.delete(cache.keys().next().value);}
   return result;
  }).finally(()=>{if(pending.get(date)===work)pending.delete(date);});
  pending.set(date,work);tail=work;return work;
 };
}
