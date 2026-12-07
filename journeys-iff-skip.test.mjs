import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {importJourneyPlanning,journeyImportState} from './journeys.mjs';

test('NS-dienstregeling wordt niet opnieuw verwerkt als de versie en de dag gelijk blijven', async () => {
  const zip = zipSync({'delivery.dat': strToU8('@100,01122026,31122026,0001,x\n'), 'footnote.dat': strToU8(''), 'stations.dat': strToU8(''), 'timetbls.dat': strToU8('')});
  let lastModified = 'Wed, 02 Dec 2026 04:00:00 GMT', downloads = 0, heads = 0;
  const fetcher = async (url, options = {}) => {
    if (options.method === 'HEAD') { heads++; return new Response(null, {status: 200, headers: {'last-modified': lastModified}}); }
    downloads++; return new Response(zip, {status: 200, headers: {'last-modified': lastModified}});
  };
  await importJourneyPlanning([], {fetcher});
  assert.equal(downloads, 1);
  assert.equal(journeyImportState.status, 'ready', journeyImportState.error);
  await importJourneyPlanning([], {fetcher});
  assert.equal(heads, 1);
  assert.equal(downloads, 1, 'zelfde versie: niet opnieuw downloaden');
  lastModified = 'Thu, 03 Dec 2026 04:00:00 GMT';
  await importJourneyPlanning([], {fetcher});
  assert.equal(downloads, 2, 'nieuwe versie: wel downloaden');
});
