import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {europeRoutes,buildEuropeTable} from './europe-timetable-db.mjs';
const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage(),errors=[],requests=[];let fail=true;await page.clock.install();page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://europe.test/**',async route=>{
  const u=new URL(route.request().url());if(u.pathname==='/api/europe-timetable'){
   const selection=Object.fromEntries(u.searchParams);requests.push(selection);if(fail){fail=false;return route.fulfill({status:503,contentType:'text/html',body:'Restart'});}
   const def=europeRoutes[selection.route],points=selection.direction==='back'?[def.to[0],def.from]:[def.from,def.to[0]],time=t=>({date:selection.date,time:t});
   const middle=def.points.find(code=>!points.includes(code));
   const trips=Array.from({length:5},(_,i)=>({id:'fictional-'+i,label:'Test <train> '+i,stops:[{code:points[0],name:'Test origin',departure:time('08:00')},{code:middle,name:'Test short stop',arrival:time(i%2?'11:00':'09:00'),departure:time(i%2?'11:02':'09:02')},{code:points[1],name:'Test destination',arrival:time('12:00')}]}));
   return route.fulfill({json:buildEuropeTable(trips,selection,{source:def.source}).payload});
  }
  const f='public'+(u.pathname.startsWith('/embed/')?'/europe-timetable.html':u.pathname);return route.fulfill({status:fs.existsSync(f)?200:404,contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html',body:fs.existsSync(f)?fs.readFileSync(f):''});
 });
 for(const [route,def]of Object.entries(europeRoutes)){
  await page.goto('https://europe.test/embed/'+route+'?date=2027-01-05');if(requests.length===1){await page.getByText('Dienstregeling tijdelijk niet beschikbaar.',{exact:true}).waitFor();await page.clock.fastForward(5001);}await page.locator('table').first().waitFor();
  assert.equal(await page.locator('table').count(),2);assert.equal(await page.locator('train').count(),0);assert.match(await page.locator('thead').first().textContent(),/Test <train>/);assert.equal(await page.getByRole('button').count(),0);
  assert.equal(await page.locator('tbody').first().locator('.event').first().textContent(),'v.');assert.equal(await page.locator('tbody').first().locator('.event').last().textContent(),'a.');
  assert.equal(await page.locator('tbody').first().locator('tr.mixed').count(),1);assert.deepEqual(await page.locator('tbody').first().locator('tr.mixed td .event').allTextContents(),['v.','a.','v.','a.']);
  for(const width of [375,1280]){await page.setViewportSize({width,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
  await page.locator('#direction').selectOption('back');await page.getByRole('heading',{name:def.title.split(' – ').reverse().join(' – '),exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('direction'),'back');
  const response=page.waitForResponse(r=>r.url().includes('date=2027-01-06'));await page.locator('#date').fill('2027-01-06');await response;await page.locator('caption').first().getByText('06-01-2027').waitFor();
 }
 assert.deepEqual(errors,[]);console.log('PASS Europe timetable: all routes, date/direction, recovery, escaping, compact mobile layout');
}finally{await browser.close();}
