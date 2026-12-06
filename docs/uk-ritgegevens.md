# Britse live ritdetails

Het bestaande publieke Darwin-abonnement en RDM_LDB_API_KEY worden hergebruikt voor GetDepBoardWithDetails (30 vertrekken). De kaart toont per trein uitklapbare volgende haltes met geplande, verwachte of gemelde haltetijd. De publieke calltijd identificeert aankomst en vertrek niet afzonderlijk; daarom worden deze tijden niet als aparte aankomst- of vertrekmetingen gepresenteerd. Geen treinnummer wordt afgeleid uit een serviceID of retail-ID.

Bij een onbeschikbare details-operatie wordt teruggevallen op het gewone GetDepartureBoard. Indien RDM_LDB_NEXT_API_KEY al is ingesteld, wordt hooguit eenmaal per bordverversing GetNextDeparturesWithDetails gevraagd voor maximaal 15 unieke eindbestemmingen. Verrijking gebeurt alleen bij dezelfde serviceID en geplande vertrektijd. Dit vervangt nooit de complete vertreklijst door de eerstvolgende trein per bestemming. Ontbrekende haltegegevens worden vermeld.

Per station geldt een gedeelde aanvraag/cache met minimaal 60 seconden tussen vernieuwingen, timeout 8 seconden per aanvraag, maximaal drie aanvragen per verversing en geen aanvraag per trein. Na fouten worden oudere gegevens niet als vers gemarkeerd; de bestaande leeftijdsgrenzen blijven gelden. Geen nieuwe achtergrondtaak of volledige dienstregelingsdownload. De bronpayload wordt teruggebracht tot maximaal 100 lichte halte-items per trein; formaties en overige ruwe velden gaan niet mee naar embeds. Sleutels blijven op de server.

Het nieuwe beheerfilter Stopt in gebruikt stationsnaam of CRS-code en staat los van bestaande eindbestemmings- en via-tekstfilters. Een vereiste overstap wordt niet als rechtstreekse stop gematcht. Een gemelde vervallen halte blijft als waarschuwing zichtbaar zonder de hele trein als opgeheven aan te merken.

Dit is actuele reisinformatie, geen toekomstige kalenderdienstregeling of historisch bewijsarchief. Voor toekomstige reisschemacontroles is de gepubliceerde NWR Schedule nodig: eerst actuele bronversie en datumdekking lezen, vervolgens de effectieve dienstregeling per UID, reisdatum, stationsvolgorde en halte-event vergelijken, inclusief korte-termijnwijzigingen. Buiten brondekking blijft een controle onbekend. Deze toekomstige import is hiermee niet geïmplementeerd.

Controles: node darwin-board.test.mjs, node embed-payload.test.mjs en node test-darwin-calling-points-browser.mjs (met de lokaal beschikbare browser of CI-browser). Alle testgegevens zijn fictief. Sanity blijft ongewijzigd.
