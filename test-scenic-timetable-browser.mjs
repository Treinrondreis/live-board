import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {numberedRows} from './oebb-numbered-timetable.mjs';
import {scenicRoutes} from './scenic-route-timetable.mjs';

const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://scenic.test/**',async route=>{
  const u=new URL(route.request().url());if(u.pathname==='/api/scenic-timetable'){
   const {route:name,date,direction}=Object.fromEntries(u.searchParams);requests.push({route:name,date,direction});
   const next=new Date(Date.parse(date)+86400000).toISOString().slice(0,10),stamp=(d,time)=>({date:d,time});
   const trips=['900','902'].map(number=>({id:'fictional-'+number,number,label:'Test '+number,departure:stamp(date,'20:00'),arrival:stamp(next,'06:00'),stops:[{code:'a',name:direction==='back'?'Test terug':'Test <origin>',departure:stamp(date,'20:00')},{code:'b',name:'Test halte',arrival:stamp(date,'21:00'),departure:stamp(date,'21:02')},{code:'c',name:'Test einde',arrival:stamp(next,'06:00')}]}));
   return route.fulfill({json:{route:name,date,direction,trips,tables:trips.map(trip=>({trip,rows:numberedRows([trip])})),meta:{source:name.startsWith('european')?'oebb':'Testbron',stale:false}}});
  }
  const f='public'+(u.pathname.startsWith('/embed/')?'/scenic-timetable.html':u.pathname);return route.fulfill({status:fs.existsSync(f)?200:404,contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html',body:fs.existsSync(f)?fs.readFileSync(f):''});
 });
 for(const name of Object.keys(scenicRoutes)){
  await page.goto('https://scenic.test/embed/'+name+'?date=2027-01-19');await page.locator('table').waitFor();
  assert.equal(await page.locator('table').count(),1);assert.equal(await page.locator('h2').textContent(),scenicRoutes[name].title);assert.match(await page.locator('tbody').textContent(),/Test <origin>/);assert.equal(await page.locator('origin').count(),0);
  assert.deepEqual(await page.locator('thead th').allTextContents(),['Station','Aankomst','Vertrek']);assert.equal(await page.getByText('Volgende dag',{exact:true}).count(),1);
  const count=requests.length;await page.locator('#train').selectOption('902');await page.getByText(/Test 902 · Test/).waitFor();assert.equal(requests.length,count);
  const back=page.waitForResponse(r=>r.url().includes('direction=back'));await page.locator('#directions [value="back"]').click();await back;await page.locator('#route').getByText(/Test terug/).waitFor();assert.equal(await page.getByText('Test <origin>',{exact:true}).count(),0);
  const response=page.waitForResponse(r=>r.url().includes('date=2027-01-20'));await page.locator('#date').fill('2027-01-20');await response;await page.locator('table').waitFor();assert.equal(requests.at(-1).date,'2027-01-20');assert.equal(new URL(page.url()).searchParams.get('direction'),'back');
  for(const width of [375,1280]){await page.setViewportSize({width,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 }
 assert.deepEqual(errors,[]);console.log('PASS four scenic embeds: date, separate directions, local train selection, SJ layout, overnight, escaping and mobile');
}finally{await browser.close();}
