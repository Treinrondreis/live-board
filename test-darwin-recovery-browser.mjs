import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage();await page.clock.install();let mode='unavailable',requests=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const row={id:'fictional-service',source:'DARWIN',train:'Test Rail',plannedTime:'13:20',to:'Destination Test',track:'5',hasRealtime:true,delay:0};
 await page.route('https://uk.test/**',async route=>{
  const u=new URL(route.request().url());if(u.pathname.startsWith('/api/')){requests++;return route.fulfill({json:{title:'Test Waterloo',country:'GB',source:'National Rail Darwin',layout:'all-departures',status:mode,departures:{all:mode==='ready'?[row]:[]}}});}
  const file='public'+(u.pathname.startsWith('/embed/')?'/koeln-embed.html':u.pathname);if(!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file,'utf8')});
 });
 await page.goto('https://uk.test/embed/london-waterloo');await page.getByText('Vertrekgegevens tijdelijk niet beschikbaar. We proberen het automatisch opnieuw.',{exact:true}).waitFor();
 assert.equal(await page.getByText('Geen actuele vertrekken gevonden.',{exact:true}).count(),0);
 assert.equal(await page.locator('.live').evaluate(e=>e.classList.contains('unavailable')),true);
 mode='starting';await page.clock.fastForward(20001);await page.getByText('Vertrekken laden…',{exact:true}).waitFor();
 mode='ready';await page.clock.fastForward(1501);await page.getByText('Destination Test',{exact:true}).waitFor();assert.equal(requests,3);
 assert.equal(await page.locator('.live').evaluate(e=>e.classList.contains('unavailable')),false);
 mode='unavailable';await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.getByText('Vertrekgegevens tijdelijk niet beschikbaar. We proberen het automatisch opnieuw.',{exact:true}).waitFor();
 mode='ready';await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.getByText('Destination Test',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);console.log('UK board: honest unavailable state, amber indicator, automatic recovery and mobile/online resume passed');
}finally{await browser.close();}
