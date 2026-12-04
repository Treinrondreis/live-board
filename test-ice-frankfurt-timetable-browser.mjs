import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {iceTimetable} from './ice-timetable.mjs';
const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage(),errors=[];let calls=0;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://south.test/**',async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/api/ice-frankfurt-timetable'){
   calls++;const date=u.searchParams.get('date'),direction=u.searchParams.get('direction');
   let stops=[['ASD','Amsterdam Test','NL'],['UT','Utrecht Test','NL'],['AH','Arnhem Test','NL'],['CGN','Köln Messe/Deutz','D'],['INTER','Overige tussenhalte Test','D'],['MUC','München Hbf','D'],['OTHER','Ander eindstation Test','D']];
   if(direction==='amsterdam')stops.reverse();
   const numbers=direction==='amsterdam'?['222','220','128','126','124','122','224','120']:['121','225','123','125','127','129','221'];
   const now=Date.now(),journeys=numbers.map((number,i)=>({number,serviceDate:date,stops:stops.map(([code,name,country],n)=>({code,name,country,category:'ICE',active:true,callType:'+',arrival:Date.parse(date+'T06:00:00Z')+(n*60+i*10)*60000,departure:Date.parse(date+'T06:00:00Z')+(n*60+i*10+2)*60000}))}));
   const r=iceTimetable({min:'2026-11-30',max:'2028-12-09',loadedAt:now,journeys},{corridor:'frankfurt',date,direction,now});return route.fulfill({status:r.status,json:r.payload});
  }
  const file='public'+(u.pathname==='/embed/ice-amsterdam-frankfurt'?'/ice-frankfurt-timetable.html':u.pathname);
  return route.fulfill({contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file,'utf8')});
 });
 await page.goto('https://south.test/embed/ice-amsterdam-frankfurt?date=2027-05-15');await page.locator('#timetable').waitFor();
 assert.equal(await page.locator('#direction').inputValue(),'frankfurt');assert.equal(await page.locator('thead th').count(),8);
 assert.match(await page.locator('tbody').textContent(),/Utrecht Test.*Arnhem Test.*Köln Messe\/Deutz.*München Hbf.*Ander eindstation Test/);
 assert.doesNotMatch(await page.locator('tbody').textContent(),/Overige tussenhalte Test/);
 assert.equal(await page.locator('#date').getAttribute('max'),'2028-12-09');
 assert.equal(await page.locator('tbody .event').first().textContent(),'v.');assert.equal(await page.locator('tbody .event').last().textContent(),'a.');
 for(const width of [320,420,1280]){
  await page.setViewportSize({width,height:800});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('td')].every(e=>e.scrollWidth<=e.clientWidth)),true,'outbound trains fit at '+width+'px');
 }
 const before=calls;await page.locator('#more').click();assert.match(await page.locator('tbody').textContent(),/Overige tussenhalte Test/);assert.equal(calls,before);
 await page.locator('#more').click();await page.locator('#direction').selectOption('amsterdam');
 await page.waitForURL(/direction=amsterdam/);await page.locator('#timetable').waitFor();
 assert.equal(await page.locator('tbody .station').first().textContent(),'Ander eindstation Test');assert.equal(await page.locator('tbody .station').last().textContent(),'Amsterdam Test');
 assert.equal(await page.locator('thead th').count(),9);await page.setViewportSize({width:320,height:800});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('td')].every(e=>e.scrollWidth<=e.clientWidth)),true);
 assert.equal(await page.locator('tbody .event').first().textContent(),'v.');assert.equal(await page.locator('tbody .event').last().textContent(),'a.');
 assert.deepEqual(errors,[]);console.log('Frankfurt timetable: both directions, Dutch calls, Cologne, alternate terminal, full calendar and eight-column mobile layout verified');
}finally{await browser.close();}
