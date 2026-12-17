# Instellingen, taal, thema en MCP-integraties

## Instellingen openen

De instellingenknop linksonder op Start opent het instellingenpaneel. Het paneel heeft drie secties: Algemeen, Integraties en Over.

![Instellingen ▸ Algemeen, waar taal, thema, automatisch opslaan en de schakelaar voor gebruiksstatistieken staan](img/settings-general.png)

## Taal

- De instellingen bieden **23 interfacetalen**: Engels, vereenvoudigd Chinees, Japans, Koreaans, Frans, Duits, Spaans, Thais, Indonesisch, Russisch, Arabisch, Portugees, Italiaans, Pools, Tsjechisch, Nederlands, Maleis, Hebreeuws, Hindi, traditioneel Chinees, Vietnamees, Turks, Hongaars.
- Wisselen gaat meteen in en blijft behouden; de systeemenubalk wordt in de nieuwe taal opgebouwd.

## Thema

Licht / Donker / Systeem volgen. Systeem volgen volgt het uiterlijk van het besturingssysteem en de editors veranderen mee zonder te flikkeren.

## Algemeen

- **Anonieme gebruiksstatistieken verzenden** — standaard ingeschakeld. Gebruikt Google Analytics 4 en stuurt uw openbare IP en transportmetadata; documentinhoud en bestandsnamen worden nooit verzameld, en elke gebeurtenis draagt slechts een type zoals "een .docx geopend". U kunt dit hier op elk moment uitschakelen.
- **Alle documenten automatisch opslaan** zet AutoSave standaard aan in elke editor; u kunt het voor één venster nog steeds uitschakelen.
- **Uitgesloten mappen** — bestanden in deze mappen blijven buiten Recent, zoeken en sessieherstel.
- **Opslaglocatie** met de knop **Wijzigen** en **Standaardapp voor Office-documenten** om .docx / .xlsx / .pptx aan GenOffice toe te kennen.

## Over

- **Versie**, de GitHub-link van het project en een knop **Geef een ster op GitHub**.
- **Updatekanaal**: Stabiel of Bèta. Wijzigen gaat meteen in en controleert op een update; een Bèta-installatie wordt niet teruggezet naar Stabiel.

## Standaardapp-koppelingen

Met de instellingen kun je GenOffice registreren als verwerker van .docx / .xlsx / .pptx / .pdf en vergelijkbare bestanden (registratie van de standaardapp op systeemniveau; bevestiging wanneer daarom wordt gevraagd).

## Mededelingen over software van derden en updates

- Help ▸ Kennisgevingen over software van derden: het volledige overzicht van opensourcelicenties dat met de app is meegeleverd.
- Help ▸ Controleren op updates…: start een handmatige controle; bij een nieuwere versie wordt je gevraagd die te installeren.

## MCP-integratie (voor gevorderde gebruikers / MCP-clients)

**Integraties** is het paneel dat GenOffice met externe hulpprogramma's en coding agents verbindt, en daarvoor is er een eigen artikel: Verbinden met een coding agent. De korte versie — gebruik de lokale opdrachtregel of MCP, volg dat onderdeel en start daarna een sessie vanuit je client.

![Instellingen ▸ Integraties: status van de CLI-launcher en MCP-configuratieopties](img/settings-integrations.png)

Onder **Lokale HTTP-server** kan de app de server ook zelf draaien — een inschakelschakelaar en een poort —, terwijl **Geavanceerd** de URL voor de statuscontrole en het logbestand toevoegt, in plaats van hem over te laten aan de assistent. Hij luistert alleen op localhost.

## Commandoregel in één oogopslag

| Opdracht              | Wat het doet               |
| --------------------- | -------------------------- |
| `genoffice <bestand>` | opent een bestand          |
| `genoffice mcp`       | start de lokale MCP-server |
| `genoffice --help`    | alle opdrachten en opties  |
