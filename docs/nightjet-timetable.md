# Nightjet-dienstregeling

`/embed/nj40421?date=YYYY-MM-DD&direction=out&branch=wien` toont de treindelen
naar Wien (40421) en Innsbruck (421); de omgekeerde richting gebruikt 40490 en
420. `branch=innsbruck` kiest Innsbruck, `direction=back` kiest Amsterdam.
`/embed/nj403?date=YYYY-MM-DD&direction=out` toont 403 naar Zürich of, met
`direction=back`, 402 naar Amsterdam. De vormgeving en gedeelde CSS zijn gelijk
aan `/embed/sj-93-94`: richtingsknoppen, datumkiezer en aankomst-/vertrekkolommen.
Zonder datum wordt vandaag gekozen; per tabel staat één richting en treindeel.
Alle reizigershaltes uit dezelfde expliciete ÖBB-rit worden getoond, ook bij
omleidingen. Beginpunt alleen vertrek, eindpunt alleen aankomst; korte stops
gebruiken dezelfde weergaveregel als de andere dienstregelings-embeds.

`GET /api/nightjet-timetable?train=40421&date=YYYY-MM-DD` geeft de geplande
ÖBB/Scotty-tijden. GTFS-fragmenten en IC-zitrijtuignummers worden niet
automatisch tot een volledige Nightjet samengevoegd. Wanneer een doorgaande
zoekopdracht niets vindt, wordt de expliciete trein via een vertrekbord en zijn
volledige ritdetails gecontroleerd. Zo blijft een rit die in Basel begint
zichtbaar, met dat werkelijke beginpunt. Niet gevonden betekent geen bewezen uitval.

Alleen zes vaste trein-/stationcombinaties, geldige kalenderdatums en maximaal
twee jaar vooruit zijn toegestaan. Geen willekeurige externe URL's of sleutels
in de browser. ÖBB-aanvragen hebben een timeout van 15 seconden, verlopen
achter één wachtrij en worden voor identieke selecties samengevoegd. Maximaal
acht open selecties, 64 opgeslagen datums en 128 externe aanvragen per dag.
De dagteller wordt via de bestaande board-cache bewaard; dit is geen gedeelde
quotalease voor meerdere replicas. De normale opslag bevat uitsluitend publieke
dienstregelingen en raakt Sanity of klantreisschema's niet.

Gevonden ritten worden zes uur hergebruikt, een lege bronuitkomst één uur.
Een storing overschrijft een eerdere bruikbare uitkomst niet; maximaal 24 uur
oude tijden kunnen herkenbaar als laatst bekende tijden worden getoond.
Een bronfout toont geen lege succesvolle dienstregeling. De browser probeert
een tijdelijke fout maximaal drie keer opnieuw.

Tests: `node nightjet-timetable.test.mjs` en
`node test-nightjet-timetable-browser.mjs`.
