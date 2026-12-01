// extra.js — tre aggiunte del 28/11/2026, separate da app.js:
//
//  1. ALBERI NASCOSTI. Chi usa l'app può togliere dalla Home gli alberi che non
//     vuole vedere (per esempio quelli di prova o senza sensore) e rimetterli
//     quando vuole. La scelta vale SOLO per questo browser (la ricorda il
//     dispositivo, non il database): sul telefono e sul computer si decide a parte.
//     REGOLA DI SICUREZZA: un albero nascosto che PENDE (allarme) ricompare
//     comunque nella Home, con la scritta «nascosto». Nascondere non deve mai
//     far perdere un allarme.
//  2. VISTA 3D. Collegamento a una pagina esterna (altra piattaforma) con la
//     vista in 3D del parco. Indirizzi in config.js: LINK_3D (il parco) e,
//     facoltativo, LINK_3D_ALBERO (un albero; {albero} e {parco} nell'indirizzo
//     vengono sostituiti dal codice dell'albero e dalla sigla del parco).
//     Solo indirizzi https://; vuoto = pulsante spento «non ancora configurato».
//  3. ICONE disegnate in SVG (nessun file esterno, nessun testo come HTML).
(function (radice, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else radice.ParcoExtra = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CHIAVE = 'parcoAppNascosti';

  // ── 1. Alberi nascosti ──────────────────────────────────────────────────
  // La memoria del browser può mancare o rifiutare (navigazione privata, spazio
  // pieno): in quel caso si lavora in memoria e lo si dice, senza fermare l'app.
  function crea(memoria) {
    var insieme = {}, funziona = !!memoria;
    try {
      var grezzo = memoria ? memoria.getItem(CHIAVE) : null;
      var lista = grezzo ? JSON.parse(grezzo) : [];
      if (Array.isArray(lista)) lista.forEach(function (id) { if (typeof id === 'string' && id) insieme[id] = true; });
    } catch (e) { insieme = {}; }        // memoria rovinata o non leggibile: si riparte da nessun nascosto
    function salva() {
      if (!memoria) { funziona = false; return; }
      try { memoria.setItem(CHIAVE, JSON.stringify(Object.keys(insieme).sort())); funziona = true; }
      catch (e) { funziona = false; }
    }
    return {
      nascosto: function (id) { return insieme[id] === true; },
      nascondi: function (id) { if (typeof id === 'string' && id) { insieme[id] = true; salva(); } },
      mostra: function (id) { if (insieme[id]) { delete insieme[id]; salva(); } },
      mostraTutti: function (ids) { (ids || Object.keys(insieme)).forEach(function (id) { delete insieme[id]; }); salva(); },
      elenco: function () { return Object.keys(insieme).sort(); },
      ricordato: function () { return funziona; }
    };
  }

  // Divide gli alberi (già classificati da ParcoLogica.elabora) in visibili e nascosti.
  // Un nascosto che pende resta visibile e porta il segno `nascosto`.
  function dividi(alberi, mem) {
    var visibili = [], nascosti = [], allarmiNascosti = 0;
    (alberi || []).forEach(function (a) {
      var id = a && a.riga ? a.riga.tree_id : null;
      if (!id || !mem.nascosto(id)) { visibili.push(a); return; }
      if (a.classe === 'pende') {
        allarmiNascosti += 1;
        visibili.push(Object.assign({}, a, { nascosto: true }));
      }
      nascosti.push(a);
    });
    return { visibili: visibili, nascosti: nascosti, allarmiNascosti: allarmiNascosti };
  }

  // ── 2. Vista 3D ─────────────────────────────────────────────────────────
  function indirizzoValido(u) {
    if (typeof u !== 'string') return false;
    u = u.trim();
    if (!/^https:\/\/[^\s<>"']+$/i.test(u)) return false;
    try { var x = new URL(u.replace(/\{albero\}|\{parco\}/g, 'x')); return x.protocol === 'https:' && !!x.hostname; }
    catch (e) { return false; }
  }

  // Restituisce { stato: 'ok', url } | { stato: 'vuoto' } | { stato: 'non_valido' }.
  function link3D(cfg, albero, sigla) {
    cfg = cfg || {};
    var modello = albero && cfg.LINK_3D_ALBERO ? cfg.LINK_3D_ALBERO : cfg.LINK_3D;
    if (modello === undefined || modello === null || String(modello).trim() === '') return { stato: 'vuoto' };
    modello = String(modello).trim();
    if (!indirizzoValido(modello)) return { stato: 'non_valido' };
    var url = modello
      .replace(/\{albero\}/g, encodeURIComponent(albero || ''))
      .replace(/\{parco\}/g, encodeURIComponent(sigla || ''));
    return { stato: 'ok', url: url };
  }

  // ── 3. Icone ────────────────────────────────────────────────────────────
  // Tratti semplici su una griglia 24×24 (linee, nessun riempimento).
  var ICONE = {
    albero: ['M12 21v-6.5', 'M12 14.5 9 12', 'M12 16.5l3-2.5', 'M12 3a6 6 0 0 1 5.6 8.2A4 4 0 0 1 15 18H9a4 4 0 0 1-2.6-6.8A6 6 0 0 1 12 3z'],
    pende: ['M12 3 2.5 20h19L12 3z', 'M12 9.5v4.5', 'M12 17h.01'],
    muto: ['M3 3l18 18', 'M8.5 16.5a5 5 0 0 1 7 0', 'M5 12.6a10 10 0 0 1 5.2-2.6', 'M14.5 10a10 10 0 0 1 4.5 2.6', 'M12 20h.01'],
    attenzione: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7.5v5', 'M12 16h.01'],
    regolare: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.7 2.7L16.5 9.5'],
    non_valutato: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12h8'],
    sconosciuto: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M9.5 9.5a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.8.7-.8 1.2v.4', 'M12 16.5h.01'],
    occhio: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
    occhio_no: ['M3 3l18 18', 'M10.6 5.1C11 5 11.5 5 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.8', 'M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.5-.6 4.9-1.4', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
    cubo: ['M12 2.5 3.5 7v10l8.5 4.5 8.5-4.5V7L12 2.5z', 'M3.5 7 12 11.5 20.5 7', 'M12 11.5v10'],
    vento: ['M3 8h10.5a2.5 2.5 0 1 0-2.5-2.5', 'M3 12h15.5a2.5 2.5 0 1 1-2.5 2.5', 'M3 16h7'],
    mappa: ['M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'],
    grafico: ['M3 3v18h18', 'M7 15l4-5 3 3 5-7'],
    foto: ['M4 7h3l2-2.5h6L17 7h3v12H4z', 'M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
    aggiorna: ['M20 11a8 8 0 0 0-14.3-4.9L4 8', 'M4 3.5V8h4.5', 'M4 13a8 8 0 0 0 14.3 4.9L20 16', 'M20 20.5V16h-4.5'],
    esterno: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
    freccia: ['M12 20V4', 'M6 10l6-6 6 6'],
    campana: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.9 1.9 0 0 0 3.4 0']
  };

  function icona(nome, classe) {
    var NS = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', '18'); s.setAttribute('height', '18');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    s.setAttribute('class', 'ico' + (classe ? ' ' + classe : ''));
    (ICONE[nome] || []).forEach(function (d) {
      var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p);
    });
    return s;
  }

  // Gradi della freccia del vento: la direzione è quella DA CUI soffia (convenzione
  // meteo), la freccia punta DOVE va (da N → verso sud = 180°).
  var GRADI_SIGLA = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SO: 225, O: 270, NO: 315 };
  function rotazioneVento(sigla) {
    var g = GRADI_SIGLA[sigla];
    return g === undefined ? null : (g + 180) % 360;
  }

  return { CHIAVE: CHIAVE, crea: crea, dividi: dividi, indirizzoValido: indirizzoValido, link3D: link3D,
           ICONE: ICONE, icona: icona, rotazioneVento: rotazioneVento };
});
