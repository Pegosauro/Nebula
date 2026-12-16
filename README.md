# Nebula

PWA locale per note Markdown, collegamenti e configuratori tecnici. Versione **0.48.0**.

## Uso quotidiano

1. Apri Nebula e collega una cartella con **Apri Vault** in un browser desktop compatibile con File System Access API.
2. Usa **File** per note e documenti, **Cerca** per la ricerca, **Strutture** per gli alberi e **Configuratori** per progetti, regole e distinte.
3. Le note sono file `.md`; le strutture sono file `.tree.json`; i configuratori sono file `.config.json`. I contenuti restano nella cartella scelta e si salvano automaticamente. Gli errori e i conflitti richiedono attenzione prima di chiudere il documento.

Il Vault diretto richiede un browser compatibile. La disposizione per schermi piccoli non sostituisce il supporto alle API del filesystem.

In **Strutture**, apri un albero e clicca **Note**, accanto a **Esporta**. Il pannello laterale mostra il testo completo delle note, con ricerca e filtro per categoria. Usa **Nuova nota** per aggiungerne una all’albero. Dal menu **⋯** puoi modificare la nota, cambiare categoria, fissarla in alto o eliminarla. Il colore di sfondo segue la categoria. Le note dell’albero si salvano insieme alla struttura nel Vault.

In **Task → Lista**, **Mostra completate** nasconde o mostra le attività già concluse e ricorda la scelta per il Vault nel browser. La **Matrice** continua a mostrare le attività aperte. Le task completate con questa versione passano nel Cestino dopo 7 giorni (al prossimo controllo di Nebula con il Vault collegato) e sono recuperabili per 7 giorni. Le vecchie task senza data non scadono. Una task ripristinata dopo la scadenza conserva la spunta, senza un nuovo conto alla rovescia: il conteggio riparte solo se la riapri e la completi di nuovo.

Nelle **Proprietà** di una nota dentro una cartella, **Apri questa nota dalla cartella padre** la imposta come nota di apertura. Un clic sul nome della cartella espande l’elenco e apre la nota collegata. Un secondo clic comprime l’elenco. La freccia agisce solo sull’elenco e l’icona del collegamento si vede al passaggio del mouse. Ogni cartella conserva una sola associazione nel file locale `.nebula-opening-note.json`.

Per cambiare l’icona di un **Pulsante di testo**, apri la configurazione con il tasto destro e clicca sull’icona attuale. La scelta si vede subito in anteprima e viene salvata nella nota con **Salva**. **Originale** ripristina l’icona predefinita.

I link HTTP e HTTPS su una riga a sé appaiono come schede. In **Scrivi**, usa il tasto destro o **⋯** per cambiare testo, indirizzo, icona e colore. Nel corpo di una frase il link resta sottolineato e il tasto destro permette di modificare testo e indirizzo. Le schede restano normali collegamenti Markdown e salvano l’aspetto nel titolo del link.

In **Proprietà → Font PDF** scegli Predefinito, MP_Hand o Handy. In stampa usa A4 al 100%. La scelta vale per stampa e PDF anche offline. MP_Hand include Regular, Bold, Italic e Bold Italic. Per Handy il browser simula grassetto e corsivo.
Con MP_Hand 3.8 e Handy i bordi delle tabelle in stampa e nei PDF hanno un tratto a matita fine. Predefinito mantiene i bordi uniformi.
In stampa e nei PDF gli a capo singoli sono rispettati e ogni riga vuota occupa 5 mm, anche nelle liste e nelle citazioni. Le spaziature delle tabelle e delle cornici restano invariate.
In stampa e nei PDF le righe delle tabelle seguono il passo di 5 mm anche quando si ripete l’intestazione. Con MP_Hand e Handy le citazioni, i suggerimenti e gli avvisi hanno cornici a matita con icone sul bordo superiore. Il bordo inferiore dista al massimo un quadretto dall’ultima riga di testo.

**Carta PDF** offre pagina bianca, quadretti o puntini da 5 mm con tre intensità. La nota salva le preferenze in `pdfFont`, `pdfSize`, `pdfPaper` e `pdfIntensity`. Senza impostazioni la pagina è bianca. In **Dimensione PDF**, Standard usa 3 mm per il corpo e 6/5/4/3 mm per H1–H4, calibrati sulla H maiuscola. Piccolo riduce tutte le altezze di 1 mm e Grande le aumenta di 1 mm. Standard è la scelta iniziale e rimuove il campo `pdfSize`. Le linee di base distano 5 mm nel testo ordinario e 10 mm nei titoli e nei passaggi fra titoli e testo. Gli H2 proseguono sulla pagina corrente. Il **Separatore** manda il contenuto successivo a pagina nuova. La linea del separatore è visibile solo nella nota.

## Configuratore 0.26.0 e Vault di prova

