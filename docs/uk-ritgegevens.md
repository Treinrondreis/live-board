# Britse live ritdetails

Het bestaande publieke Darwin-abonnement en RDM_LDB_API_KEY worden hergebruikt voor GetDepBoardWithDetails (30 vertrekken). De kaart toont per trein uitklapbare volgende haltes met geplande, verwachte of gemelde haltetijd. De publieke calltijd identificeert aankomst en vertrek niet afzonderlijk; daarom worden deze tijden niet als aparte aankomst- of vertrekmetingen gepresenteerd. Geen treinnummer wordt afgeleid uit een serviceID of retail-ID.

Bij een onbeschikbare details-operatie wordt teruggevallen op het gewone GetDepartureBoard. Indien RDM_LDB_NEXT_API_KEY al is ingesteld, wordt hooguit eenmaal per bordverversing GetNextDeparturesWithDetails gevraagd voor maximaal 15 unieke eindbestemmingen. Verrijking gebeurt alleen bij dezelfde serviceID en geplande vertrektijd. Dit vervangt nooit de complete vertreklijst door de eerstvolgende trein per bestemming. Ontbrekende haltegegevens worden vermeld.

Per station geldt een gedeelde aanvraag/cache met minimaal 60 seconden tussen vernieuwingen, timeout 8 seconden per aanvraag, maximaal drie aanvragen per verversing en geen aanvraag per trein. Na fouten worden oudere gegevens niet als vers gemarkeerd; de bestaande leeftijdsgrenzen blijven gelden. Geen nieuwe achtergrondtaak of volledige dienstregelingsdownload. De bronpayload wordt teruggebracht tot maximaal 100 lichte halte-items per trein; formaties en overige ruwe velden gaan niet mee naar embeds. Sleutels blijven op de server.

Het nieuwe beheerfilter Stopt in gebruikt stationsnaam of CRS-code en staat los van bestaande eindbestemmings- en via-tekstfilters. Een vereiste overstap wordt niet als rechtstreekse stop gematcht. Een gemelde vervallen halte blijft als waarschuwing zichtbaar zonder de hele trein als opgeheven aan te merken.

De actuele borden zijn geen toekomstige kalenderdienstregeling of historisch bewijsarchief. Voor toekomstige datums is GB Transit / RDG aangesloten, via de openbare GTFS-publicatie van Planar Network: https://planarnetwork.github.io/gb-transit/. NWR Schedule is hiervoor niet nodig.

De nieuwe pagina /embed/uk-timetable heeft datumkeuze, een vertrekstation (naam of CRS) en optionele bestemming. /api/uk-timetable levert gepagineerd maximaal 100 ritten met afzonderlijke geplande aankomst en vertrek. Het publicatievenster uit feed_info.txt bepaalt de dekking, nooit kalenderregels tot 2099. Ritreferentie, UID, reisdatum en dienstregelingsdag blijven onderscheiden. Bij nachtritten worden maximaal twee vorige dienstdagen bekeken; tijden na 24:00 krijgen de correcte kalenderdatum.

De import controleert elk uur de publicatiemetadata, downloadt hooguit eenmaal per nieuwe versie en bouwt een index buiten het webproces. Alleen vaste bron-URL's, maximaal 40 MB ZIP, 256 MB workerheap, maximaal 240 seconden import, maximaal acht wachtende en één gelijktijdige leesopdracht. Stopregels worden incrementeel verwerkt naar SQLite; geen miljoenen halte-objecten in het webproces. Een nieuwe, gevalideerde index vervangt de oude atomair. Een ongeldige import behoudt de oude index; ouder dan drie dagen is geen bevestigde bron. Na een fout hooguit één herpoging per uur. De cache staat standaard in de tijdelijke systeemmap, herbouwt na verlies/herstart en kan via UK_TIMETABLE_CACHE_DIR op een bestaand persistent volume worden gezet. Geen aanvullende sleutel nodig.

De bestaande reisschemacontrole raadpleegt deze index voor herkenbare Britse ritten. Alleen één volledige match op instapstation, uitstapstation, vertrekdatum en beide geplande tijden wordt bevestigd. Een gewijzigde of ontbrekende rit wordt onbekend, nooit automatisch opgeheven. Retailreferenties worden niet als Europees treinnummer geïnterpreteerd en een behouden klantlabel geldt niet als afzonderlijk bevestigd ritnummer. Het bewijs vermeldt dit expliciet. De centrale registercontrole bewaart haar bestaande bewijs en versiegrenzen; Sanity wordt niet gewijzigd.

De bron modelleert bank-holiday-uitzonderingen niet volledig. Daarom haalt iedere nieuwe import ook de officiële GOV.UK-feestdagen voor Engeland/Wales en Schotland op. Een feestdag, ontbrekende feestdagenkalender of jaar buiten die kalender wordt niet automatisch bevestigd. De publieke pagina toont deze beperking. Dagelijkse wijzigingen na publicatie en realtime-uitval blijven bij Darwin horen.

Bronvermelding staat op de pagina en in de API: Rail Delivery Group via Planar Network / GB Transit, DfT / NaPTAN en National Rail Enquiries. De publicatie verwijst naar de Rail Settlement Plan-data-licentie en de bronlicenties; de softwarelicentie van de converter vervangt deze datavoorwaarden niet.

