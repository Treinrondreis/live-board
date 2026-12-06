import fs from 'node:fs';import assert from 'node:assert/strict';import {chromium} from 'playwright';
import {createUkRouteTimetable,ukRouteDefinitions} from './uk-route-timetable.mjs';
const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
 const page=await browser.newPage(),errors=[];await page.clock.install();page.on('pageerror',e=>errors.push(e.message));const requests=[];let empty=false,failFirst=true;
 await page.route('https://route.test/**',async route=>{
  const u=new URL(route.request().url());if(u.pathname==='/api/uk-route-timetable'){
   const selection=Object.fromEntries(u.searchParams),def=ukRouteDefinitions[selection.route];requests.push(selection);
   if(failFirst){failFirst=false;return route.fulfill({status:503,contentType:'text/html',body:'Temporary restart'});}
   const query=async q=>{const from=q.station||q.from,to=q.to,date=q.date,time=t=>({date,time:t});const second=['KYL','kyle-bus','armadale-ferry','armadale-bus'].includes(from);const departure=time(second?'10:30':'09:00'),arrival=time(second?'12:00':'10:00');
    const points=def.points.filter(code=>from===def.first.from&&to===def.first.to||from===def.first.to&&to===def.first.from?['INV','DIN','PLK','KYL','AVM','PTH','EDB','BWK','NCL','portree','broadford','armadale-bus'].includes(code):code===from||code===to);
    const middle=points.filter(code=>code!==from&&code!==to);const stops=[{code:from,departure,boarding:true},...middle.map(code=>({code,arrival:time(second?'11:00':'09:20'),departure:time(second?'11:01':'09:21'),boarding:true,alighting:true})),{code:to,arrival,alighting:true}];
    return {status:200,payload:{meta:{start:'2026-12-01',end:'2027-03-01',version:'fictional',downloadedAt:'2026-12-01'},trips:empty?[]:Array.from({length:4},(_,i)=>({tripId:'fixture-'+i,operator:'Test <Rail>VeryLongOperatorName',line:'52',departure,arrival,stops}))}};
   };
   return route.fulfill({json:(await createUkRouteTimetable({rail:{query},scotland:{query}})(selection)).payload});
  }
  const f='public'+(u.pathname.startsWith('/embed/')?'/uk-route-timetable.html':u.pathname);return route.fulfill({status:fs.existsSync(f)?200:404,contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html',body:fs.existsSync(f)?fs.readFileSync(f,'utf8'):''});
 });
 for(const name of Object.keys(ukRouteDefinitions)){
  await page.goto('https://route.test/embed/'+name+'?date=2027-01-05');if(requests.length===1){await page.getByText('Dienstregeling tijdelijk niet beschikbaar.',{exact:true}).waitFor();await page.clock.fastForward(5001);}await page.locator('table').waitFor();assert.equal(await page.getByRole('button',{name:'Toon treinen'}).count(),0);assert.equal(await page.locator('tbody tr').first().locator('.event').textContent(),'v.');assert.equal(await page.locator('tbody tr').last().locator('.event').textContent(),'a.');
  if(ukRouteDefinitions[name].second)assert.match(await page.locator('tbody').textContent(),/Overstap.*30 min/);
  const back=page.waitForResponse(r=>r.url().includes('direction=back'));await page.locator('#direction').selectOption('back');await back;await page.getByRole('heading',{name:ukRouteDefinitions[name].title.split(' – ').reverse().join(' – '),exact:true}).waitFor();
  for(const width of [375,1280]){await page.setViewportSize({width,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 }
 const changed=page.waitForResponse(r=>r.url().includes('date=2027-01-06'));await page.locator('#date').fill('2027-01-06');await page.locator('#date').press('Tab');await changed;await page.locator('table').waitFor();
 if(process.env.SCREENSHOT_PATH)await page.screenshot({path:process.env.SCREENSHOT_PATH,fullPage:true});
 empty=true;await page.reload();await page.getByText('Geen rechtstreekse ritten in deze bron.',{exact:true}).waitFor();assert.equal(await page.locator('table').count(),0);assert.equal(await page.locator('thead img').count(),0);assert.deepEqual(errors,[]);assert.ok(requests.length>=10);
 console.log('Four UK route tables: dates, separate directions, transfer rows, endpoints, honest empty state and mobile widths passed');
}finally{await browser.close();}
