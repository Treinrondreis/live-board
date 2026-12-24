# Narvik: aankomst- en vertrekmetingen

De server vraagt elke minuut Bane NOR SIRI-SM op voor station `NK`, uitsluitend
reizigerstreinen. Dit is één klein stationsverzoek, zonder sleutel. De bron kan
een lege lijst leveren: dat bevestigt geen aankomst of punctualiteit.

`narvik-history.mjs` bewaart één record per brontreinnummer, meetsoort en geplande
gebeurtenistijd in `narvik_train_measurements`, gedurende 90 dagen. De geplande
lokale meetdatum (Europe/Oslo) bepaalt de rapportdatum, niet de vorige vertrekdag
van de nachttrein. Er worden geen nummers gegist of treinen aan elkaar gekoppeld.

- `ActualArrivalTime` / `ActualDepartureTime`: bevestigde realisatie.
- Expliciete verwachting: als verwachting opgeslagen, nooit als realisatie.
- Alleen geplande tijden, of een gelijkluidende standaardverwachting met
  `noReport`: geen realtime meting en geen veronderstelde +0.
- Expliciete uitval geldt alleen voor de genoemde aankomst of het genoemde vertrek.
- Een definitieve realisatie wordt niet door een latere verwachting vervangen.
- Oude bronwijzigingen overschrijven nieuwere niet; uitval kan worden ingetrokken.
- Ook bij een bronfout worden records ouder dan 90 dagen verwijderd.

De aanvraag heeft een timeout van 20 seconden en een antwoordlimiet van 2 MB.
Afgekorte of foutieve XML wordt afgewezen. Voorgaande meetwaarden blijven bewaard.
Status: `/api/narvik/history/status`. `lastSuccessAt` betekent dat ophalen en opslag
zijn gelukt; `waiting` betekent een geldige lege bronlijst. `lastActualArrivalAt`
betekent een in deze serverrun waargenomen bevestigde aankomst, niet een verwachting.
Na een herstart blijven de historische metingen in de database beschikbaar.

In `/treinrapport` kiezen de noord- en zuidtabellen bij Narvik automatisch Bane NOR;
de andere stations behouden Trafikverket. Klik op een waarde voor bron en meetsoort.
Dit wijzigt geen Sanity-gegevens en vereist geen lokale Codex-automatisering.

Bronnen:

- [Bane NOR open data en SIRI-documentatie](https://www.banenor.no/apne-data-fa-togtidene-gratis-pa-nett-og-skjermer/)
- [Officiële Narvik-stationcode in de schermgenerator](https://www.banenor.no/lag-din-egen-informasjonsskjerm/)
