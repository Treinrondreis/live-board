# Schotse dienstregelingstabellen

De vier nieuwe embeds gebruiken dezelfde kleuren, compacte tabelblokken en datumkeuze als Glasgow–Mallaig. Alleen hoofdplaatsen worden getoond. Datum en richting laden automatisch; geen extra laadknop of technische toelichtingen rond de tabel.

- `/embed/inverness-kyle-fort-william`: trein Inverness–Kyle met volgende geschikte bus Kyle–Fort William. Inverness, Dingwall, Plockton, Kyle station, Kyle bushalte, Fort William.
- `/embed/inverness-newcastle`: uitsluitend rechtstreekse treinen. Inverness, Aviemore, Perth, Edinburgh Waverley, Newcastle.
- `/embed/edinburgh-newcastle`: uitsluitend rechtstreekse treinen. Edinburgh Waverley, Berwick-upon-Tweed, Newcastle.
- `/embed/portree-armadale-mallaig`: bus Portree–Armadale met volgende geschikte boot naar Mallaig. Portree, Broadford, Armadale bushalte, Armadale veerhaven, Mallaig.

Dezelfde routecodes werken via `/api/uk-route-timetable?route=...&date=YYYY-MM-DD&direction=out|back`. Heen en terug staan altijd apart. Beginpunten krijgen vertrek, eindpunten aankomst. Overstappunten hebben aparte aankomst en vertrek. Ontbrekende metingen worden nooit als op tijd of opgeheven geïnterpreteerd: dit zijn alleen dienstregelingen.

## Bronnen en koppeling

Treinen hergebruiken de bestaande GB Transit/RDG-index en datumgrenzen. Bus/boot gebruikt de openbare BODS Scotland-GTFS, vaste URL `https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/scotland/`. De selectie is Scottish Citylink 915 en 919, Stagecoach Bluebird 52/55/56/57A/57C en Caledonian MacBrayne CM18. Er wordt geen aparte 916 afgeleid uit de 915-records.

Na minimaal vijf minuten tussen Kyle station en bus wordt de volgende rit op dezelfde dag gekozen. Voor bus–boot in Armadale geldt vijftien minuten, waarvan tien voor de gepubliceerde voetpassagiers-incheckgrens en vijf voor lopen. Terug geldt vijf minuten lopen. Een eerste leg die zelf na middernacht aankomt kan de volgende kalenderdag raadplegen. Datums bij tijden buiten de gekozen kalenderdag blijven zichtbaar. Zomer-/wintertijd wordt als Britse tijd behandeld; dubbelzinnige kloktijden vormen geen bevestigde aansluiting. Geen aansluitende rit betekent een lege vervolgregel met ‘Geen aansluiting’.

Bus 52 is soms in afzonderlijke GTFS-ritten gesplitst bij Broadford Hospital. Alleen dezelfde vervoerder en lijn, actieve kalenders, exact dezelfde halte-ID, toegestane in-/uitstap en een interval van nul tot tien minuten kunnen als geplande overstap worden getoond. De oorspronkelijke beide rit-ID’s blijven bewaard. Dit bewijst niet dat het hetzelfde voertuig is. Broadford krijgt dan aankomst én vertrek. De drie gesplitste 919-delen worden niet stilzwijgend als doorgaande bus samengevoegd.

CalMac heeft op 6 december 2026 voor Mallaig–Armadale alleen de winterdienstregeling tot en met 25 maart 2027 bevestigd: `https://www.calmac.co.uk/route-information/mallaig-armadale/`. De ruimere GTFS-kalender is geen zelfstandig bewijs van een bevestigde zomerdienstregeling. Daarom begrenst `publishedEnd` in de routedefinitie deze tabel. Pas de grens pas aan wanneer de nieuwe officiële dienstregeling beschikbaar en gecontroleerd is.

## Belasting en foutafhandeling

De eerste import start op aanvraag of twee minuten na opstarten, los van de bestaande spoorimport. Een gedeelde worker downloadt maximaal eenmaal per 24 uur; bij fouten volgt hooguit na vijftien minuten een herpoging. Een verse bestaande cache wordt na een herstart hergebruikt. Een mislukte vervanging behoudt de vorige gevalideerde index; ouder dan zeven dagen niet automatisch getoond.

De ZIP wordt gestreamd; shapes worden niet uitgepakt. Limieten: 768 MiB download, vijf minuten netwerk, zes minuten worker, 128 MiB V8-workerheap, 2 GiB uitgepakte stoptabel, maximaal 64 KiB per CSV-record. CSV-volgorde en volledigheid worden gevalideerd; bij gewijzigde afhankelijkheidsvolgorde wordt niets gepubliceerd. Alleen relevante routes/ritten/halte-events komen in SQLite, samen met halte- en kalenderreferenties. Het hele nationale stoptijdenbestand blijft niet in het webgeheugen. Maximaal acht wachtende en één gelijktijdige leesopdracht, vijftien seconden per leesworker. Geen verzoek per trein, bus, boot of bezoeker aan de leverancier.

Cache standaard onder de tijdelijke systeemmap `treinrondreis-scotland-timetable`; `SCOTLAND_TIMETABLE_CACHE_DIR` kan een bestaande persistente opslag aanwijzen. Er is geen productieconfiguratie of toegangsrecht gewijzigd. Tijdelijke opslag kan bij een deployment verdwijnen en vraagt dan opnieuw één import. Een dagimport is circa 500 MB netwerk in de gecontroleerde bronversie; de regionale bron is groot, de bewaarde index is klein.

## Controle en gegevensbescherming

Alleen-lezen bronproef op 6 december 2026: bronversie `20261127_051809`; 741 geselecteerde bronritten, 14.360 halte-events, SQLite-index 7.966.720 bytes. De echte streamingimport slaagde met de 128 MiB V8-heaplimiet. Dit is geen meting van het totale productiegeheugen. De downloadtijd is niet de publicatiedatum van de bron.

Voorbeeld 21 december: vier Inverness–Kyle-treinen, twee bruikbare vervolgbussen. Voor 7 december vindt de spoorbron geen rechtstreekse trein op dit traject; dat wordt niet vertaald naar een claim van uitval. De busbron markeert Kyle in de noordwaartse 915 als alleen instappen, waardoor de terugverbinding Fort William–Kyle niet wordt gefabriceerd. Deze bronbeperking blijft zichtbaar als ontbreken van ritten; de toestemmingsvlag wordt niet overschreven.

Tests gebruiken fictieve reizigersvrije dienstregelingen: CSV-chunkgrenzen, kalenders/uitzonderingen, in-/uitstapbeperkingen, echte minimumoverstappen, middernacht en Britse zomer-/wintertijd, onvolledige bronnen, versieconflicten, importfouten/cachehergebruik, richting/datum en mobiele breedte. Geen klantgegevens, sleutels of bronbestanden in Git. Geen wijzigingen in Sanity. Technisch actief: vaste bron-URL, leesqueryvalidatie, escapen van tabeltekst, begrensde worker/queue en behoud van de oude index. Dit wijzigt geen accountrechten en is geen onafhankelijke uptimebewaking.
