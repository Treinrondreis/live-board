// Geheugenmeting: laat zien welk onderdeel van het bord geheugen vasthoudt.
// Modules melden hun in-memory lijsten aan met trackMemory(naam, () => aantal).
// /api/memory toont de stand; elke MEMORY_LOG_MINUTES (standaard 30) komt er een
// regel "[memory] {...}" in de Railway-logs, zodat de groei over een dag te volgen is.
import v8 from 'node:v8';

const probes = new Map();

export function trackMemory(name, probe) {
  probes.set(name, probe);
}

// Telt items in een lijst, tot twee niveaus diep: een Map met per station een
// rijenlijst telt dus het totaal aantal rijen, niet alleen het aantal stations.
export function countItems(value, depth = 2) {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  if (typeof value !== 'object') return 0;
  const children = value instanceof Map || value instanceof Set ? [...value.values()]
    : Array.isArray(value) ? null : Object.values(value);
  if (Array.isArray(value)) return value.length;
  if (depth <= 0) return children.length;
  let nested = 0, found = false;
  for (const child of children) {
    if (child && typeof child === 'object') { found = true; nested += countItems(child, depth - 1); }
  }
  return found ? nested : children.length;
}

// Een module meldt een groep lijsten aan: probe() geeft {naam: lijst}.
export function trackModule(prefix, probe) {
  probes.set(prefix, () => {
    const out = {};
    for (const [name, value] of Object.entries(probe() || {})) out[prefix + '.' + name] = value;
    return out;
  });
}

const mb = bytes => Math.round(bytes / 1048576);

export function memorySnapshot() {
  const usage = process.memoryUsage();
  const heap = v8.getHeapStatistics();
  const resources = {};
  for (const type of process.getActiveResourcesInfo()) resources[type] = (resources[type] || 0) + 1;
  const items = {};
  for (const [name, probe] of probes) {
    try {
      const value = probe();
      if (value && value.constructor === Object && Object.keys(value).every(k => k.startsWith(name + '.'))) {
        for (const [k, v] of Object.entries(value)) items[k] = countItems(v);
      } else items[name] = countItems(value);
    } catch { items[name] = null; }
  }
  return {
    at: new Date().toISOString(),
    uptimeMinutes: Math.round(process.uptime() / 60),
    mb: {
      rss: mb(usage.rss),
      heapUsed: mb(usage.heapUsed),
      heapTotal: mb(usage.heapTotal),
      heapLimit: mb(heap.heap_size_limit),
      external: mb(usage.external),
      arrayBuffers: mb(usage.arrayBuffers),
      // Wat buiten de JS-heap valt: native libraries, worker-threads, malloc-fragmentatie.
      outsideHeap: mb(usage.rss - usage.heapTotal - usage.external)
    },
    heapSpacesMb: Object.fromEntries(v8.getHeapSpaceStatistics().map(s => [s.space_name, mb(s.space_used_size)])),
    detachedContexts: heap.number_of_detached_contexts,
    activeResources: resources,
    items
  };
}

export function startMemoryLog({minutes = Number(process.env.MEMORY_LOG_MINUTES || 30), log = console.log} = {}) {
  if (!(minutes > 0)) return;
  const write = () => { try { log('[memory] ' + JSON.stringify(memorySnapshot())); } catch {} };
  setTimeout(write, 120000).unref();
  setInterval(write, minutes * 60000).unref();
}
