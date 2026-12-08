import {createNumberedTimetable} from './oebb-numbered-timetable.mjs';

// Approved source contract: ÖBB only for the two European Sleepers, because
// these services are absent from Patrick's current delivery. No provider switch.
export const sleeperTrains={
 '453':{from:'8800004',to:'5400014',allowShortened:false,title:'Brussel – Praag'},
 '452':{from:'5400014',to:'8800004',allowShortened:false,title:'Praag – Brussel'},
 '401':{from:'8800004',to:'8300047',destinations:['8300047','8300414','8300046'],allowShortened:false,title:'Brussel – Milaan'},
 '400':{from:'8300047',to:'8800004',fallback:'8300414',origins:['8300047','8300414','8300046'],allowShortened:false,title:'Milaan – Brussel'}
};
export const createSleeperTimetable=(options={})=>createNumberedTimetable({...options,definitions:sleeperTrains,category:'ES',cacheNamespace:'OEBB:timetable:european-sleeper'});
