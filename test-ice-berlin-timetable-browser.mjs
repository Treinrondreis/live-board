import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage({viewport:{width:420,height:800}}),requests=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://ice.test/**',async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/api/ice-berlin-timetable'){
   const q=Object.fromEntries(u.searchParams);requests.push(q);
   const time=s=>Date.parse('2026-12-04T'+s+'Z');
   const west={number:'99902',from:'Berlin Test',to:'Amsterdam Test',stops:[{code:'BER',departure:time('07:00')},{code:'RHEINE',arrival:time('09:00'),departure:time('09:02')},{code:'HGL',arrival:time('10:00'),departure:time('10:02')},{code:'NLTEST',country:'NL',arrival:time('13:00')}]};
   const east={number:'99901',from:'Amsterdam Test',to:'Berlin Test',stops:[{code:'NLTEST',country:'NL',departure:time('09:00')},{code:'HGL',arrival:time('10:00'),departure:time('10:02')},{code:'RHEINE',arrival:time('12:00'),departure:time('12:02')},{code:'BER',arrival:time('14:00')}]};
   const trains=Array.from({length:7},(_,i)=>({...q.direction==='amsterdam'?west:east,number:String(99901+i*10+(q.direction==='amsterdam'?1:0))}));
   return route.fulfill({json:{date:q.date,min:'2026-12-01',max:'2026-12-31',loadedAt:'2026-12-04T08:00:00Z',trains,stations:[{code:'HGL',name:'Hengelo'},{code:'BER',name:'Berlin Test'},{code:'RHEINE',name:'Rheine'},{code:'NLTEST',name:'Nederlandse Testhalte'}]}});
  }
  const file='public'+(u.pathname==='/embed/ice-amsterdam-berlin'?'/ice-berlin-timetable.html':u.pathname);
  return route.fulfill({contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file,'utf8')});
 });
 await page.goto('https://ice.test/embed/ice-amsterdam-berlin?date=2026-12-04&direction=all');
 await page.locator('#timetable').waitFor();
 assert.match(await page.locator('thead').textContent(),/99901/);
 assert.doesNotMatch(await page.locator('thead').textContent(),/99902/);
 assert.equal(await page.locator('#direction option').count(),2);
 assert.equal(await page.locator('#direction').inputValue(),'berlin');
 assert.equal(await page.locator('tbody tr').nth(2).locator('td').last().textContent(),'15:00');
 assert.equal(await page.locator('tbody tr').last().locator('td').last().textContent(),'10:00');
 assert.deepEqual(await page.locator('tbody .event').allTextContents(),['a.','v.','a.','v.']);
 assert.doesNotMatch(await page.locator('thead').textContent(),/Amsterdam Test|Berlin Test/);
 assert.doesNotMatch(await page.locator('tbody').textContent(),/Rheine/);
 assert.match(await page.locator('tbody').textContent(),/Nederlandse Testhalte/);
 for(const width of [320,420,1280]){
  await page.setViewportSize({width,height:800});
  const fits=await page.evaluate(()=>({page:document.documentElement.scrollWidth<=innerWidth,table:document.querySelector('table').getBoundingClientRect().width<=innerWidth,clipped:[...document.querySelectorAll('td')].some(e=>e.scrollWidth>e.clientWidth),limited:[...document.querySelectorAll('table,table *')].some(e=>getComputedStyle(e).overflow==='auto')}));
  assert.deepEqual(fits,{page:true,table:true,clipped:false,limited:false},'all seven trains fit at '+width+'px');
 }
 const before=requests.length;await page.locator('#more').click();
 assert.match(await page.locator('tbody').textContent(),/Rheine/);assert.equal(requests.length,before);
 await page.locator('#more').click();assert.doesNotMatch(await page.locator('tbody').textContent(),/Rheine/);
 assert.equal(await page.locator('#date').getAttribute('max'),'2026-12-31');
 await page.locator('#direction').selectOption('amsterdam');
 await page.locator('thead').filter({hasText:'99902'}).waitFor();
 assert.doesNotMatch(await page.locator('thead').textContent(),/99901/);
 assert.equal(await page.locator('tbody tr').first().locator('td').first().textContent(),'11:00');
 assert.equal(await page.locator('tbody tr').nth(1).locator('td').first().textContent(),'11:02');
 assert.equal(await page.locator('tbody tr').nth(3).locator('td').first().textContent(),'14:00');
 assert.equal(await page.locator('thead th').count(),8);
 await page.locator('#date').fill('2026-12-05');await page.locator('#date').dispatchEvent('change');
 await page.waitForURL(/date=2026-12-05/);await page.locator('#timetable').waitFor();
 assert.equal(requests.at(-1).date,'2026-12-05');assert.equal(requests.at(-1).direction,'amsterdam');
 assert.deepEqual(errors,[]);console.log('ICE timetable: directions, date, all trains, arrival/departure and missing calls verified');
}finally{await browser.close();}
