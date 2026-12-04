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
   const west={number:'99902',from:'Berlin Test',to:'Amsterdam Test',stops:[{code:'HGL',arrival:Date.parse('2026-12-04T10:00Z'),departure:Date.parse('2026-12-04T10:02Z')}]};
   const east={number:'99901',from:'Amsterdam Test',to:'Berlin Test',stops:[{code:'HGL',departure:Date.parse('2026-12-04T11:02Z')},{code:'BER',arrival:Date.parse('2026-12-04T14:00Z')}]};
   return route.fulfill({json:{date:q.date,min:'2026-12-01',max:'2026-12-31',loadedAt:'2026-12-04T08:00:00Z',trains:q.direction==='amsterdam'?[west]:[east],stations:[{code:'HGL',name:'Hengelo'},{code:'BER',name:'Berlin Test'}]}});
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
 assert.equal(await page.locator('tbody tr').last().locator('td').last().textContent(),'—');
 assert.deepEqual(await page.locator('tbody .event').allTextContents(),['a.','v.','a.','v.']);
 assert.equal(await page.locator('#date').getAttribute('max'),'2026-12-31');
 await page.locator('#direction').selectOption('amsterdam');
 await page.locator('thead').filter({hasText:'99902'}).waitFor();
 assert.doesNotMatch(await page.locator('thead').textContent(),/99901/);
 assert.equal(await page.locator('tbody tr').first().locator('td').first().textContent(),'11:00');
 assert.equal(await page.locator('tbody tr').nth(1).locator('td').first().textContent(),'11:02');
 assert.equal(await page.locator('tbody tr').last().locator('td').first().textContent(),'—');
 assert.equal(await page.locator('thead th').count(),2);
 await page.locator('#date').fill('2026-12-05');await page.locator('#date').dispatchEvent('change');
 await page.waitForURL(/date=2026-12-05/);await page.locator('#timetable').waitFor();
 assert.equal(requests.at(-1).date,'2026-12-05');assert.equal(requests.at(-1).direction,'amsterdam');
 assert.deepEqual(errors,[]);console.log('ICE timetable: directions, date, all trains, arrival/departure and missing calls verified');
}finally{await browser.close();}
