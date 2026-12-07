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
 const expectTrain=async n=>{await page.locator('#route').getByText(new RegExp('Nightjet '+n+' ·')).waitFor();await page.locator('table').waitFor();assert.equal(requests.at(-1).train,n);assert.equal(await page.locator('table').count(),1);};
 const click=async(selector,n)=>{const response=page.waitForResponse(r=>r.url().includes('train='+n));await page.locator(selector).click();await response;await expectTrain(n);};
 await page.goto('https://nightjet.test/embed/nj40421?date=2027-01-05');await page.getByText('Dienstregeling tijdelijk niet beschikbaar.',{exact:true}).waitFor();await page.clock.fastForward(2001);await expectTrain('40421');
 assert.equal(await page.locator('origin').count(),0);assert.match(await page.locator('tbody').textContent(),/Test <origin>/);
 assert.deepEqual(await page.locator('thead th').allTextContents(),['Station','Aankomst','Vertrek']);assert.equal(await page.locator('tbody tr').first().locator('td').first().textContent(),'–');assert.equal(await page.locator('tbody tr').last().locator('td').last().textContent(),'–');assert.equal(await page.getByText('Volgende dag',{exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Toon alle haltes'}).count(),0);
 await click('#branches [value="innsbruck"]','421');await click('#directions [value="back"]','420');await click('#branches [value="wien"]','40490');
 assert.equal(new URL(page.url()).searchParams.get('direction'),'back');assert.equal(new URL(page.url()).searchParams.get('branch'),'wien');
 await page.goto('https://nightjet.test/embed/nj403?date=2027-01-05');await expectTrain('403');assert.equal(await page.locator('#branches').isVisible(),false);await click('#directions [value="back"]','402');assert.match(await page.locator('#route').textContent(),/Test Basel/);
 const response=page.waitForResponse(r=>r.url().includes('date=2027-01-06'));await page.locator('#date').fill('2027-01-06');await response;await expectTrain('402');assert.equal(new URL(page.url()).searchParams.get('date'),'2027-01-06');
 for(const width of [375,1280]){await page.setViewportSize({width,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 assert.deepEqual(errors,[]);console.log('PASS Nightjet embeds: both URLs, six trains, SJ layout, date/direction/branch, retry, overnight, escaping and mobile layout');
}finally{await browser.close();}
