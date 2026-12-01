# Parco IoT — app di consultazione (sola lettura)

Pagina web statica per GitHub Pages. Mostra, parco per parco, lo stato di ogni albero
(pende, muto, attenzione, regolare, non valutato), la mappa con i pin colorati e il vento.
Toccando un albero si apre la sua pagina: stato, grafici, posizione sulla mappa e fotografie.
Legge la vista `v_albero_completo` di Supabase, le serie dei grafici dalle funzioni `serie_rapporto_oraria`
e `risposta_direzione_oraria` (in sola lettura) e le fotografie dalla funzione `archivio`. Scrive solo l'iscrizione del telefono alle notifiche (dal 30/11/2026).

## I file
| File | A cosa serve |
|---|---|
| `index.html` | la pagina |
| `stile.css` | l'aspetto |
| `config.js` | indirizzo di Supabase, chiave **pubblica**, soglia del silenzio (24 h), ogni quanto si aggiorna |
| `logica.js` | le regole (come si decide lo stato di un albero) |
| `accesso-app.js` | il login (ruoli ammessi: `tecnico`, `admin`) |
| `app.js` | Home (fascia dei problemi, elenchi, mappa, vento) e pagina dell'albero (grafici, posizione, foto) |
| `grafici.js` | i due grafici della pagina dell'albero, disegnati in SVG senza librerie |
| `extra.js` | alberi nascosti, collegamento alla vista 3D, icone |
| `notifiche-app.js` | il riquadro delle notifiche (attiva, prova, disattiva, guida per iPhone) |
| `sw.js` | riceve le notifiche anche ad app chiusa e, al tocco, apre la pagina dell'albero |
| `manifest.webmanifest`, `icone/` | nome, colori e icone dell'app aggiunta alla schermata Home |
| `vendor/` | la libreria della mappa (Leaflet, licenza BSD-2) |

## Novità del 30/11/2026 — notifiche sul telefono
- Nella Home, il riquadro **«Notifiche su questo telefono»**: «Attiva le notifiche», poi «Manda una notifica di prova»
  e «Disattiva». Il permesso si chiede **solo al tocco** del pulsante.
- **iPhone**: le notifiche arrivano solo se l'app è aggiunta alla schermata Home da Safari (Condividi → «Aggiungi alla
  schermata Home») e aperta da lì; serve iOS 16.4 o più recente. Il riquadro lo spiega da solo.
- **Cosa arriva e a chi** lo decide il database (migrazione 23 e funzione `notifiche`): allarme, attenzione (al massimo
  una ogni 12 ore per albero), deriva gialla o rossa, sensore muto da 24 ore, stazione meteo muta da 3 ore; mai quando
  l'albero torna verde. Le ricevono tecnici e amministratori **con quel parco nel profilo**.
