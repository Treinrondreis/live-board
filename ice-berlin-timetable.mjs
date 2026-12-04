import {iceTimetable} from './ice-timetable.mjs';
export function iceBerlinTimetable(plan,options){return iceTimetable(plan,{...options,corridor:'berlin'});}
