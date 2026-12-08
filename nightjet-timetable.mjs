import {numberedTrip,numberedRows,createNumberedTimetable} from './oebb-numbered-timetable.mjs';
export const nightjetTrains={
 '40421':{from:'8400058',to:'8103000',fallback:'8400071',title:'Amsterdam – Wien'},
 '40490':{from:'8103000',to:'8400058',fallback:'8000298',title:'Wien – Amsterdam'},
 '421':{from:'8400058',to:'8100108',fallback:'8400071',title:'Amsterdam – Innsbruck'},
 '420':{from:'8100108',to:'8400058',fallback:'8100001',title:'Innsbruck – Amsterdam'},
 '403':{from:'8400058',to:'8503000',fallback:'8400071',title:'Amsterdam – Zürich'},
 '402':{from:'8503000',to:'8400058',fallback:'8500010',title:'Zürich – Amsterdam'}
};
export const nightjetTrip=(leg,number,date)=>numberedTrip(leg,number,date,nightjetTrains,'NJ');
export const nightjetRows=numberedRows;
export const createNightjetTimetable=(options={})=>createNumberedTimetable({...options,definitions:nightjetTrains,category:'NJ',cacheNamespace:'OEBB:timetable:nightjet'});
