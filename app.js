// app.js — la Home (fascia dei problemi, elenchi per gravità, mappa, vento) e la
// pagina di ogni albero (stato, grafici, posizione, fotografie).
// SOLA LETTURA: legge v_albero_completo, le serie dei grafici dalle funzioni
// serie_rapporto_oraria e risposta_direzione_oraria (GET, solo lettura) e le
// fotografie dalla funzione `archivio` (azione `foto`). Nessuna scrittura,
// nessuna chiamata ai dati grezzi.
(function () {
  'use strict';

  var L_ = window.ParcoLogica;
  var G_ = window.ParcoGrafici;
  var X_ = window.ParcoExtra;
  // Alberi nascosti: memoria del browser (se non disponibile, vale fino alla chiusura).
  function memoriaSicura() { try { var m = window.localStorage; m.getItem('x'); return m; } catch (e) { return null; } }
  var NASC = X_.crea(memoriaSicura());
  var CFG = window.PARCO_CONFIG || {};
  var SILENZIO = Number(CFG.SILENZIO_MIN) > 0 ? Number(CFG.SILENZIO_MIN) : 1440;
  var AGGIORNA_MS = (Number(CFG.AGGIORNA_MIN) > 0 ? Number(CFG.AGGIORNA_MIN) : 5) * 60000;
  var LIMITE_RIGHE = 1000;   // tetto delle risposte di Supabase: se lo si tocca, lo si dice

  // Solo le colonne che servono. Se una non esiste nella vista, Supabase risponde
  // con errore e l'app lo mostra: non si va avanti con dati monchi.
  var COLONNE = ['tree_id', 'nome_comune', 'specie', 'zona', 'lat', 'lng', 'device_eui', 'ultimo_ts',
    'stato_acuto', 'stato_deriva', 'flag_silenzio',
    'scostamento_x_gradi', 'scostamento_y_gradi', 'soglia_x_gradi', 'soglia_y_gradi',
    'deriva_rate_x', 'deriva_rate_y', 'vento_kmh', 'vento_direzione_sigla'].join(',');

  var COLORI = {
    pende:        { fill: '#dc2626', stroke: '#7f1d1d', r: 10, dash: null },
    attenzione:   { fill: '#f59e0b', stroke: '#92400e', r: 9,  dash: null },
    muto:         { fill: '#d1d5db', stroke: '#374151', r: 9,  dash: '3 3' },
    sconosciuto:  { fill: '#a78bfa', stroke: '#5b21b6', r: 9,  dash: null },
    regolare:     { fill: '#22c55e', stroke: '#166534', r: 7,  dash: null },
    non_valutato: { fill: '#f3f4f6', stroke: '#9ca3af', r: 6,  dash: null }
  };

  var S = {
    righe: null,          // ultimo elenco letto bene (null = mai letto)
    alberi: [],           // lo stesso elenco, già classificato
    divisi: { visibili: [], nascosti: [], allarmiNascosti: 0 },   // la Home mostra solo i visibili
    ultimoOk: null,       // quando
    errore: null,         // testo dell'ultimo errore di aggiornamento, o null
    caricando: false,
    generazione: 0,       // cambia a ogni cambio di parco: le risposte vecchie si scartano
    parco: null,
    admin: false,
    pronto: false,        // dopo il login e la scelta del parco
    mappa: null, strato: null, marcatori: {}, adattata: false,
    dettaglio: null,      // la pagina dell'albero aperta, o null
    navigato: false,      // si è arrivati alla pagina toccando qualcosa (e non da un indirizzo)
    scrollHome: 0,
    timers: false
  };

  function el(tag, classe, testo) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (testo !== undefined && testo !== null) e.textContent = testo;
    return e;
  }
  // Titolo di sezione con icona (l'icona è solo decorazione: il testo resta quello).
  function titoloSez(tag, icona, testo, classe) {
    var h = el(tag, classe || null);
    h.appendChild(X_.icona(icona));
    h.appendChild(document.createTextNode(testo));
    return h;
  }
  function $(id) { return document.getElementById(id); }
  function svuota(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  // ── Lettura ────────────────────────────────────────────────────────────
  function indirizzo() {
    var q = '/rest/v1/v_albero_completo?select=' + COLONNE + '&order=tree_id.asc&limit=' + LIMITE_RIGHE;
    // L'amministratore vede tutti i parchi: si restringe a quello scelto dal
    // prefisso dei codici (P1-…). Il tecnico è già ristretto dal database (RLS).
    if (S.admin) {
      var sigla = S.parco && S.parco.sigla;
      if (!sigla || !/^[A-Za-z0-9]+$/.test(sigla)) return null;
      q += '&tree_id=like.' + encodeURIComponent(sigla + '-*');
    }
    return q;
  }

  async function carica() {
    if (S.caricando) return;
    var gen = S.generazione;
    var q = indirizzo();
    if (!q) {
      S.errore = 'Il parco scelto non ha una sigla valida: i suoi alberi non si possono selezionare.';
      disegna();
      return;
    }
    S.caricando = true;
    try {
      var righe = await window.Accesso.leggi(q);
      if (gen !== S.generazione) return;           // nel frattempo si è cambiato parco
      if (!Array.isArray(righe)) throw Object.assign(new Error('Risposta del server inattesa.'), { codice: -1 });
      S.righe = righe;
      S.ultimoOk = Date.now();
      S.errore = null;
    } catch (e) {
      if (gen !== S.generazione) return;
      if (e && e.codice === 401) {
        S.righe = null; S.alberi = []; S.ultimoOk = null; S.errore = null; S.pronto = false;
        chiudiDettaglio();
        $('app').hidden = true; $('barra').hidden = true;
        window.Accesso.tornaAlLogin('Sessione scaduta: accedi di nuovo.');
        return;
      }
      S.errore = (e && e.codice === 0) ? 'Non riesco a raggiungere il server.' : ((e && e.message) || 'Errore sconosciuto.');
    } finally {
      S.caricando = false;
    }
    disegna();
  }

  // ── Disegno ────────────────────────────────────────────────────────────
  function disegna() {
    var ora = Date.now();
    S.alberi = S.righe ? L_.elabora(S.righe, ora, SILENZIO) : [];
    S.divisi = X_.dividi(S.alberi, NASC);
    var ris = L_.riassunto(S.divisi.visibili);
    disegnaBarra();
    disegnaAvviso(ora);
    if (S.dettaglio) {
      // Con la pagina di un albero aperta la Home è nascosta: ridisegnarla (e la
      // sua mappa) in un contenitore invisibile la romperebbe. Si rifà all'uscita.
      disegnaDettaglio();
      return;
    }
    disegnaFascia(ris, ora);
    disegnaContatori(ris);
    disegnaVista3D();
    disegnaListe(S.divisi.visibili);
    disegnaNascosti();
    disegnaMappa(S.divisi.visibili, ris);
    disegnaVento(ora);
    disegnaPiede();
  }

  function disegnaBarra() {
    var b = $('barra'); svuota(b); b.hidden = false;
    var u = window.Accesso.utente || {};
    var marchio = el('span', 'marchio');
    marchio.appendChild(X_.icona('albero', 'ico-marchio'));
    marchio.appendChild(el('span', 'marchio-testo', 'Parco IoT'));
    b.appendChild(marchio);
    b.appendChild(el('span', 'utente', (u.email || '—') + (u.ruolo ? ' · ' + u.ruolo : '')));
    var p = S.parco;
    if (p) {
      var chip = el('button', 'parco' + (S.admin ? '' : ' fisso'), p.nome + ' · ' + p.sigla);
      chip.type = 'button'; chip.id = 'chip-parco';
      if (S.admin) { chip.title = 'Cambia parco'; chip.addEventListener('click', function () { window.Accesso.cambiaParco(); }); }
      else { chip.disabled = true; }
      b.appendChild(chip);
    }
    b.appendChild(el('span', 'sp'));
    var esci = el('button', 'esci', 'Esci'); esci.type = 'button'; esci.id = 'btn-esci';
    esci.addEventListener('click', function () { window.Accesso.esci(); });
    b.appendChild(esci);
  }

  function disegnaAvviso(ora) {
    var a = $('avviso');
    if (!S.errore) { a.textContent = ''; return; }
    if (S.righe) {
      a.textContent = 'Aggiornamento non riuscito (' + S.errore + ') I dati qui sotto sono di ' +
        L_.oraLocale(S.ultimoOk) + ' e potrebbero non essere attuali.';
    } else {
      a.textContent = 'Aggiornamento non riuscito: ' + S.errore;
    }
  }

  function pluralePende(n) { return n === 1 ? '1 albero pende' : n + ' alberi pendono'; }
  function pluraleMuto(n) { return n === 1 ? '1 sensore muto' : n + ' sensori muti'; }

  function disegnaFascia(ris, ora) {
    var f = $('fascia'); svuota(f); f.className = '';
    if (!S.righe) {
      f.appendChild(el('p', 'titolo', S.errore ? 'Dati non disponibili' : 'Caricamento…'));
      if (S.errore) {
        var r = el('button', 'riprova', 'Riprova'); r.type = 'button'; r.id = 'btn-riprova';
        r.addEventListener('click', carica);
        f.appendChild(r);
      }
      return;
    }
    var c = ris.conteggi, parti = [];
    if (c.pende) parti.push(pluralePende(c.pende));
    if (c.muto) parti.push(pluraleMuto(c.muto));
    if (c.attenzione) parti.push(c.attenzione + ' in attenzione');
    if (c.sconosciuto) parti.push(c.sconosciuto + ' da controllare');

    var titolo, classe;
    if (parti.length) {
      titolo = parti.join(' · ');
      classe = c.pende ? 'rosso' : (c.muto || c.sconosciuto ? 'grigio' : 'giallo');
    } else if (ris.tuttoRegolare) {
      titolo = 'Tutto regolare'; classe = 'verde';
    } else if (ris.totale === 0) {
      titolo = 'Nessun albero visibile per questo parco'; classe = '';
    } else {
      titolo = 'Nessun albero valutabile'; classe = '';
    }
    f.className = classe;
    var icoF = c.pende ? 'pende' : (c.muto ? 'muto' : (c.sconosciuto ? 'sconosciuto' : (c.attenzione ? 'attenzione' : (ris.tuttoRegolare ? 'regolare' : 'non_valutato'))));
    var testa = el('div', 'fascia-testa');
    testa.appendChild(X_.icona(icoF, 'ico-fascia'));
    testa.appendChild(el('p', 'titolo', titolo));
    f.appendChild(testa);

    var sotto = 'Aggiornato alle ' + L_.oraLocale(S.ultimoOk) + ' · ' + ris.totale + (ris.totale === 1 ? ' albero' : ' alberi');
    if (c.non_valutato) sotto += ' · ' + c.non_valutato + ' non valutati (senza sensore o dati mancanti)';
    var nn = S.divisi.nascosti.length;
    if (nn) sotto += ' · ' + nn + (nn === 1 ? ' nascosto' : ' nascosti');
    f.appendChild(el('p', 'sotto', sotto));
    var vecchio = Math.round((ora - S.ultimoOk) / 60000);
    if (vecchio * 60000 > 2 * AGGIORNA_MS) {
      f.appendChild(el('p', 'sotto', 'Attenzione: questi dati sono di ' + L_.durata(vecchio) + ' fa.'));
    }
  }

  function ultimoSegnaleTesto(r) {
    var t = L_.leggiData(r.ultimo_ts);
    return t === null ? 'ultimo segnale non noto' : 'ultimo segnale ' + L_.oraLocale(t);
  }

  function righeDirezioni(contenitore, r) {
    var nomi = [['Direzione A', r.scostamento_x_gradi, r.soglia_x_gradi], ['Direzione B', r.scostamento_y_gradi, r.soglia_y_gradi]];
    nomi.forEach(function (n) {
      var sc = L_.num(n[1]), so = L_.num(n[2]);
      var t = (sc === null || so === null || so <= 0)
        ? n[0] + ': soglia non ancora disponibile'
        : n[0] + ': ' + L_.gradi(sc) + ' su soglia ' + L_.gradi(so);
      contenitore.appendChild(el('p', 'dato', t));
    });
  }

  // La scheda di un albero. Nella Home si può toccare (apre la pagina dell'albero);
  // dentro la pagina (completa = true) non si tocca e mostra i dati anche dei regolari.
  function costruisciScheda(a, completa) {
    var r = a.riga;
    var s = el('article', 'scheda ' + a.classe + (completa ? ' fissa' : ''));
    s.dataset.albero = r.tree_id;

    var riga1 = el('div', 'riga1');
    var pil = el('span', 'pillola ' + a.classe);
    pil.appendChild(X_.icona(a.classe));
    pil.appendChild(document.createTextNode(L_.ETICHETTA[a.classe]));
    var pills = el('span', 'pillole');
    pills.appendChild(pil);
    if (a.nascosto || (completa && NASC.nascosto(r.tree_id))) {
      var pn = el('span', 'pillola nascosto-segno');
      pn.appendChild(X_.icona('occhio_no'));
      pn.appendChild(document.createTextNode('nascosto'));
      pills.appendChild(pn);
    }
    riga1.appendChild(pills);
    var quando = a.classe === 'muto'
      ? (a.minutiSilenzio === null ? 'senza segnale da data non nota' : 'senza segnale da ' + L_.durata(a.minutiSilenzio))
      : ultimoSegnaleTesto(r);
    riga1.appendChild(el('span', 'quando', quando));
    s.appendChild(riga1);

    s.appendChild(el('p', 'nome', r.tree_id + (r.zona ? ' · ' + r.zona : '')));
    var nome = r.nome_comune || r.specie || '';
    if (nome) s.appendChild(el('p', 'specie', nome));
    s.appendChild(el('p', 'motivo', a.motivo));

    var conDati = a.classe === 'pende' || a.classe === 'attenzione' || (completa && a.classe === 'regolare');
    if (conDati) {
      if (a.rapporto !== null) {
        var barra = el('div', 'barra-sc');
        var riemp = el('div', 'riemp');
        riemp.style.width = Math.min(a.rapporto / 1.5, 1) * 100 + '%';
        barra.appendChild(riemp); barra.appendChild(el('div', 'soglia'));
        s.appendChild(barra);
      }
      righeDirezioni(s, r);
      var dr = L_.derivaRate(r);
      s.appendChild(el('p', 'dato', 'Deriva: ' + L_.parolaDeriva(r.stato_deriva) + (dr === null ? '' : ' · ' + L_.gradi(dr) + ' a settimana')));
      var kmh = L_.num(r.vento_kmh);
      s.appendChild(el('p', 'dato', kmh === null ? 'Vento non disponibile'
        : 'Vento: ' + Math.round(kmh) + ' km/h' + (r.vento_direzione_sigla ? ' da ' + r.vento_direzione_sigla : '')));
    }
    if (a.classe === 'muto') {
      s.appendChild(el('p', 'dato', 'Ultimo segnale: ' + L_.oraLocale(L_.leggiData(r.ultimo_ts))));
      if (a.ultimoNoto) s.appendChild(el('p', 'dato', 'Ultimo stato noto: ' + (a.ultimoNoto === 'pende' ? 'pende' : 'in attenzione')));
    }
    if (a.anomalia) s.appendChild(el('p', 'anomalia', a.anomalia));
    if (a.nascosto) s.appendChild(el('p', 'nota-nascosto', 'Questo albero è nascosto, ma resta qui perché è in allarme.'));

    if (!completa) {
      s.tabIndex = 0;
      s.setAttribute('role', 'button');
      var vai = function () { apriDettaglio(r.tree_id); };
      s.addEventListener('click', vai);
      s.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); vai(); } });
    }
    return s;
  }

  var TITOLI = { pende: 'Alberi che pendono', muto: 'Sensori muti', attenzione: 'In attenzione', sconosciuto: 'Da controllare' };

  function disegnaListe(alberi) {
    var box = $('liste'); svuota(box);
    ['pende', 'muto', 'attenzione', 'sconosciuto'].forEach(function (cl) {
      var gruppo = alberi.filter(function (a) { return a.classe === cl; });
      if (!gruppo.length) return;
      var sez = el('div', 'gruppo'); sez.dataset.gruppo = cl;
      var h = titoloSez('h2', cl, TITOLI[cl] + ' ');
      h.appendChild(el('span', 'n', '(' + gruppo.length + ')'));
      sez.appendChild(h);
      gruppo.forEach(function (a) { sez.appendChild(costruisciScheda(a, false)); });
      box.appendChild(sez);
    });
    [['regolare', 'Alberi regolari'], ['non_valutato', 'Alberi non valutati']].forEach(function (x) {
      var gruppo = alberi.filter(function (a) { return a.classe === x[0]; });
      if (!gruppo.length) return;
      var d = el('details', 'compatti ' + x[0]); d.dataset.gruppo = x[0];
      var sm = el('summary'); sm.appendChild(X_.icona(x[0])); sm.appendChild(document.createTextNode(x[1] + ' (' + gruppo.length + ')'));
      d.appendChild(sm);
      var ul = el('ul');
      gruppo.forEach(function (a) {
        var li = el('li');
        li.dataset.albero = a.riga.tree_id;
        li.appendChild(el('span', null, a.riga.tree_id + (a.riga.zona ? ' · ' + a.riga.zona : '')));
        li.appendChild(el('span', null, x[0] === 'regolare' ? ultimoSegnaleTesto(a.riga) : a.motivo));
        li.addEventListener('click', function () { apriDettaglio(a.riga.tree_id); });
        ul.appendChild(li);
      });
      d.appendChild(ul);
      box.appendChild(d);
    });
  }

  // ── Riquadri dei conteggi ──────────────────────────────────────────────
  // Uno per stato, nell'ordine di gravità; toccandolo si va al suo elenco.
  var NOMI_CONTATORE = { pende: ['Pende', 'Pendono'], muto: ['Muto', 'Muti'], attenzione: ['In attenzione', 'In attenzione'],
                         sconosciuto: ['Da controllare', 'Da controllare'], regolare: ['Regolare', 'Regolari'], non_valutato: ['Non valutato', 'Non valutati'] };
  function disegnaContatori(ris) {
    var box = $('contatori'); svuota(box);
    if (!S.righe || !ris.totale) return;
    var griglia = el('div', 'contatori');
    ['pende', 'muto', 'attenzione', 'sconosciuto', 'regolare', 'non_valutato'].forEach(function (cl) {
      var n = ris.conteggi[cl];
      if (!n && (cl === 'sconosciuto')) return;           // «da controllare» solo se ce n'è
      var b = el('button', 'contatore ' + cl + (n ? '' : ' zero'));
      b.type = 'button'; b.dataset.contatore = cl;
      b.appendChild(X_.icona(cl, 'ico-contatore'));
      b.appendChild(el('span', 'cifra', String(n)));
      b.appendChild(el('span', 'nome-cont', NOMI_CONTATORE[cl][n === 1 ? 0 : 1]));
      b.disabled = !n;
      b.addEventListener('click', function () {
        var dest = document.querySelector('[data-gruppo="' + cl + '"]');
        if (!dest) return;
        if (dest.tagName === 'DETAILS') dest.open = true;
        dest.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      griglia.appendChild(b);
    });
    box.appendChild(griglia);
  }

  // ── Vista 3D (piattaforma esterna) ─────────────────────────────────────
  function pulsante3D(albero, testo, id) {
    var l = X_.link3D(CFG, albero, S.parco && S.parco.sigla);
    if (l.stato === 'ok') {
      var a = el('a', 'bott bott-3d'); a.id = id;
      a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.appendChild(X_.icona('cubo')); a.appendChild(document.createTextNode(testo));
      a.appendChild(X_.icona('esterno', 'ico-piccola'));
      return a;
    }
    var b = el('button', 'bott bott-3d spento'); b.type = 'button'; b.id = id; b.disabled = true;
    b.appendChild(X_.icona('cubo'));
    b.appendChild(document.createTextNode(testo + (l.stato === 'vuoto' ? ' · collegamento non ancora configurato' : ' · indirizzo non valido nelle impostazioni')));
    return b;
  }
  function disegnaVista3D() {
    var box = $('vista3d'); svuota(box);
    if (!S.righe) return;
    var c = el('div', 'carta-3d');
    var testo = el('div', 'testo-3d');
    testo.appendChild(el('p', 'titolo-3d', 'Vista 3D del parco'));
    testo.appendChild(el('p', 'sotto-3d', 'Il parco in tre dimensioni, su una piattaforma esterna.'));
    var ic = el('div', 'icona-3d'); ic.appendChild(X_.icona('cubo'));
    c.appendChild(ic); c.appendChild(testo);
    box.appendChild(c);
    box.appendChild(pulsante3D(null, 'Apri la vista 3D', 'btn-3d-parco'));
  }

  // ── Alberi nascosti ────────────────────────────────────────────────────
  function disegnaNascosti() {
    var box = $('nascosti'); svuota(box);
    var lista = S.divisi.nascosti;
    if (!lista.length) return;
    var d = el('details', 'compatti nascosti'); d.dataset.gruppo = 'nascosti'; d.id = 'elenco-nascosti';
    var sm = el('summary'); sm.appendChild(X_.icona('occhio_no'));
    sm.appendChild(document.createTextNode('Alberi nascosti (' + lista.length + ')'));
    d.appendChild(sm);
    d.appendChild(el('p', 'nota', NASC.ricordato()
      ? 'Nascosti solo su questo dispositivo. Un albero nascosto che pende ricompare comunque in alto.'
      : 'Questo browser non può ricordare la scelta: gli alberi torneranno visibili alla prossima apertura.'));
    if (S.divisi.allarmiNascosti) {
      d.appendChild(el('p', 'nota-nascosto', S.divisi.allarmiNascosti === 1
        ? '1 albero nascosto è in allarme e resta visibile negli elenchi qui sopra.'
        : S.divisi.allarmiNascosti + ' alberi nascosti sono in allarme e restano visibili negli elenchi qui sopra.'));
    }
    var ul = el('ul');
    lista.forEach(function (a) {
      var li = el('li', 'riga-nascosto'); li.dataset.albero = a.riga.tree_id;
      var nome = el('span', 'nome-nascosto');
      var pt = el('span', 'puntino ' + a.classe); nome.appendChild(pt);
      nome.appendChild(document.createTextNode(a.riga.tree_id + ' · ' + L_.ETICHETTA[a.classe]));
      li.appendChild(nome);
      var b = el('button', 'bott bott-piccolo'); b.type = 'button'; b.dataset.mostra = a.riga.tree_id;
      b.appendChild(X_.icona('occhio')); b.appendChild(document.createTextNode('Mostra'));
      b.addEventListener('click', function (ev) { ev.stopPropagation(); NASC.mostra(a.riga.tree_id); disegna(); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    d.appendChild(ul);
    var tutti = el('button', 'bott'); tutti.type = 'button'; tutti.id = 'btn-mostra-tutti';
    tutti.appendChild(X_.icona('occhio')); tutti.appendChild(document.createTextNode('Mostra tutti'));
    tutti.addEventListener('click', function () { NASC.mostraTutti(lista.map(function (a) { return a.riga.tree_id; })); disegna(); });
    d.appendChild(tutti);
    if (S.nascostiAperto) d.open = true;
    d.addEventListener('toggle', function () { S.nascostiAperto = d.open; });
    box.appendChild(d);
  }

  // ── Mappa della Home ───────────────────────────────────────────────────
  function coordinate(r) {
    var lat = L_.num(r.lat), lng = L_.num(r.lng);
    if (lat === null || lng === null) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    if (lat === 0 && lng === 0) return null;
    return [lat, lng];
  }

  function popup(a) {
    var r = a.riga, d = el('div', 'popup');
    d.appendChild(el('h3', null, r.tree_id));
    d.appendChild(el('p', null, (r.zona ? r.zona + ' · ' : '') + (r.nome_comune || r.specie || '')));
    d.appendChild(el('p', null, L_.ETICHETTA[a.classe] + ': ' + a.motivo));
    if (a.classe === 'muto') d.appendChild(el('p', null, 'Senza segnale da ' + L_.durata(a.minutiSilenzio)));
    else d.appendChild(el('p', null, ultimoSegnaleTesto(r)));
    var bt = el('button', 'bott', 'Apri scheda'); bt.type = 'button';
    bt.addEventListener('click', function () { apriDettaglio(r.tree_id); });
    d.appendChild(bt);
    return d;
  }

  function disegnaLegenda(ris) {
    var lg = $('legenda'); svuota(lg);
    ['pende', 'muto', 'attenzione', 'sconosciuto', 'regolare', 'non_valutato'].forEach(function (cl) {
      if (!ris.conteggi[cl]) return;
      var v = el('span', 'voce');
      var p = el('span', 'punto');
      p.style.background = COLORI[cl].fill; p.style.borderColor = COLORI[cl].stroke;
      if (cl === 'muto') p.style.borderStyle = 'dashed';
      v.appendChild(p);
      v.appendChild(el('span', null, L_.ETICHETTA[cl] + ' ' + ris.conteggi[cl]));
      lg.appendChild(v);
    });
  }

  function disegnaMappa(alberi, ris) {
    var msg = $('mappa-msg');
    disegnaLegenda(ris);
    if (typeof window.L === 'undefined') {
      msg.textContent = 'La mappa non si è caricata (libreria non disponibile). Gli elenchi qui sopra funzionano lo stesso.';
      return;
    }
    $('app').hidden = false;
    if (!S.mappa) {
      S.mappa = window.L.map('mappa', { zoomControl: true });
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '© OpenStreetMap contributors'
      }).addTo(S.mappa);
      S.strato = window.L.layerGroup().addTo(S.mappa);
      S.mappa.setView([42.5, 12.5], 6);
    }
    S.strato.clearLayers();
    S.marcatori = {};
    var punti = [], senza = [];
    // I pin gravi si disegnano per ultimi, così non finiscono sotto quelli regolari.
    alberi.slice().reverse().forEach(function (a) {
      var c = coordinate(a.riga);
      if (!c) { senza.push(a.riga.tree_id); return; }
      var col = COLORI[a.classe] || COLORI.sconosciuto;
      var m = window.L.circleMarker(c, {
        radius: col.r, color: col.stroke, weight: 2, fillColor: col.fill, fillOpacity: 0.95, dashArray: col.dash
      });
      m.bindPopup(popup(a));
      m.addTo(S.strato);
      S.marcatori[a.riga.tree_id] = m;
      punti.push(c);
    });
    if (punti.length && !S.adattata) {
      S.mappa.fitBounds(punti, { padding: [30, 30], maxZoom: 18 });
      S.adattata = true;
    }
    S.mappa.invalidateSize();
    msg.textContent = senza.length
      ? senza.length + (senza.length === 1 ? ' albero senza coordinate non compare' : ' alberi senza coordinate non compaiono') + ' sulla mappa: ' + senza.join(', ') + '.'
      : '';
  }

  // ── Vento ──────────────────────────────────────────────────────────────
  function disegnaVento(ora) {
    var box = $('vento'); svuota(box);
    box.appendChild(titoloSez('h2', 'vento', 'Vento nel parco'));
    if (!S.righe) { return; }
    var v = L_.ventoPerZona(S.righe, ora, SILENZIO);
    if (!v.length) {
      box.appendChild(el('p', null, 'Vento non disponibile: nessun sensore ha trasmesso nelle ultime 24 ore.'));
      return;
    }
    var ul = el('ul');
    v.forEach(function (z) {
      var li = el('li');
      var sx = el('span', 'vento-zona');
      var rot = X_.rotazioneVento(z.dir);
      var fr = el('span', 'freccia-vento' + (rot === null ? ' senza-dir' : ''));
      fr.appendChild(X_.icona(rot === null ? 'vento' : 'freccia'));
      if (rot !== null) { fr.style.transform = 'rotate(' + rot + 'deg)'; fr.title = 'Vento da ' + z.dir; }
      sx.appendChild(fr);
      sx.appendChild(document.createTextNode(z.zona + ': ' + Math.round(z.kmh) + ' km/h' + (z.dir ? ' da ' + z.dir : '')));
      li.appendChild(sx);
      li.appendChild(el('span', null, 'ore ' + L_.oraLocale(z.t)));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  function disegnaPiede() {
    var p = $('piede'); svuota(p);
    p.appendChild(el('span', null, 'Sola lettura'));
    var b = el('button', null, S.caricando ? 'Aggiorno…' : 'Aggiorna'); b.type = 'button'; b.id = 'btn-aggiorna';
    b.insertBefore(X_.icona('aggiorna'), b.firstChild);
    b.addEventListener('click', carica);
    p.appendChild(b);
  }

  // ══ PAGINA DELL'ALBERO ══════════════════════════════════════════════════
  // Indirizzo:  index.html#/albero/CODICE   (il codice è codificato: spazi → %20).
  // Si apre toccando una scheda, una riga dell'elenco o «Apri scheda» su un pin.

  function idDaHash() {
    var m = /^#\/albero\/(.+)$/.exec(location.hash);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return null; }
  }

  function apriDettaglio(id) {
    S.scrollHome = window.pageYOffset || 0;
    S.navigato = true;
    location.hash = '#/albero/' + encodeURIComponent(id);   // → hashchange → instrada()
  }

  function tornaIndietro() {
    if (S.navigato) { history.back(); return; }
    // Arrivati da un indirizzo diretto: non c'è una pagina precedente dell'app.
    history.replaceState(null, '', location.pathname + location.search);
    instrada();
  }

  function instrada() {
    if (!S.pronto) return;
    var id = idDaHash();
    if (id === null) { esciDalDettaglio(); return; }
    if (S.dettaglio && S.dettaglio.id === id) { disegnaDettaglio(); return; }
    entraNelDettaglio(id);
  }

  function entraNelDettaglio(id) {
    chiudiDettaglio();
    S.dettaglio = { id: id, posDisegnata: false, mini: null, marcatore: null,
                    fotoAvviate: false, fotoGen: 0, foto: null, fotoStato: null, fotoErrore: null,
                    scartate: 0, piatto: [], lb: -1,
                    graficiAvviati: false,
                    graf: { finestra: G_.FINESTRA_INIZIALE, gen: 0, da: null, a: null, ore: null,
                            serieStato: null, serie: null, serieErrore: null,
                            nuvStato: null, nuvola: null, nuvErrore: null, isolato: undefined } };
    $('home').hidden = true;
    $('dettaglio').hidden = false;
    window.scrollTo(0, 0);
    disegnaDettaglio();
  }

  // Chiude la pagina senza toccare l'indirizzo (serve anche al cambio parco e all'uscita forzata).
  function chiudiDettaglio() {
    chiudiLightbox();
    var d = S.dettaglio;
    if (d && d.mini) { try { d.mini.remove(); } catch (e) {} }
    S.dettaglio = null;
    // Si svuota anche il contenuto: niente avanzi (né foto in memoria) di un albero chiuso o di un altro parco.
    ['det-titolo', 'det-stato', 'det-grafici', 'det-posizione', 'det-foto'].forEach(function (i) { if ($(i)) svuota($(i)); });
    if ($('det-titolo')) $('det-titolo').className = '';
    var det = $('dettaglio'), home = $('home');
    if (det) det.hidden = true;
    if (home) home.hidden = false;
  }

  function esciDalDettaglio() {
    if (!S.dettaglio) { $('home').hidden = false; $('dettaglio').hidden = true; return; }
    chiudiDettaglio();
    disegna();
    window.scrollTo(0, S.scrollHome || 0);
  }

  function disegnaDettaglio() {
    var d = S.dettaglio; if (!d) return;
    var t = $('det-titolo'), st = $('det-stato');
    var a = S.alberi.filter(function (x) { return x.riga.tree_id === d.id; })[0];

    svuota(t); svuota(st);
    if (!a) {
      t.className = 'testata';
      t.appendChild(el('h1', null, d.id));
      if (!S.righe) {
        st.appendChild(el('p', 'nota', S.errore ? 'Dati non disponibili: ' + S.errore : 'Caricamento…'));
      } else {
        st.appendChild(el('p', 'ko-testo', 'Albero non trovato in questo parco.'));
      }
      return;
    }
    var r = a.riga;
    t.className = 'testata ' + a.classe;
    var tt = el('div', 'testata-riga');
    tt.appendChild(X_.icona(a.classe, 'ico-testata'));
    var tx = el('div');
    tx.appendChild(el('h1', null, r.tree_id));
    var sott = [r.zona, r.nome_comune || r.specie].filter(Boolean).join(' · ');
    if (sott) tx.appendChild(el('p', null, sott));
    tt.appendChild(tx);
    t.appendChild(tt);
    var az = el('div', 'azioni azioni-albero');
    var nascosto = NASC.nascosto(r.tree_id);
    var bn = el('button', 'bott' + (nascosto ? ' bott-pieno' : '')); bn.type = 'button'; bn.id = 'det-nascondi';
    bn.setAttribute('aria-pressed', nascosto ? 'true' : 'false');
    bn.appendChild(X_.icona(nascosto ? 'occhio' : 'occhio_no'));
    bn.appendChild(document.createTextNode(nascosto ? 'Mostra di nuovo nella Home' : 'Nascondi dalla Home'));
    bn.addEventListener('click', function () {
      if (NASC.nascosto(r.tree_id)) NASC.mostra(r.tree_id); else NASC.nascondi(r.tree_id);
      disegnaDettaglio();
    });
    az.appendChild(bn);
    az.appendChild(pulsante3D(r.tree_id, 'Vedi in 3D', 'det-3d'));
    t.appendChild(az);
    if (nascosto) {
      t.appendChild(el('p', 'nota-nascosto', a.classe === 'pende'
        ? 'Nascosto nella Home di questo dispositivo, ma in allarme: nella Home resta visibile.'
        : 'Nascosto nella Home di questo dispositivo.'));
    }
    st.appendChild(costruisciScheda(a, true));

    if (!d.posDisegnata) { d.posDisegnata = true; disegnaPosizione(a); }
    else if (d.marcatore) {
      var col = COLORI[a.classe] || COLORI.sconosciuto;
      d.marcatore.setStyle({ color: col.stroke, fillColor: col.fill, dashArray: col.dash });
    }
    // Le foto si chiedono UNA volta, quando l'albero esiste davvero: i dati si
    // aggiornano ogni 5 minuti e non devono rifare la richiesta (né far scadere i collegamenti).
    if (!d.fotoAvviate) { d.fotoAvviate = true; caricaFoto(); }
    // Anche i grafici si chiedono una volta (e a ogni cambio di periodo), non a ogni aggiornamento.
    if (!d.graficiAvviati) { d.graficiAvviati = true; caricaGrafici(); }
  }

  // ── Grafici ────────────────────────────────────────────────────────────
  function testoErroreGrafico(e, cosa) {
    var dett = e && e.dettaglio ? ' ' + e.dettaglio : '';
    if (!e || e.codice === 0) return 'Non riesco a raggiungere il server: ' + cosa + ' non disponibile.';
    if (e.codice === 404) return cosa.charAt(0).toUpperCase() + cosa.slice(1) + ' non disponibile (errore 404): la funzione del database non risponde.' + dett;
    if (e.codice === 401 || e.codice === 403) return 'Il server non ha autorizzato la lettura (errore ' + e.codice + ').' + dett;
    if (e.codice === -1) return cosa.charAt(0).toUpperCase() + cosa.slice(1) + ' non disponibile: risposta del server non leggibile.';
    return cosa.charAt(0).toUpperCase() + cosa.slice(1) + ' non disponibile (errore ' + e.codice + ').' + dett;
  }

  async function caricaGrafici() {
    var d = S.dettaglio; if (!d) return;
    var g = d.graf;
    var mio = ++g.gen;
    var f = G_.finestra(g.finestra) || G_.finestra(G_.FINESTRA_INIZIALE);
    g.a = Date.now(); g.da = g.a - f.ore * G_.ORA; g.ore = f.ore;
    g.serieStato = 'carico'; g.serie = null; g.serieErrore = null;
    g.nuvStato = 'carico'; g.nuvola = null; g.nuvErrore = null; g.isolato = undefined;
    disegnaGrafici();
    var par = '?p_tree_id=' + encodeURIComponent(d.id) +
              '&p_da=' + encodeURIComponent(new Date(g.da).toISOString()) +
              '&p_a=' + encodeURIComponent(new Date(g.a).toISOString());
    var esiti = await Promise.allSettled([
      window.Accesso.leggi('/rest/v1/rpc/serie_rapporto_oraria' + par, { nonEsce: true }),
      window.Accesso.leggi('/rest/v1/rpc/risposta_direzione_oraria' + par, { nonEsce: true })
    ]);
    // Risposta di una richiesta vecchia (altro albero, altro periodo): si butta.
    if (S.dettaglio !== d || mio !== g.gen) return;
    var e1 = esiti[0], e2 = esiti[1];
    if (e1.status === 'fulfilled' && Array.isArray(e1.value)) { g.serie = G_.preparaSerie(e1.value); g.serieStato = 'ok'; }
    else { g.serieStato = 'errore'; g.serieErrore = testoErroreGrafico(e1.status === 'rejected' ? e1.reason : { codice: -1 }, 'l\'andamento'); }
    if (e2.status === 'fulfilled' && Array.isArray(e2.value)) { g.nuvola = G_.preparaNuvola(e2.value); g.nuvStato = 'ok'; }
    else { g.nuvStato = 'errore'; g.nuvErrore = testoErroreGrafico(e2.status === 'rejected' ? e2.reason : { codice: -1 }, 'la risposta al vento'); }
    disegnaGrafici();
  }

  function disegnaGrafici() {
    var d = S.dettaglio; if (!d) return;
    var g = d.graf;
    var box = $('det-grafici'); if (!box) return;
    svuota(box);
    box.appendChild(titoloSez('h2', 'grafico', 'Andamento'));
    var fin = el('div', 'finestre'); fin.setAttribute('role', 'group'); fin.setAttribute('aria-label', 'Periodo');
    G_.FINESTRE.forEach(function (f) {
      var b = el('button', 'bott finestra' + (f.id === g.finestra ? ' attiva' : ''), f.testo);
      b.type = 'button'; b.dataset.finestra = f.id;
      b.setAttribute('aria-pressed', f.id === g.finestra ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (!S.dettaglio || S.dettaglio !== d) return;
        g.finestra = f.id; caricaGrafici();
      });
      fin.appendChild(b);
    });
    box.appendChild(fin);
    var pa = el('div', 'parte-andamento'); pa.id = 'graf-andamento'; box.appendChild(pa);
    box.appendChild(titoloSez('h2', 'vento', 'Risposta al vento', 'h2-nuvola'));
    var pn = el('div', 'parte-nuvola'); pn.id = 'graf-nuvola'; box.appendChild(pn);
    disegnaParteAndamento();
    disegnaParteNuvola();
  }

  function riprovaGrafici(id) {
    var b = el('button', 'bott', 'Riprova'); b.type = 'button'; b.id = id;
    b.addEventListener('click', caricaGrafici);
    return b;
  }

  function disegnaParteAndamento() {
    var d = S.dettaglio; if (!d) return;
    var g = d.graf, pa = $('graf-andamento'); if (!pa) return;
    svuota(pa);
    if (g.serieStato === 'carico') { pa.appendChild(el('p', 'nota', 'Carico i dati…')); return; }
    if (g.serieStato === 'errore') { pa.appendChild(el('p', 'ko-testo', g.serieErrore)); pa.appendChild(riprovaGrafici('det-riprova-andamento')); return; }
    var punti = g.serie.punti;
    if (!punti.length) { pa.appendChild(el('p', 'nota', 'Nessun dato del sensore in questo periodo.')); return; }
    var info = el('p', 'graf-info'); info.id = 'graf-info';
    info.textContent = 'Tocca il grafico per leggere i valori di un\'ora.';
    G_.disegnaAndamento(pa, {
      punti: punti, da: g.da, a: g.a, ore: g.ore, larghezza: pa.clientWidth, L: L_,
      onPunto: function (p) {
        var v = p.v === null ? 'vento: dato mancante' : 'vento ' + G_.numIt(p.v, 0) + ' km/h' + (p.raff === null ? '' : ', raffica ' + G_.numIt(p.raff, 0));
        info.textContent = L_.oraLocale(p.t) + ' · movimento ' + G_.numIt(p.c, 2) +
          ' (A ' + G_.numIt(p.a, 2) + ' · B ' + G_.numIt(p.b, 2) + ') · ' + v;
      }
    });
    pa.appendChild(info);
    pa.appendChild(el('p', 'graf-nota', 'Calcolato con il riferimento e la soglia di oggi.'));
  }

  function disegnaParteNuvola() {
    var d = S.dettaglio; if (!d) return;
    var g = d.graf, pn = $('graf-nuvola'); if (!pn) return;
    svuota(pn);
    if (g.nuvStato === 'carico') { pn.appendChild(el('p', 'nota', 'Carico i dati…')); return; }
    if (g.nuvStato === 'errore') { pn.appendChild(el('p', 'ko-testo', g.nuvErrore)); pn.appendChild(riprovaGrafici('det-riprova-nuvola')); return; }
    var punti = g.nuvola.punti;
    if (!punti.length) { pn.appendChild(el('p', 'nota', 'Nessuna ora con dati del sensore e del vento in questo periodo.')); return; }
    var info = el('p', 'graf-info'); info.id = 'nuv-info';
    info.textContent = 'Tocca un punto per leggerne i valori; tocca una direzione per vedere solo quella.';
    G_.disegnaNuvola(pn, {
      punti: punti, larghezza: pn.clientWidth, isolato: g.isolato,
      onPunto: function (p) {
        var dir = p.s ? 'da ' + G_.NOMI_SETTORE[p.s] + ' (' + p.s + ')' : 'direzione non disponibile';
        info.textContent = L_.oraLocale(p.t) + ' · spostamento ' + G_.numIt(p.y, 3) + '° · vento ' + G_.numIt(p.x, 1) + ' km/h ' + dir +
          (p.raff === null ? '' : ', raffica ' + G_.numIt(p.raff, 0));
      },
      onIsola: function (settore) {
        if (!S.dettaglio || S.dettaglio !== d) return;
        g.isolato = settore; disegnaParteNuvola();
      }
    });
    pn.appendChild(info);
  }

  // ── Posizione ──────────────────────────────────────────────────────────
  function disegnaPosizione(a) {
    var d = S.dettaglio;
    var box = $('det-posizione'); svuota(box);
    box.appendChild(titoloSez('h2', 'mappa', 'Posizione'));
    var c = coordinate(a.riga);
    if (!c) { box.appendChild(el('p', 'nota', 'Questo albero non ha coordinate registrate.')); return; }

    box.appendChild(el('p', 'coord', L_.coordinateTesto(c[0], c[1])));
    var az = el('div', 'azioni');
    var link = el('a', 'bott', 'Apri nella mappa del telefono');
    link.id = 'det-apri-mappa';
    link.href = L_.linkMappa(c[0], c[1]); link.target = '_blank'; link.rel = 'noopener noreferrer';
    az.appendChild(link);
    var cop = el('button', 'bott', 'Copia coordinate'); cop.type = 'button'; cop.id = 'det-copia';
    cop.addEventListener('click', function () {
      var testo = L_.coordinateDecimali(c[0], c[1]);
      var fatto = function () { cop.textContent = 'Copiate'; };
      var no = function () { cop.textContent = 'Non riesco a copiare'; };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(testo).then(fatto, no);
        else no();
      } catch (e) { no(); }
    });
    az.appendChild(cop);
    box.appendChild(az);

    if (typeof window.L === 'undefined') {
      box.appendChild(el('p', 'nota', 'La mappa non si è caricata.'));
      return;
    }
    var m = el('div'); m.id = 'mini-mappa'; box.appendChild(m);
    var mappa = window.L.map('mini-mappa', { zoomControl: true });
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap contributors'
    }).addTo(mappa);
    var col = COLORI[a.classe] || COLORI.sconosciuto;
    d.marcatore = window.L.circleMarker(c, {
      radius: Math.max(col.r, 9), color: col.stroke, weight: 2, fillColor: col.fill, fillOpacity: 0.95, dashArray: col.dash
    }).addTo(mappa);
    mappa.setView(c, 18);
    d.mini = mappa;
  }

  // ── Fotografie ─────────────────────────────────────────────────────────
  function testoErroreFoto(e) {
    var dett = e && e.dettaglio ? ' ' + e.dettaglio : '';
    if (!e || e.codice === 0) return 'Non riesco a raggiungere il server: le fotografie non sono disponibili.';
    if (e.codice === 404) return 'Le fotografie non sono disponibili (errore 404): la funzione dell\'archivio non risponde.';
    if (e.codice === 401 || e.codice === 403) return 'Il server non ha autorizzato la lettura delle fotografie (errore ' + e.codice + ').' + dett;
    if (e.codice === -1) return 'Le fotografie non sono disponibili: risposta del server non leggibile.';
    return 'Le fotografie non sono disponibili (errore ' + e.codice + ').' + dett;
  }

  async function caricaFoto() {
    var d = S.dettaglio; if (!d) return;
    var mio = ++d.fotoGen;
    d.fotoStato = 'carico'; d.fotoErrore = null;
    disegnaFoto();
    try {
      var r = await window.Accesso.leggi('/functions/v1/archivio?action=foto&tree_id=' + encodeURIComponent(d.id), { nonEsce: true });
      // Risposta di una richiesta vecchia (si è cambiato albero o si è richiesto di nuovo): si butta.
      if (S.dettaglio !== d || mio !== d.fotoGen) return;
      if (!r || typeof r !== 'object' || !Array.isArray(r.foto)) {
        throw Object.assign(new Error('Risposta inattesa.'), { codice: -1 });
      }
      var base = String(CFG.SUPA_URL || '');
      var buone = [];
      d.scartate = 0;
      r.foto.forEach(function (f) {
        if (f && typeof f === 'object' && L_.urlFotoValido(f.url, base)) buone.push(f);
        else d.scartate += 1;
      });
      d.foto = buone; d.fotoStato = 'ok';
    } catch (e) {
      if (S.dettaglio !== d || mio !== d.fotoGen) return;
      d.foto = null; d.fotoStato = 'errore'; d.fotoErrore = testoErroreFoto(e);
    }
    disegnaFoto();
  }

  function segnalaScadute() {
    var box = $('foto-avvisi');
    if (!box || box.childNodes.length) return;
    box.appendChild(el('p', 'nota', 'Alcune fotografie non si caricano: il collegamento scade dopo 5 minuti.'));
    var b = el('button', 'bott', 'Ricarica le foto'); b.type = 'button'; b.id = 'det-ricarica-foto';
    b.addEventListener('click', caricaFoto);
    box.appendChild(b);
  }

  function miniatura(f, indice) {
    var b = el('button', 'foto'); b.type = 'button';
    b.dataset.nome = f.nome || '';
    var img = el('img');
    img.loading = 'lazy';
    img.alt = L_.etichettaFoto(f.etichetta);
    img.addEventListener('error', segnalaScadute);
    img.src = f.url;                       // già controllato: punta al nostro magazzino
    b.appendChild(img);
    b.appendChild(el('span', 'dida', L_.etichettaFoto(f.etichetta)));
    b.addEventListener('click', function () { apriLightbox(indice); });
    return b;
  }

  function disegnaFoto() {
    var d = S.dettaglio; if (!d) return;
    var box = $('det-foto'); svuota(box);
    var n = d.foto ? d.foto.length : null;
    box.appendChild(titoloSez('h2', 'foto', 'Fotografie' + (n === null ? '' : ' (' + n + ')')));
    d.piatto = [];
    if (d.fotoStato === 'carico') { box.appendChild(el('p', 'nota', 'Cerco le fotografie…')); return; }
    if (d.fotoStato === 'errore') {
      box.appendChild(el('p', 'ko-testo', d.fotoErrore));
      var rip = el('button', 'bott', 'Riprova'); rip.type = 'button'; rip.id = 'det-riprova-foto';
      rip.addEventListener('click', caricaFoto);
      box.appendChild(rip);
      return;
    }
    var avvisi = el('div'); avvisi.id = 'foto-avvisi'; box.appendChild(avvisi);
    if (d.scartate) {
      box.appendChild(el('p', 'nota', d.scartate + (d.scartate === 1 ? ' fotografia non si può mostrare' : ' fotografie non si possono mostrare') + ' (collegamento non valido).'));
    }
    if (!d.foto.length) {
      if (!d.scartate) box.appendChild(el('p', 'nota', 'Nessuna fotografia archiviata per questo albero.'));
      return;
    }
    var g = L_.gruppiFoto(d.foto);
    function gruppo(titolo, lista) {
      box.appendChild(el('h3', null, titolo));
      var gr = el('div', 'griglia-foto');
      lista.forEach(function (f) { gr.appendChild(miniatura(f, d.piatto.length)); d.piatto.push(f); });
      box.appendChild(gr);
    }
    if (g.ultimo.length) gruppo('Ultimo rilievo' + (g.ultimoGiorno ? ' · ' + g.ultimoGiorno : ''), g.ultimo);
    g.precedenti.forEach(function (x) { gruppo(x.giorno === 'Data non nota' ? 'Data non nota' : 'Rilievo del ' + x.giorno, x.foto); });
  }

  // ── Ingrandimento ──────────────────────────────────────────────────────
  function apriLightbox(i) {
    var d = S.dettaglio;
    if (!d || !d.piatto[i]) return;
    d.lb = i;
    var f = d.piatto[i];
    var lb = $('lightbox'); lb.hidden = false;
    var img = $('lb-img');
    img.alt = L_.etichettaFoto(f.etichetta);
    img.src = f.url;
    var t = L_.leggiData(f.scattata);
    $('lb-dida').textContent = L_.etichettaFoto(f.etichetta) + (t === null ? '' : ' · ' + L_.dataOraCompleta(t)) +
      ' · ' + (i + 1) + ' di ' + d.piatto.length;
    $('lb-prec').hidden = i <= 0;
    $('lb-succ').hidden = i >= d.piatto.length - 1;
  }

  function chiudiLightbox() {
    var lb = $('lightbox'); if (!lb) return;
    lb.hidden = true;
    var img = $('lb-img'); if (img) img.removeAttribute('src');
    if (S.dettaglio) S.dettaglio.lb = -1;
  }

  function collegaComandi() {
    $('det-indietro').addEventListener('click', tornaIndietro);
    $('lb-chiudi').addEventListener('click', chiudiLightbox);
    $('lb-prec').addEventListener('click', function () { if (S.dettaglio) apriLightbox(S.dettaglio.lb - 1); });
    $('lb-succ').addEventListener('click', function () { if (S.dettaglio) apriLightbox(S.dettaglio.lb + 1); });
    $('lightbox').addEventListener('click', function (ev) { if (ev.target === $('lightbox')) chiudiLightbox(); });
    $('lb-img').addEventListener('error', function () {
      if (!$('lightbox').hidden) {
        $('lb-dida').textContent = 'Questa fotografia non si carica: il collegamento scade dopo 5 minuti. Chiudi e premi «Ricarica le foto».';
        segnalaScadute();
      }
    });
    document.addEventListener('keydown', function (ev) {
      if ($('lightbox').hidden) return;
      if (ev.key === 'Escape') chiudiLightbox();
      else if (ev.key === 'ArrowLeft' && S.dettaglio) apriLightbox(S.dettaglio.lb - 1);
      else if (ev.key === 'ArrowRight' && S.dettaglio) apriLightbox(S.dettaglio.lb + 1);
    });
    window.addEventListener('hashchange', instrada);
    // Ruotando il telefono cambia la larghezza: i grafici si ridisegnano (senza richiedere i dati).
    var attesaResize = null;
    window.addEventListener('resize', function () {
      clearTimeout(attesaResize);
      attesaResize = setTimeout(function () {
        if (S.dettaglio && $('graf-andamento')) { disegnaParteAndamento(); disegnaParteNuvola(); }
      }, 200);
    });
  }

  // ── Avvio ──────────────────────────────────────────────────────────────
  function iniziaParco(ctx) {
    var cambio = !!(S.parco && ctx.parco && S.parco.parco_id !== ctx.parco.parco_id);
    S.generazione += 1;
    S.parco = ctx.parco;
    S.admin = !!(ctx.profilo && ctx.profilo.ruolo === 'admin');
    S.righe = null; S.alberi = []; S.ultimoOk = null; S.errore = null; S.caricando = false; S.adattata = false;
    if (S.strato) S.strato.clearLayers();
    S.marcatori = {};
    if (cambio) {
      // Un albero del parco di prima non esiste in questo: si torna alla Home.
      chiudiDettaglio();
      history.replaceState(null, '', location.pathname + location.search);
    }
    S.pronto = true;
    $('app').hidden = false;
    disegna();
    carica();
    instrada();      // se l'indirizzo punta a un albero (collegamento diretto), si apre
    if (!S.timers && window.ParcoNotifiche) window.ParcoNotifiche.avvia($('notifiche'));   // 30/11: notifiche
    if (!S.timers) {
      S.timers = true;
      // Il silenzio si ricalcola ogni minuto anche senza nuovi dati: un sensore
      // che tace deve diventare «muto» da solo, mentre la pagina è aperta.
      setInterval(function () { if (S.righe) disegna(); }, 60000);
      setInterval(function () { carica(); }, AGGIORNA_MS);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && S.ultimoOk && Date.now() - S.ultimoOk > AGGIORNA_MS) carica();
      });
    }
  }

  collegaComandi();
  window.__ParcoApp = { stato: S, carica: carica, disegna: disegna };
  window.Accesso.avvia({ onPronto: iniziaParco });
})();