- **Apri Vault di prova**, in benvenuto e Impostazioni, crea file di esempio nell’archivio locale del browser (OPFS), separato dalle cartelle personali. La riapertura conserva i file già presenti. La copia [ZIP](public/samples/Nebula-Vault-Test.zip) si può estrarre e aprire come normale cartella desktop.
- Il campione contiene 32 file: note collegate, 24 schede tecniche, tre configuratori e la struttura `Strutture/FL · Tenda finestra.tree.json`. Pergola dimostrativa usa domini finiti; Misure libere verifica numeri senza passo; Diagnostica intenzionale contiene errori di definizione dichiarati.
- Scelte, vista, filtri del grafo e zoom sono ricordati localmente per Vault e progetto, anche dopo la riapertura dell’app. **Azzera scelte** li rimuove esplicitamente per la configurazione corrente. I file del progetto non vengono modificati da queste preferenze.
- Catalogo con ricerca e filtri per famiglia, gruppo, regola e misura. I comandi secondari sono nel menu ⋯; il riordino viene disabilitato con filtri attivi per proteggere gli elementi nascosti.
- Distinta a colonne con codice, descrizione, misura per pezzo, quantità e stato distinti; ricerca, ordine e raggruppamento per famiglia/gruppo. La ricerca della vista non filtra l’esportazione CSV, che mantiene la distinta completa delle scelte.
- Validazione immediata di parametri e componenti; dipendenze nominate prima della cancellazione. X/Esc chiedono conferma quando si scarta una bozza; Annulla scarta esplicitamente.
- Scheda componente con riepilogo, dati, misura per pezzo e regola/quantità. Le azioni avanzate si espandono; le condizioni E/O/NON mantengono la propria struttura.
- Prova delle condizioni sulle scelte correnti: Vera, Falsa o In attesa, con frase leggibile e parametri ancora da scegliere. Grafo con zoom, adattamento alla finestra, ricerca componenti e selezione multipla esplicita.

Percorso verificabile: TELO Sì prima del MODELLO → MODELLO TELO → Larghezza 300 cm → PR001 con misura 299 cm e quantità 2 pz. Dettagli: [guida del configuratore](docs/CONFIGURATOR_GUIDE.md).

## Interfaccia 0.25.0

- **Pannelli contestuali:** nessun pannello vuoto nella schermata di benvenuto; Inizio non mostra l'ispettore di un documento precedente. L'ispettore segue il documento attivo o il grafo.
- **Disposizioni separate:** visibilità dei pannelli ricordata localmente per note, grafo, configuratori e altre aree. Le Impostazioni sospendono i pannelli senza cancellarne la disposizione. Le preferenze iniziali valgono nelle aree non personalizzate.
- **Navigazione:** icone con suggerimenti completi oppure nomi estesi su desktop. Usa le doppie frecce in basso o Impostazioni → Layout → Nomi nella navigazione. Negli schermi stretti le destinazioni restano raggiungibili nella barra scorrevole.
- **Configuratore:** Utilizzo contiene Esplora, BOM e Grafo; Definizione contiene Parametri e Componenti; Controlli contiene Analisi. Ogni vista resta accessibile con un clic. La BOM continua a chiudere l'ispettore quando la selezioni.
- **Salvataggio:** barra di stato con Salvato nel Vault, Modifiche in attesa, Salvataggio, Non salvato o Conflitto sul file. Il Configuratore usa gli stessi testi. L'assenza di connessione è un'informazione separata.
- **Leggibilità:** marchio sempre intero, controlli delle impostazioni coerenti, testi secondari più contrastati e densità compatta che riduce gli spazi senza rimpicciolire i testi.

## Avvio e verifica

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

`npm run test:e2e` esegue gli scenari browser configurati quando l'ambiente dispone del browser e del server previsti da Playwright. La build produce `dist/` e include il service worker PWA. Quando un aggiornamento è pronto, usa il banner dell'app per applicarlo dopo aver salvato il lavoro.

## Documentazione

- [Architettura corrente](docs/ARCHITECTURE.md)
- [Guida del configuratore](docs/CONFIGURATOR_GUIDE.md)
- [Dettagli e storia delle funzionalità](docs/FEATURE_HISTORY.md)
- [Cronologia delle release](CHANGELOG.md)
- [Verifiche](docs/QA_REPORT.md)

## Schizzi nelle note

In **Scrivi**, scegli la penna **Schizzo** accanto a Immagine. Puoi anche digitare `/sketch` all’inizio della riga e confermare, oppure premere Ctrl/⌘ Alt S.

