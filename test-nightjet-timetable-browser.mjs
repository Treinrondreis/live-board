import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {nightjetRows} from './nightjet-timetable.mjs';
const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage(),errors=[],requests=[];let fail=true;await page.clock.install();page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://nightjet.test/**',async route=>{
  const u=new URL(route.request().url());if(u.pathname==='/api/nightjet-timetable'){
   const {train,date}=Object.fromEntries(u.searchParams);requests.push({train,date});if(fail){fail=false;return route.fulfill({status:503,contentType:'text/html',body:'Restart'});}
   const next=new Date(Date.parse(date)+86400000).toISOString().slice(0,10),stamp=(day,time)=>({date:day,time});
   const t={id:'fictional',number:train,label:'NJ '+train,departure:stamp(date,'20:00'),arrival:stamp(next,'06:00'),shortened:train==='402',stops:[{code:'a',name:train==='402'?'Test Basel':'Test <origin>',departure:stamp(date,'20:00')},{code:'b',name:'Test stop',arrival:stamp(date,'21:00'),departure:stamp(date,'21:02')},{code:'c',name:'Test destination',arrival:stamp(next,'06:00')}]};const rows=nightjetRows([t]);
   return route.fulfill({json:{train,date,trips:[t],tables:[{trip:t,rows}],meta:{stale:false}}});
  }
  const f='public'+(u.pathname.startsWith('/embed/')?'/nightjet-timetable.html':u.pathname);return route.fulfill({status:fs.existsSync(f)?200:404,contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html',body:fs.existsSync(f)?fs.readFileSync(f):''});
 });
 await page.goto('https://nightjet.test/embed/nightjet?train=40421&date=2027-01-05');await page.getByText('Dienstregeling tijdelijk niet beschikbaar.',{exact:true}).waitFor();await page.clock.fastForward(2001);await page.locator('table').waitFor();
 assert.equal(await page.locator('origin').count(),0);assert.match(await page.locator('tbody').textContent(),/Test <origin>/);assert.equal(await page.locator('tbody .event').first().textContent(),'v.');assert.equal(await page.locator('tbody .event').last().textContent(),'a.');assert.equal(await page.getByRole('button').count(),0);
 for(const train of ['40490','403','402']){const response=page.waitForResponse(r=>r.url().includes('train='+train));await page.locator('#train').selectOption(train);await response;await page.getByRole('heading',{name:new RegExp('NJ '+train)}).waitFor();await page.locator('thead').getByText('NJ '+train,{exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('train'),train);assert.equal(await page.locator('table').count(),1);}
 assert.match(await page.locator('#status').textContent(),/Test Basel/);
 const response=page.waitForResponse(r=>r.url().includes('date=2027-01-06'));await page.locator('#date').fill('2027-01-06');await response;await page.locator('caption').getByText('06-01-2027').waitFor();
 for(const width of [375,1280]){await page.setViewportSize({width,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 assert.deepEqual(errors,[]);console.log('PASS Nightjet embed: four directions, dates, retry, overnight, escaping, shortened service and mobile layout');
}finally{await browser.close();}
