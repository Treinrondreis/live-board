export const reportGroups = [
  {id:'berlin-west',title:'ICE Amsterdam – Berlijn',direction:'Richting Amsterdam',trains:['240','146','144','140'],stations:['Amsterdam Centraal','Amersfoort Centraal','Deventer','Hengelo','Bad Bentheim']},
  {id:'berlin-east',title:'ICE Amsterdam – Berlijn',direction:'Richting Berlijn',trains:['141','145','147','241'],stations:['Berlin Hbf','Berlin Gesundbrunnen','Hannover Hbf','Hamburg Harburg','Osnabrück Hbf','Bad Bentheim']},
  {id:'hannover-east',title:'ICE Amsterdam – Hannover',direction:'Richting Hannover',trains:['143','149'],season:{calendarFrom:'2026-12-13',calendarTo:'2027-12-11',from:'2027-02-06',to:'2027-05-13',trains:['153','143','155','147','149','241']},extraTrains:['243'],stations:['Hannover Hbf','Osnabrück Hbf','Bad Bentheim','Hengelo','Deventer','Amersfoort Centraal','Amsterdam Centraal'],eventModes:{'Hannover Hbf':'arrival','Amsterdam Centraal':'departure'},note:'6 februari t/m 13 mei 2027: de tijdelijke ICE-reeks verschijnt in deze tabel.'},
  {id:'hannover-west',title:'ICE Amsterdam – Hannover',direction:'Richting Amsterdam',trains:['148','142'],season:{calendarFrom:'2026-12-13',calendarTo:'2027-12-11',from:'2027-02-06',to:'2027-05-13',trains:['13440','148','156','154','142','13442']},extraTrains:['242','240','146','144','140'],stations:['Hannover Hbf','Osnabrück Hbf','Bad Bentheim','Hengelo','Deventer','Amersfoort Centraal','Amsterdam Centraal'],eventModes:{'Hannover Hbf':'departure'},note:'6 februari t/m 13 mei 2027: de tijdelijke ICE-reeks verschijnt in deze tabel. 13440 en 13442 blijven als eigen bronnummers herkenbaar.'},
  {id:'frankfurt-east',title:'ICE Amsterdam – Frankfurt (– Mannheim)',direction:'Richting Duitsland',trains:['121','225','123','125','127','129','221'],stations:['Frankfurt Flughafen','Mannheim Hbf','Köln Hbf','Köln Messe/Deutz','Düsseldorf Hbf','Stuttgart Hbf','München Hbf']},
  {id:'frankfurt-west',title:'ICE Amsterdam – Frankfurt (– Mannheim)',direction:'Richting Amsterdam',trains:['220','128','126','124','122','224','120'],stations:['Amsterdam Centraal','Utrecht Centraal','Arnhem Centraal','Düsseldorf Hbf']},
  {id:'nightjet-east',title:'NJ 40421 Amsterdam – Wien',direction:'Richting Wien',trains:['40421'],stations:['Wien Hbf'],category:'NJ'},
  {id:'nightjet-west',title:'NJ 40490 Wien – Amsterdam',direction:'Richting Amsterdam',trains:['40490'],stations:['Amsterdam Centraal','Utrecht Centraal','Arnhem Centraal'],category:'NJ'},
  {id:'prague-east',title:'Railjet (Kopenhagen –) Hamburg – Praag',direction:'Richting Praag',trains:['177','385'],category:'RJ',categories:['RJ','RJX','EC'],stations:['Dresden Hbf','Praha hl.n.','Praha-Holešovice','Hamburg Hbf','Hamburg-Altona'],eventModes:{'Dresden Hbf':'departure','Praha hl.n.':'arrival','Praha-Holešovice':'arrival','Hamburg Hbf':'departure','Hamburg-Altona':'departure'},note:'RJ 177 rijdt via Praha-Holešovice, zonder Praha hl.n. RJ 385 rijdt naar Praha hl.n. Een ontbrekende meting blijft ?.'},
  {id:'prague-west',title:'Railjet Praag – Hamburg (– Kopenhagen)',direction:'Richting Hamburg',trains:['384','178','382'],category:'RJ',categories:['RJ','RJX','EC'],stations:['Berlin Hbf','Hamburg Hbf','Dresden Hbf','Praha hl.n.','Praha-Holešovice'],eventModes:{'Berlin Hbf':'departure','Hamburg Hbf':'arrival','Dresden Hbf':'departure','Praha hl.n.':'departure','Praha-Holešovice':'departure'},note:'Vertrek uit Praag rond 06.31, 08.31 en 10.31; tijden kunnen per reisdag wijzigen.'},
  {id:'sweden-north',title:'Stockholm – Boden – Narvik / Luleå',direction:'Richting noorden',trains:['94','98','3995'],category:'Trein',categories:['SJ'],sources:['Trafikverket','Bane NOR'],stations:['Boden C','Narvik','Luleå','Stockholm C','Kiruna','Riksgränsen'],eventModes:{'Stockholm C':'departure','Narvik':'arrival','Luleå':'arrival'},note:'3995 is het aparte treindeel Boden–Luleå. Narvik wordt apart gemeten via Bane NOR.'},
  {id:'sweden-south',title:'Narvik / Luleå – Boden – Stockholm',direction:'Richting zuiden',trains:['93','99','3992'],category:'Trein',categories:['SJ'],sources:['Trafikverket','Bane NOR'],stations:['Stockholm C','Boden C','Narvik','Luleå','Kiruna','Riksgränsen'],eventModes:{'Stockholm C':'arrival','Narvik':'departure','Luleå':'departure'},note:'3992 is het aparte treindeel Luleå–Boden. Narvik wordt apart gemeten via Bane NOR.'},
  {id:'swiss',title:'ICE Zwitserland – Keulen',direction:'Richting Keulen',trains:['108','106'],stations:['Köln Hbf','Düsseldorf Hbf','Frankfurt Flughafen']}
];
export const stationAliases = {
  'Stockholm C':['Stockholm C','Stockholm Central','Stockholm Centralstation'],
  'Boden C':['Boden C','Boden Central','Boden C/Resecentrum'],
  'Luleå':['Luleå','Luleå C','Luleå Central','Luleå Centralstation'],
  'Narvik':['Narvik','Narvik station'],
  'Kiruna':['Kiruna','Kiruna station'],
  'Riksgränsen':['Riksgränsen','Riksgränsen station'],
  'Praha hl.n.':['Praha hl.n.','Praha hl. n.','Praha hlavní nádraží'],
  'Praha-Holešovice':['Praha-Holesovice','Praha-Holešovice'],
  'Hamburg-Altona':['Hamburg-Altona','Hamburg Altona'],
  'Berlin Hbf':['Berlin Hbf','Berlin Hbf (tief)'],
  'Amsterdam Centraal':['Amsterdam Centraal','Amsterdam C'],
  'Amersfoort Centraal':['Amersfoort Centraal','Amersfoort'],
  'Utrecht Centraal':['Utrecht Centraal','Utrecht C'],
  'Arnhem Centraal':['Arnhem Centraal','Arnhem'],
  'Frankfurt Flughafen':['Frankfurt(M) Flughafen Fernbf','Frankfurt (M) Flughafen Fernbf','Frankfurt(Main) Flughafen Fernbf','Frankfurt Flughafen Fernbf','Frankfurt Flughafen'],
  'Köln Messe/Deutz':['Köln Messe/Deutz','Köln Messe/Deutz Gl.11-12','Köln Messe Deutz'],
  'Berlin Gesundbrunnen':['Berlin Gesundbrunnen','Berlin-Gesundbrunnen']
};
const dutchReportStations=new Set(['Amsterdam Centraal','Amersfoort Centraal','Deventer','Hengelo','Utrecht Centraal','Arnhem Centraal']);
export const reportSources = (group,station) => group.sources ? group.sources.filter(source=>source!=='Bane NOR'||!station||station==='Narvik') : ['DB','NDOV'];
export const defaultReportSource = (group,station=group.stations[0]) => station==='Narvik'&&group.sources?.includes('Bane NOR')?'Bane NOR':group.sources?.[0] || (dutchReportStations.has(station)?'NDOV':'DB');
export const normalizeStation = value => value.normalize('NFKC').trim().toLowerCase();
export const aliasesFor = station => (stationAliases[station] || [station]).map(normalizeStation);
export function reportNumbers(group,date) {
  if(group.season && date>=group.season.from && date<=group.season.to)return group.season.trains;
  return group.id === 'swiss' && date >= '2027-05-15' && date <= '2027-07-09' ? ['1074','1072'] : group.trains;
}
export const allReportNumbers = group => [...new Set([...group.trains,...(group.season?.trains||[]),...(group.extraTrains||[]),...(group.id==='swiss'?['1074','1072']:[])])];
// Number changes on the Swiss pair share their original column. Extra Hannover
// services have separate columns, shown only in their period or with evidence.
export function reportColumns(group,dates,observed=[]) {
  if(!group.season)return group.trains.map((_,i)=>[...new Set(dates.map(date=>reportNumbers(group,date)[i]))]);
  const active=new Set([...dates.flatMap(date=>reportNumbers(group,date)),...observed]);
  return [...group.season.trains,...(group.extraTrains||[])].filter(n=>active.has(n)).map(n=>[n]);
}
export function delayClass(delay) {
  if (!Number.isFinite(delay)) return '';
  return delay >= 60 ? 'severe' : delay >= 31 ? 'bad' : delay >= 16 ? 'warn' : 'good';
}