- Disegna subito con la matita. Tieni il puntatore fermo per 0,4 secondi prima di rilasciare. Nebula distingue linee, spezzate, archi, ellissi e profili chiusi. La tolleranza predefinita è 6° e si regola accanto alla matita. Le direzioni vicine ai multipli di 15° o parallele e perpendicolari ai segmenti del piano vengono corrette. Sono suggerimenti durante il disegno, senza vincoli permanenti. Continua a trascinare per regolare il risultato, oppure premi Esc prima del rilascio per recuperare il tratto originale. **A mano** e **Preciso** cambiano il tratto di tutto il disegno.
- Trascina per creare forme, frecce e quote. Maiusc vincola la direzione o le proporzioni, Alt ignora gli agganci. Una quota mostra la distanza sul piano del disegno, con griglia da 5 mm. Scrivi nell’etichetta per sostituirla, per esempio con `L − 50`. La stampa si adatta alla pagina e non garantisce la scala reale.
- Con **Profilo** fai clic sui vertici e chiudi con Invio o sul punto iniziale. Prova **Staffa a L** sul foglio vuoto. Seleziona un profilo chiuso e premi **E** per estruderlo. Regola la profondità da 0 a 150 mm e trascina con **Ruota vista**. **Isometria** ripristina l’inquadratura. In **Modello** scegli Frontale, Sopra o Lato. Con il focus sul foglio, Tab cambia piano. Trascina con il pulsante destro per ruotare o con la rotellina premuta per spostare. La rotellina ingrandisce intorno al cursore e F inquadra il disegno.
- In Modello usa Seleziona o Ruota vista e fai doppio clic su una faccia piana. Traccia un contorno chiuso e scegli **Foro** per sottrarre materiale dai solidi precedenti lungo la normale alla faccia. Imposta una profondità almeno pari allo spessore per ottenere un foro passante. Le lavorazioni conservano il piano scelto e non seguono automaticamente cambiamenti del solido. Usa profili semplici senza autointersezioni. L’SVG conserva il modello modificabile e incorpora una vista raster dei solidi per l’anteprima e la stampa.
- **Seleziona** sposta gli elementi e permette di regolare i punti con le maniglie. Usa Canc per rimuovere l’elemento. Ctrl/⌘ Z annulla, Ctrl/⌘ Maiusc Z ripristina.
- Incolla una foto oppure apri PNG, JPEG o WebP fino a 6 MB. La foto rimane sullo sfondo. **Libreria** inserisce una copia di uno schizzo del Vault. Puoi anche scaricare e reimportare un SVG creato da Nebula.
- **Fine**, Ctrl/⌘ S o un clic sullo sfondo del dialogo inseriscono il disegno nella nota. Esc annulla il profilo in corso o propone di uscire senza salvare. Doppio clic sullo schizzo in Scrivi per modificarlo. In una pagina bloccata si apre l’anteprima.

Ogni versione usa un nuovo allegato SVG nella cartella `attachments`. La nota mantiene un riferimento Markdown standard. Le modifiche interessano solo l’occorrenza aperta. Conserva i metadati dell’SVG per poterlo modificare. Un allegato può occupare al massimo 20 MB.

### Schizzi guidati e operazioni 3D

Un nuovo schizzo nasce in 2D senza piano. **Matita guidata** mostra segmenti dritti già durante il trascinamento; ripartendo dall’ultimo estremo si possono concatenare e chiudere. In **Seleziona**, sposta i vertici con le maniglie quadrate. Trascina un cerchio per curvare il lato corrispondente anche su rettangoli, spezzate e profili chiusi. La curva è un arco circolare a raggio costante. Clicca la maniglia rotonda per digitare il raggio in mm e conferma con Invio. Il valore minimo è metà della distanza tra i vertici. Spostare gli estremi conserva il raggio e impedisce di superare il diametro. Riporta la maniglia al centro della corda per raddrizzare il lato. Le vecchie curve mantengono la geometria originale finché non ne modifichi la curvatura. La matita libera resta disponibile.

Aprendo **Modello** o usando **Estrudi** per la prima volta, scegli sul cubo **Superiore**, **Frontale** o **Destro**. Il profilo chiuso può estrudere davanti, dietro, su due lati con quote distinte o simmetricamente. Dopo il primo volume, **Matita guidata** permette di scegliere una faccia esterna; il foglio si orienta frontalmente. Usa **Estrudi** per aggiungere un volume o **Taglia** per asportare dal solo corpo che ospita la faccia, con profondità o passante. L’albero raccoglie profili, estrusioni e tagli; **Modifica profilo** mostra le maniglie dello schizzo selezionato. Se il corpo ha lavorazioni collegate, rimuovi prima queste ultime. Gli schizzi SVG legacy continuano a essere leggibili.

Con **Seleziona e sposta**, trascina dal vuoto verso destra per includere solo i segmenti interamente nella finestra blu. Verso sinistra, il rettangolo verde tratteggiato include anche quelli attraversati. Trascina uno dei lati evidenziati per spostarli insieme, Esc deseleziona e Canc elimina. Per proteggere i solidi, non è consentito aprirne il profilo eliminando singoli lati.

Lo stile a mano mantiene il tratto senza tratteggio del riempimento. Quando scegli una faccia, il colore evidenzia la superficie piana visibile e collegata. Gli SVG già salvati mantengono l’anteprima originale finché non modifichi e salvi lo schizzo.
