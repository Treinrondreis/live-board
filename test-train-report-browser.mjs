import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {reportSelection,buildTrainReport} from './train-report.mjs';

const browser=await chromium.launch(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{});
try{
  const page=await browser.newPage({viewport:{width:1280,height:900}}),requests=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://report.test/**',async route=>{
    const u=new URL(route.request().url());
    if(u.pathname==='/api/treinrapport'){
      const filters=Object.fromEntries(u.searchParams);requests.push(filters);
      const selection=reportSelection(filters,Date.parse('2026-11-07T11:00:00Z'));
      const data=buildTrainReport(selection,[]);
      data.rows[0].cells=data.rows[0].cells.map((c,i)=>({...c,status:'measured',delay:[15,30,59,60,0,8,16][i],station:selection.station,source:selection.source,eventMode:selection.group.eventModes?.[selection.station]||'arrival',observedAt:Date.parse('2026-11-06T14:00:00Z'),kind:selection.source==='Trafikverket'?'actual':'expected'}));
      data.rows[1].cells[0]={number:data.rows[1].cells[0].number,status:'cancelled'};
      if(filters.group==='frankfurt-east')data.rows[0].cells[1].eventMode='departure';
      if(filters.group==='swiss')await new Promise(resolve=>setTimeout(resolve,80));
      return route.fulfill({json:data});
    }
    const file='public'+(u.pathname==='/treinrapport'?'/train-report.html':u.pathname);
    return route.fulfill({contentType:/\.m?js$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file,'utf8')});
  });
  await page.goto('https://report.test/treinrapport');
  await page.locator('section').last().locator('table').waitFor();
  assert.equal(await page.locator('section').count(),13);
  assert.equal(await page.locator('#rapport-frankfurt-east').locator('tbody tr').first().locator('td').nth(1).locator('.fallback').textContent(),'V');
  const hannover=page.locator('#rapport-hannover-east'),hannoverReturn=page.locator('#rapport-hannover-west');
  assert.match(await hannover.locator('thead').textContent(),/ICE 143.*ICE 149/);
  assert.equal(await hannover.getByRole('combobox',{name:/^Meetstation/}).inputValue(),'Hannover Hbf');
  assert.equal(await hannover.getByRole('combobox',{name:/^Bron/}).inputValue(),'DB');
  assert.match(await hannoverReturn.locator('thead').textContent(),/ICE 148.*ICE 142/);
  assert.equal(await hannoverReturn.locator('tbody tr').first().locator('.fallback').first().textContent(),'V');
  const sweden=page.locator('#rapport-sweden-north');
  assert.match(await sweden.locator('thead').textContent(),/Trein 94.*Trein 98.*Trein 3995/);
  assert.equal(await sweden.getByRole('combobox',{name:/^Bron/}).inputValue(),'Trafikverket');
  await sweden.getByRole('combobox',{name:/^Meetstation/}).selectOption('Narvik');
  await sweden.locator('.matrix:not([aria-busy])').waitFor();
  assert.equal(requests.at(-1).station,'Narvik');
  assert.equal(requests.at(-1).source,'Bane NOR');
  assert.equal(await sweden.getByRole('combobox',{name:/^Bron/}).inputValue(),'Bane NOR');
  await sweden.getByRole('combobox',{name:/^Meetstation/}).selectOption('Boden C');
  await sweden.locator('.matrix:not([aria-busy])').waitFor();
  assert.equal(await sweden.getByRole('combobox',{name:/^Bron/}).inputValue(),'Trafikverket');
  assert.equal(await sweden.getByRole('combobox',{name:/^Bron/}).locator('option[value="Bane NOR"]').count(),0);
  assert.match(await page.locator('#rapport-sweden-south thead').textContent(),/Trein 93.*Trein 99.*Trein 3992/);
  const first=page.locator('section').first();
  assert.equal(await first.locator('tbody tr').count(),30);
  assert.equal(await first.locator('tbody tr').first().locator('.good').textContent(),'+15');
  assert.equal(await first.locator('tbody tr').first().locator('.warn').textContent(),'+30');
  assert.equal(await first.locator('tbody tr').first().locator('.bad').textContent(),'+59');
  assert.equal(await first.locator('tbody tr').first().locator('.severe').textContent(),'+60');
  assert.equal(await first.locator('.cancel').textContent(),'✕');
  assert.equal(await first.locator('tbody tr').nth(2).locator('td').first().textContent(),'?');
  await first.getByRole('combobox',{name:/^Bron/}).selectOption('NDOV');
  await first.locator('.status').filter({hasText:'NDOV'}).waitFor();
  await first.getByRole('combobox',{name:/^Aantal dagen/}).selectOption('90');
  await first.locator('tbody tr').nth(89).waitFor();
  assert.equal(requests.at(-1).source,'NDOV');assert.equal(requests.at(-1).days,'90');
  await first.getByRole('combobox',{name:/^Bron/}).selectOption('DB');
  await first.locator('.status').filter({hasText:'DB'}).waitFor();
  await first.getByRole('combobox',{name:/^Meetstation/}).selectOption('Hengelo');
  await first.getByRole('button',{name:/Hengelo/}).first().waitFor();
  await page.waitForURL(/station=Hengelo/);
  assert.equal(await first.getByRole('combobox',{name:/^Bron/}).inputValue(),'NDOV');
  await first.locator('.value').first().click();assert.match(await first.locator('.detail').textContent(),/Hengelo/);
  const prague=page.locator('#rapport-prague-east');
  assert.match(await prague.locator('thead').textContent(),/RJ 177.*RJ 385/);
  assert.match(await prague.locator('.foot').first().textContent(),/Vertrekmetingen bij Dresden Hbf/);
  await prague.getByRole('combobox',{name:/^Meetstation/}).selectOption('Praha hl.n.');
  await prague.locator('.matrix:not([aria-busy])').waitFor();
  assert.match(await prague.locator('.foot').first().textContent(),/Aankomstmetingen bij Praha hl.n./);
  const returnTrip=page.locator('#rapport-prague-west');
  assert.match(await returnTrip.locator('thead').textContent(),/RJ 384.*RJ 178.*RJ 382/);
  for(const station of ['Praha hl.n.','Praha-Holešovice']){
    await returnTrip.getByRole('combobox',{name:/^Meetstation/}).selectOption(station);
    await returnTrip.locator('.matrix:not([aria-busy])').waitFor();
    assert.equal(await returnTrip.locator('.foot').first().textContent(),'Vertrekmetingen bij '+station+'.');
    assert.equal(requests.at(-1).station,station);
  }
  const overview=page.getByRole('navigation',{name:'Direct naar een tabel'});
  assert.equal(await overview.getByRole('link').count(),13);
  await overview.getByRole('link',{name:'Railjet Praag – Hamburg (– Kopenhagen) · Richting Hamburg',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#rapport-prague-west');
  assert.ok(Math.abs(await returnTrip.evaluate(e=>e.getBoundingClientRect().top)-16)<3);
  await returnTrip.getByRole('link',{name:'↑ Naar overzicht',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#rapport-overzicht');
  const single=page.locator('#rapport-nightjet-east');const width=await single.locator('table').evaluate(el=>el.getBoundingClientRect().width);assert.ok(width<320);
  const last=page.locator('section').last(),anchor=last.locator('.section-head');
  await anchor.evaluate(el=>el.scrollIntoView({block:'start'}));
  for(const [name,value] of [[/^Meetstation/,'Düsseldorf Hbf'],[/^Bron/,'NDOV'],[/^Aantal dagen/,'90'],[/^Aantal dagen/,'60'],[/^Aantal dagen/,'30']]){
    const before=await anchor.evaluate(el=>el.getBoundingClientRect().top);
    await last.getByRole('combobox',{name}).selectOption(value);
    await last.locator('.matrix:not([aria-busy])').waitFor();
    const after=await anchor.evaluate(el=>el.getBoundingClientRect().top);
    assert.ok(Math.abs(after-before)<3,`Changing ${name} moved the page by ${after-before}px`);
  }
  if(process.env.REPORT_SCREENSHOT)await page.screenshot({path:process.env.REPORT_SCREENSHOT});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);console.log('PASS groups, colours, departure marker, filters, details, compact/mobile layout and scroll position for station/source/30/60/90 days');
}finally{await browser.close();}