- Toccando una notifica si apre la pagina dell'albero (`#/albero/CODICE`).
- **L'app ora scrive una sola cosa**: l'iscrizione di questo telefono, con le funzioni `push_iscrivi`, `push_disiscrivi`
  e `push_prova` (nient'altro: `Accesso.rpc` rifiuta ogni funzione che non cominci con `push_`).
- «Esci» non spegne le notifiche del telefono: per smettere di riceverle si usa «Disattiva».
- File nuovi: `notifiche-app.js` (il riquadro), `sw.js` (riceve le notifiche anche ad app chiusa; **non** salva copie
  dell'app), `manifest.webmanifest` (rende l'app installabile), cartella `icone/`.
- In `config.js` la riga `VAPID_PUBBLICA`: la chiave **pubblica** delle notifiche, uguale al segreto `VAPID_PUBBLICA`
  della funzione `notifiche`. La chiave **privata** sta solo nei segreti di Supabase.

## Novità del 28/11/2026
- **Grafica rinnovata**: barra con il marchio, riquadri dei conteggi per stato (toccandoli si va all'elenco),
  schede e testata dell'albero colorate secondo lo stato, icone, fasce di lettura nei grafici
  (verde sotto 0,7, gialla fino a 1,0, rossa oltre la soglia). I colori degli stati non cambiano significato.
- **Alberi nascosti**: «Nascondi dalla Home» nella pagina dell'albero; nella Home l'elenco «Alberi nascosti»
  con «Mostra» e «Mostra tutti». La scelta vale **solo per quel browser** (telefono e computer si decidono a
  parte) e non scrive nulla sul database. **Un albero nascosto che pende resta visibile** con la scritta
  «nascosto»: nascondere non fa mai perdere un allarme. I nascosti non entrano nei conteggi né sulla mappa.
- **Vista 3D**: riquadro nella Home e pulsante «Vedi in 3D» nella pagina dell'albero. Gli indirizzi si
  scrivono in `config.js`:
  - `LINK_3D` — la vista 3D del parco (deve cominciare con `https://`);
  - `LINK_3D_ALBERO` — facoltativo, la vista di un albero: `{albero}` diventa il codice (es. `P1-12`),
    `{parco}` la sigla. Se è vuoto, il pulsante dell'albero apre la vista del parco.
  Finché `LINK_3D` è vuoto i pulsanti restano spenti con la scritta «collegamento non ancora configurato».
  Si aprono in una scheda nuova, senza passare alla piattaforma nessun dato dell'app.

## I grafici della pagina dell'albero (27/11/2026)
- **Andamento**: per ogni ora il movimento delle due direzioni combinate rispetto alla soglia
  (`rapporto_combinato`), riga tratteggiata a 1,0 «soglia»; scala 0–1,2 che si allarga se un valore la supera.
  Sotto, alla stessa scala del tempo, il vento medio; fasce grigie dove manca il dato meteo.
  Dove mancano ore la linea si interrompe. Calcolato con riferimento e soglia di oggi.
  ⚠️ La combinata può superare 1,0 anche quando nessuna delle due direzioni è oltre soglia (scelta del 27/11).
- **Risposta al vento** (nuvola): un punto per ora con dati del sensore e del vento; vento medio in orizzontale,
  spostamento in gradi in verticale, colore = direzione da cui arriva il vento (8 settori). Legenda con le sole
  direzioni presenti e il numero di punti; toccandone una restano accesi solo i suoi punti.
- Periodi: 48 ore, 7 giorni, 30 giorni (all'apertura), 90 giorni. Toccando un grafico si leggono i valori dell'ora.
- I grafici si chiedono all'apertura e al cambio di periodo, non a ogni aggiornamento dei dati.
- Colori delle direzioni verificati: le direzioni vicine si distinguono anche con difficoltà sui colori;
  quelle lontane possono confondersi per chi non distingue rosso e verde (per questo si può isolare una direzione).
- Richiedono le migrazioni 21 e 22 sul database (movimento sempre visibile; sensore spostato senza passato).

## La pagina dell'albero
- Si apre toccando una scheda, una riga dell'elenco o «Apri scheda» su un pin. Indirizzo: `index.html#/albero/CODICE`
  (si può salvare o mandare: chi non è entrato passa prima dal login).
- **Posizione**: coordinate, collegamento alla mappa del telefono, «Copia coordinate», mini-mappa con il pin dello stato.
- **Fotografie**: caricate all'apertura dalla funzione `archivio` (`action=foto`); «Ultimo rilievo» in alto, poi i rilievi
  precedenti per data. I collegamenti delle foto **scadono dopo 5 minuti**: se non si caricano, compare «Ricarica le foto».
- Le foto si chiedono una volta sola per apertura (l'aggiornamento dei dati ogni 5 minuti non le ricarica).
- Se la funzione risponde con un errore, la pagina lo scrive e restano comunque stato e posizione.
- Da fare più avanti: controllo del parco di appartenenza dentro la funzione `archivio`
  (oggi controlla il ruolo, non il parco: va aggiunto prima del secondo parco).

## Regole da non rompere
- Il **silenzio** si calcola dall'ora dell'ultimo segnale (`ultimo_ts`), non da `minuti_silenzio`:
  quel numero resta congelato per un sensore spento. Oltre `SILENZIO_MIN` minuti = «Muto».
- **Pende** e **muto** sono cose diverse. Il silenzio non è mai un allarme rosso.
- «Tutto regolare» compare solo se c'è almeno un albero regolare e nessun problema.
- Mai la chiave `service_role` in `config.js`: lì va solo la chiave `anon`.
- `SILENZIO_MIN` deve restare uguale a `config.silenzio_minuti` nel database (oggi 1440).

## Per aggiornare
Si sostituiscono i file nel deposito GitHub (Add file → Upload files) e si fa «Commit».
Dopo un minuto o due la pagina è aggiornata. Per vedere subito la versione nuova sul telefono,
chiudere e riaprire la pagina.

## Mappa
I disegni della cartina arrivano da OpenStreetMap (tile.openstreetmap.org), pensato per un uso leggero.
Se un giorno gli accessi crescono, va scelto un fornitore di mappe dedicato.
