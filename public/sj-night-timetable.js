const params = new URLSearchParams(location.search);
const clock = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'short' });
const publicationDate = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Stockholm', dateStyle: 'medium' });
const keyStops = new Set(['CST', 'ARNC', 'U', 'G�', 'SUC', 'U�', 'BDN', 'LE', 'GV', 'KMB', 'AK', 'AKT', 'RGN', 'NVK', 'NAR']);
const table = document.querySelector('#timetable');
const body = table.tBodies[0];
const route = document.querySelector('#route');
const status = document.querySelector('#status');
const source = document.querySelector('#source');
const date = document.querySelector('#date');
const more = document.querySelector('#more');
const footer = document.querySelector('#footer');
const tabs = [...document.querySelectorAll('#directions button')];
const branchTabs = [...document.querySelectorAll('#branches button')];
const branchControls = document.querySelector('#branches');
let train = params.get('train') === '94' ? '94' : '93';
let branch = ['narvik', 'lulea'].includes(params.get('branch')) ? params.get('branch') : null;
let stops = [];
let expanded = false;
let request;
date.value = params.get('date') || calendar.format(Date.now());
tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.value === train)));

function node(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function timeCell(event) {
  const cell = document.createElement('td');
  if (!event) {
    cell.textContent = '-';
    return cell;
  }
  const scheduled = node('time', event.time, 'time');
  scheduled.dateTime = event.date + 'T' + event.time;
  cell.append(scheduled);
  if (event.cancelled) cell.append(node('span', 'Vervallen', 'change cancel'));
  else if (event.actual && event.actual !== event.time) cell.append(node('span', 'Werkelijk ' + event.actual, 'change'));
  else if (!event.actual && event.expected && event.expected !== event.time) cell.append(node('span', 'Verwacht ' + event.expected, 'change'));
  return cell;
}

function drawStops() {
  const selected = stops.filter((stop, index) => expanded || index === 0 || index === stops.length - 1 ||
    keyStops.has(stop.code.toUpperCase()) || /Arlanda|Ume�|Sundsvall|G�vle|Riksgr�nsen/i.test(stop.name));
  let priorDay = date.value;
  const rows = selected.map(stop => {
    const row = document.createElement('tr');
    const label = node('th', stop.name);
    label.scope = 'row';
    const stopDay = (stop.arrival ?? stop.departure).date;
    if (stopDay > priorDay) label.append(node('span', 'Volgende dag', 'day'));
    priorDay = stopDay;
    row.append(label, timeCell(stop.arrival), timeCell(stop.departure));
    return row;
  });
  body.replaceChildren(...rows);
  more.setAttribute('aria-expanded', String(expanded));
  more.textContent = expanded ? 'Toon belangrijkste haltes' : 'Toon alle haltes';
  footer.hidden = !expanded && selected.length === stops.length;
}

async function load({ refresh = false } = {}) {
  request?.abort();
  const active = request = new AbortController();
  if (!refresh) {
    status.hidden = false;
    status.textContent = 'Dienstregeling ophalen.';
    table.hidden = route.hidden = source.hidden = footer.hidden = true;
  }
  const query = new URLSearchParams({ train, date: date.value });
  if (branch) query.set('branch', branch);
  try {
    const response = await fetch('/api/sj-night-timetable?' + query, { signal: active.signal, cache: 'no-store' });
    const data = await response.json();
    if (active.signal.aborted) return;
    if (data.min) date.min = data.min;
    if (data.max) date.max = data.max;
    if (!response.ok) throw Error(data.error);
    stops = data.stops;
    branch = data.branch;
    branchControls.hidden = data.branches.length < 2;
    branchTabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.value === branch)));
    const labels = [];
    if (data.updatedAt) labels.push('Trafikverket � opgehaald om ' + clock.format(new Date(data.updatedAt)));
    if (data.planPublished) labels.push('Dienstregeling Samtrafiken � ' + publicationDate.format(new Date(data.planPublished)));
    source.hidden = !labels.length;
    source.textContent = labels.join(' / ');
    if (!stops.length) {
      route.hidden = table.hidden = footer.hidden = true;
      status.hidden = false;
      status.textContent = 'Voor deze richting en datum is geen dienstregeling beschikbaar.';
      return;
    }
    const first = stops[0], last = stops.at(-1);
    route.textContent = 'SJ Nachttrein ' + train + ' � ' + first.name + '  ' + last.name;
    status.hidden = true;
    table.hidden = route.hidden = false;
    drawStops();
  } catch (error) {
    if (active.signal.aborted) return;
    table.hidden = route.hidden = source.hidden = footer.hidden = true;
    branchControls.hidden = true;
    status.hidden = false;
    status.textContent = error.message || 'De dienstregeling is tijdelijk niet beschikbaar.';
  }
}

function select() {
  if (!date.reportValidity()) return;
  expanded = false;
  const query = new URLSearchParams({ train, date: date.value });
  if (branch) query.set('branch', branch);
  history.replaceState(null, '', '?' + query);
  void load();
}

for (const tab of tabs) tab.addEventListener('click', () => {
  train = tab.value;
  branch = null;
  branchControls.hidden = true;
  tabs.forEach(option => option.setAttribute('aria-pressed', String(option === tab)));
  select();
});
for (const tab of branchTabs) tab.addEventListener('click', () => {
  branch = tab.value;
  select();
});
date.addEventListener('change', () => {
  branch = null;
  branchControls.hidden = true;
  select();
});
more.addEventListener('click', () => {
  expanded = !expanded;
  drawStops();
});
if (window.parent !== window) {
  const parentOrigin = document.referrer ? new URL(document.referrer).origin : '*';
  new ResizeObserver(() => {
    const hoogte = Math.ceil(document.querySelector('.board').getBoundingClientRect().height + 8);
    window.parent.postMessage({ type: 'treinbord:hoogte', hoogte }, parentOrigin);
  }).observe(document.querySelector('.board'));
}
void load();
setInterval(() => { if (!document.hidden && date.validity.valid) void load({ refresh: true }); }, 120_000);
