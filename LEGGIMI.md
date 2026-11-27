# Parco IoT — app di consultazione (sola lettura)

Pagina web statica per GitHub Pages. Mostra, parco per parco, lo stato di ogni albero
(pende, muto, attenzione, regolare, non valutato), la mappa con i pin colorati e il vento.
Toccando un albero si apre la sua pagina: stato, posizione sulla mappa e fotografie.
Legge la vista `v_albero_completo` di Supabase e le fotografie dalla funzione `archivio`. Non scrive nulla.

## I file
| File | A cosa serve |
|---|---|
| `index.html` | la pagina |
| `stile.css` | l'aspetto |
| `config.js` | indirizzo di Supabase, chiave **pubblica**, soglia del silenzio (24 h), ogni quanto si aggiorna |
| `logica.js` | le regole (come si decide lo stato di un albero) |
| `accesso-app.js` | il login (ruoli ammessi: `tecnico`, `admin`) |
| `app.js` | Home (fascia dei problemi, elenchi, mappa, vento) e pagina dell'albero (posizione, foto) |
| `vendor/` | la libreria della mappa (Leaflet, licenza BSD-2) |

## La pagina dell'albero
- Si apre toccando una scheda, una riga dell'elenco o «Apri scheda» su un pin. Indirizzo: `index.html#/albero/CODICE`
  (si può salvare o mandare: chi non è entrato passa prima dal login).
- **Posizione**: coordinate, collegamento alla mappa del telefono, «Copia coordinate», mini-mappa con il pin dello stato.
- **Fotografie**: caricate all'apertura dalla funzione `archivio` (`action=foto`); «Ultimo rilievo» in alto, poi i rilievi
  precedenti per data. I collegamenti delle foto **scadono dopo 5 minuti**: se non si caricano, compare «Ricarica le foto».
- Le foto si chiedono una volta sola per apertura (l'aggiornamento dei dati ogni 5 minuti non le ricarica).
- Se la funzione risponde con un errore, la pagina lo scrive e restano comunque stato e posizione.
- Da fare più avanti: grafici dell'albero; controllo del parco di appartenenza dentro la funzione `archivio`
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
