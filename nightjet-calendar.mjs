import {unzipSync,zipSync} from 'fflate';
import {validCalendarDate} from './nl-ice-calendar.mjs';
export const nightjetNumbers=['40421','421','403','60403'];
// Reuse the downloaded IFF source, retaining only these Nightjet blocks.
export function buildNightjetCalendar(bytes,loadedAt){
 const allowed=['delivery.dat','footnote.dat','stations.dat','timetbls.dat'];
 const files=unzipSync(bytes,{filter:f=>allowed.includes(f.name)&&f.originalSize<100*1024*1024});
 const read=name=>{if(!files[name])throw Error('IFF-bestand ontbreekt');return new TextDecoder('windows-1252').decode(files[name]);};
 const delivery=read('delivery.dat').trim().split(','),date=s=>s?.slice(4,8)+'-'+s?.slice(2,4)+'-'+s?.slice(0,2);
 const min=date(delivery[1]),max=date(delivery[2]);
 if(!validCalendarDate(min)||!validCalendarDate(max)||min>max)throw Error('Ongeldige IFF-periode');
 const stations=read('stations.dat').split(/[\r\n]+/).filter(l=>l&&!l.startsWith('@')).map(l=>l.split(',').map(f=>f.trim())).filter(f=>f[4]==='NL').map(f=>({code:f[1].toUpperCase(),name:f.at(-1)}));
 const blocks=read('timetbls.dat').split('#').slice(1).filter(b=>b.split(/[\r\n]+/).some(l=>l[0]==='%'&&nightjetNumbers.includes(String(Number(l.slice(1).split(',')[1])))));
 const encoder=new TextEncoder(),subset={};
 for(const name of allowed)subset[name]=encoder.encode(name==='timetbls.dat'?blocks.map(b=>'#'+b).join(''):read(name));
 return {encoding:'utf-8',stations,min,max,loadedAt,archive:Buffer.from(zipSync(subset)).toString('base64')};
}
