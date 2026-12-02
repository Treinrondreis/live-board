# Zweedse realisaties

Treinen 93, 94, 98 en 99 worden bij opstarten en elk uur bij Trafikverket
opgehaald. Iedere aanvraag herleest zeven dagen, voor herstel en correcties.
De bron kan een kortere historie leveren; ontbrekende ritten worden niet
als uitgevoerd of op tijd opgeslagen.

`swedish_train_realizations` bewaart alleen geadverteerde reizigershaltes met
een werkelijke tijd of expliciete uitval. Aankomst en vertrek blijven apart.
De precieze tijd heeft voorrang boven de op minuten afgeronde bronwaarde.
Verwachtingen worden niet als realisatie opgeslagen. Ongeldige brondatums
zoals jaar 0001 blijven leeg; de geplande gebeurtenistijd blijft beschikbaar.
De tabel bevat vaste bron Trafikverket en geen persoonsgegevens.

Er staat één bijgewerkt record per bronactiviteit, geen stroom van snapshots.
PostgreSQL schrijft in één batch; SQLite gebruikt een transactie. Oude
bronwijzigingen overschrijven geen nieuwere. De geplande gebeurtenistijd
bepaalt de bewaartermijn van 90 dagen. De uurtaak ruimt ook op als de bron
onbereikbaar is. Bestaande, andere observatietabellen blijven ongewijzigd.

Status: `/api/sweden/status`, veld `realizations`. `lastSuccessAt` betekent
dat zowel ophalen als opslag gelukt is; `count` is het aantal records uit
de laatste scan, niet het totale archief. De taak draait op de server,
onafhankelijk van een Codex-chat, zolang de service draait.

Deze wijziging maakt nog geen nieuw openbaar historisch overzicht.
Geen nieuwe sleutel vereist: bestaande `TRAFIKVERKET_API_KEY` wordt gebruikt.