Eenmalige alleen-lezen bronproef op 6 december 2026: 325.004 ritten, 3.468.042 halte-events, venster 5 december 2026 t/m 5 maart 2027, volledige lokale import ongeveer 36 seconden. Een afzonderlijke importproef mat een procespiek van circa 366 MiB RSS, inclusief worker en ZIP-buffers; dit is niet het totale productiegeheugen van de app. Paddington–Bath en Inverness–Edinburgh zijn gevonden; de datumgrens weigerde juli 2027. Dit is bewijs van verwerking, geen garantie dat elke bronrit inhoudelijk correct is.

Controles: node darwin-board.test.mjs, node embed-payload.test.mjs en node test-darwin-calling-points-browser.mjs (met de lokaal beschikbare browser of CI-browser). Ook node uk-timetable.test.mjs en node test-uk-timetable-browser.mjs controleren datumvenster, middernacht, rijddagen, feestdagen, eenduidigheid en interface. Alle testgegevens zijn fictief. Sanity blijft ongewijzigd.


## Glasgow–Mallaig en gevraagde stations

Alle 16 expliciet gevraagde Britse stations zijn beschikbaar in het vertrekbordenbeheer. De ontbrekende London King’s Cross (KGX), London Waterloo (WAT) en Cardiff Central (CDF) zijn toegevoegd aan de bestaande on-demand Darwin-aansluiting; geen nieuwe achtergrondpoller per station. Borden zijn bereikbaar op /embed/<station-slug>.

/embed/glasgow-mallaig en /api/glasgow-mallaig-timetable tonen per geselecteerde richting en datum de doorgaande Glasgow Queen Street–Mallaig-treinen. De tabel toont bij het beginpunt alleen vertrek en bij het eindpunt alleen aankomst; tussenstations hebben beide. Maximaal vier treinkolommen per tabelblok voorkomt horizontaal schuiven in smalle embeds.

De heenritten zijn in GTFS verdeeld in rijtuigdelen. Schema 2 indexeert daarom uitsluitend expliciete transfers.txt-koppelingen van type 4 (in-seat): beide ritkalenders actief, exacte koppelhaltes en juiste volgorde, maximaal één gekoppeld vervolgdeel en twee uur koppeltijd. Er worden geen aansluitingen afgeleid uit alleen passende tijden. Beide oorspronkelijke rit-ID’s en dienstdagen blijven aanwezig in de API. Een schemawijziging bouwt de index opnieuw op, ook bij ongewijzigde bronversie.

Alleen-lezen bronproef: 7 december 2026 geeft drie ritten per richting, inclusief Glasgow 08:22–Mallaig 13:40. Heen/terug staan nooit door elkaar in één tabel. Tests gebruiken uitsluitend fictieve ritten en controleren expliciete koppeling versus gewone overstap, rijddagen, richtingkeuze, datumkeuze en de mobiele weergave.


### Compacte Glasgow–Mallaig-tabel

Standaard acht hoofdhaltes: Glasgow Queen Street, Crianlarich, Rannoch, Corrour, Fort William, Glenfinnan, Arisaig en Mallaig. Alleen Crianlarich en Fort William krijgen aankomst én vertrek; elders vertrek, bij het einde aankomst. De knop Alle haltes tonen schakelt lokaal tussen de tien compacte regels en het complete overzicht en blijft behouden bij een andere datum of richting.

Per richting wordt de bestaande bronselectie aangevuld met Fort William–Mallaig of Mallaig–Fort William. Overlappende trip-ID’s én dienstdagen voorkomen dubbele kolommen voor het lokale deel van een doorgaande trein. Lokale treinen krijgen een label; buiten hun eigen traject staan streepjes, en op hun eigen beginpunt is er geen aankomst, op hun eindpunt geen vertrek. Twee verschillende bronversies worden niet gemengd. Kolommen staan op tijdsvolgorde aan de Mallaig-zijde.


### Sleeperkolom

De selectie bevat ook gepubliceerde ritten Glasgow Queen Street–Fort William en de terugrichting, zonder de reeds getoonde doorgaande treinen te verdubbelen. De operatornaam identificeert Caledonian Sleeper; de kolom vermeldt Tot/Vanaf Fort William. Voor een trein die daar eindigt staan geen vertrektijd of Mallaig-tijden. Bronproef 7 december 2026: Caledonian Sleeper 05:48–10:00, naast drie doorgaande Glasgow-treinen en de lokale Fort William–Mallaig-trein (vijf kolommen totaal, in begrensde tabelblokken). Alleen ritten die op de gekozen datum in de bron staan worden getoond.

### Herstel bij tijdelijk onbeschikbare vertrekgegevens

Darwin gebruikt per station één gedeelde aanvraag. Een timeout van het bord met tussenstops valt terug op het gewone bord. Na tijdelijke fouten volgen nieuwe pogingen na 15, 30 en maximaal 60 seconden; na succes blijft de normale 60-seconden-cache gelden. Authenticatie- en quota-antwoorden houden de minuut wachttijd. Recent geladen resultaten blijven bij een fout beschikbaar tot de bestaande grens van vijf minuten, met de oorspronkelijke meettijd; daarna worden ze weggelaten.

De embed controleert elke 20 seconden en tijdens opstarten sneller, begrenst een eigen aanvraag op 20 seconden en controleert opnieuw wanneer een mobiele browser weer zichtbaar of online wordt. Een onbeschikbare bron krijgt een oranje indicator en een expliciete melding, niet een tekst die een leeg maar geldig vertrekbord suggereert. De gegevensbron kan nog steeds tijdelijk falen; deze maatregelen voorkomen geen storing bij de leverancier.
