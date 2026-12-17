# Impostazioni, lingua, tema e integrazioni MCP

## Apertura delle impostazioni

Il pulsante delle impostazioni in basso a sinistra in Home apre il pannello delle impostazioni. Ha tre sezioni: Generale, Integrazioni e Informazioni.

![Impostazioni ▸ Generale, dove si trovano la lingua, il tema, il salvataggio automatico e l'interruttore delle statistiche di utilizzo](img/settings-general.png)

## Lingua

- Le impostazioni offrono **23 lingue per l'interfaccia**: inglese, cinese semplificato, giapponese, coreano, francese, tedesco, spagnolo, thai, indonesiano, russo, arabo, portoghese, italiano, polacco, ceco, olandese, malese, ebraico, hindi, cinese tradizionale, vietnamita, turco, ungherese.
- Il cambio ha effetto immediato e viene ricordato; la barra dei menu nativa viene ricostruita nella nuova lingua.

## Tema

Chiaro / Scuro / Segui il sistema. L'opzione Segui il sistema segue l'aspetto del sistema operativo e gli editor si adattano in sincronia senza sfarfallii.

## Generale

- **Invia statistiche di utilizzo anonime** — attivo per impostazione predefinita. Utilizza Google Analytics 4 e invia il tuo IP pubblico e i metadati di trasporto; i contenuti dei documenti e i nomi dei file non vengono mai raccolti e ogni evento porta solo un tipo come «aperto un .docx». Puoi disattivarlo qui in qualsiasi momento.
- **Salva automaticamente tutti i documenti** attiva il salvataggio automatico per impostazione predefinita in ogni editor; puoi comunque disattivarlo per una singola finestra.
- **Cartelle escluse** — i file in queste cartelle restano fuori da recenti, ricerca e ripristino della sessione.
- **Posizione di salvataggio** con il pulsante **Cambia** e **App predefinita per i documenti Office** per far gestire a GenOffice .docx / .xlsx / .pptx.

## Informazioni

- **Versione**, il collegamento GitHub del progetto e un pulsante **Metti una stella su GitHub**.
- **Canale di aggiornamento**: Stabile o Beta. Modificarlo ha effetto immediato e controlla la presenza di un aggiornamento; non riporta un'installazione Beta alla versione Stabile.

## Associazioni come app predefinita

Le impostazioni possono registrare GenOffice come gestore dei file .docx / .xlsx / .pptx / .pdf e simili (registrazione dell'app predefinita a livello di sistema; conferma quando richiesto).

## Note sul software di terze parti e aggiornamenti

- Aiuto ▸ Note sul software di terze parti: l'elenco completo delle licenze open source incluso nell'app.
- Aiuto ▸ Controlla aggiornamenti…: avvia un controllo manuale; se c'è una versione più recente ti propone di installarla.

## Integrazione MCP (per utenti avanzati / client MCP)

**Integrazioni** è il riquadro che collega GenOffice a strumenti esterni e agenti di programmazione, e ha un articolo tutto suo: Collegare un agente di programmazione. In breve — usa la riga di comando locale oppure MCP, segui quella sezione, poi avvia una sessione dal tuo client.

![Impostazioni ▸ Integrazioni: lo stato del launcher CLI e le opzioni di configurazione MCP](img/settings-integrations.png)

Sotto **Server HTTP locale** l'app può anche eseguire il server per conto proprio — un interruttore di attivazione e una porta — e **Avanzato** aggiunge l'URL di controllo integrità e il file di registro, invece di lasciarlo all'assistente. Ascolta solo su localhost.

## Riepilogo rapido dei comandi

| Comando            | Cosa fa                      |
| ------------------ | ---------------------------- |
| `genoffice <file>` | apre un file                 |
| `genoffice mcp`    | avvia il server MCP locale   |
| `genoffice --help` | tutti i comandi e le opzioni |
