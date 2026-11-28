// grafici.js — i due grafici della pagina dell'albero, disegnati a mano in SVG
// (nessuna libreria esterna).
//
//  1. ANDAMENTO: per ogni ora il rapporto spostamento/soglia delle due direzioni
//     combinate (rapporto_combinato), con una riga a 1,0 («soglia»); sotto, sulla
//     stessa scala del tempo, il vento medio. Dati: RPC serie_rapporto_oraria
//     (migrazione 21: il movimento c'è sempre, il vento dove c'è).
//  2. NUVOLA: un punto per ora, vento medio in orizzontale, spostamento in gradi
//     in verticale, colore = direzione da cui arriva il vento (8 settori).
//     Dati: RPC risposta_direzione_oraria (migrazione 22).
//
// REGOLE
//  • Il grafico non inventa: dove mancano ore la linea si interrompe; dove manca
//    il vento compare una fascia grigia «dato meteo mancante».
//  • La scala del movimento parte da 0–1,2 e si allarga se un valore la supera:
//    la curva non si taglia mai.
//  • I numeri arrivano già calcolati dal database: qui si disegnano soltanto.
//  • I testi che arrivano dai dati entrano come testo, mai come HTML.
//  • Colori delle direzioni: 8 tinte in giro sulla ruota (N blu, poi in senso
//    orario), verificate con il controllo dei colori: le direzioni vicine si
//    distinguono anche per chi non vede bene rosso e verde. Le direzioni lontane
//    possono confondersi per chi non distingue i colori: per questo si può
//    isolare una direzione toccandola nella legenda, e toccando un punto la
//    direzione compare scritta.
(function (radice, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else radice.ParcoGrafici = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ORA = 3600000;
  var SETTORI = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  var NOMI_SETTORE = { N: 'nord', NE: 'nord-est', E: 'est', SE: 'sud-est', S: 'sud', SO: 'sud-ovest', O: 'ovest', NO: 'nord-ovest' };
  var COLORE_SETTORE = {
    N: '#075a97', NE: '#2eb3af', E: '#23691e', SE: '#b3a330',
    S: '#833f1a', SO: '#ea7c8c', O: '#792c83', NO: '#aa9bec'
  };
  var COLORE_ND = '#9ca3af';
  var COLORE_LINEA = '#1d4ed8';
  var COLORE_VENTO = '#0e7490';
  // Fasce di lettura del movimento (guida del 26/07): sotto 0,7 tranquillo,
  // fino a 1,0 attenzione, oltre la soglia. Solo sfondo: i dati restano la linea.
  var FASCE = [
    { da: 0, a: 0.7, colore: '#ecfdf3', classe: 'fascia-calma' },
    { da: 0.7, a: 1, colore: '#fff7e0', classe: 'fascia-attenzione' },
    { da: 1, a: Infinity, colore: '#fdecec', classe: 'fascia-oltre' }
  ];

  var FINESTRE = [
    { id: '48h', ore: 48, testo: '48 ore' },
    { id: '7g', ore: 24 * 7, testo: '7 giorni' },
    { id: '30g', ore: 24 * 30, testo: '30 giorni' },
    { id: '90g', ore: 24 * 90, testo: '90 giorni' }
  ];
  var FINESTRA_INIZIALE = '30g';

  // ── Regole pure (si provano da sole) ──────────────────────────────────
  function num(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function leggiOra(s) {
    if (typeof s !== 'string' || !s) return null;
    var t = Date.parse(s.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
    return isNaN(t) ? null : t;
  }

  function finestra(id) {
    for (var i = 0; i < FINESTRE.length; i++) if (FINESTRE[i].id === id) return FINESTRE[i];
    return null;
  }

  // Righe di serie_rapporto_oraria → punti ordinati per ora, senza doppioni.
  // Una riga senza ora leggibile o senza movimento non diventa un punto.
  function preparaSerie(righe) {
    var visti = {}, out = [], scartate = 0;
    (Array.isArray(righe) ? righe : []).forEach(function (r) {
      var t = r ? leggiOra(r.ora) : null;
      var c = r ? num(r.rapporto_combinato) : null;
      if (t === null || c === null || c < 0) { scartate += 1; return; }
      if (visti[t]) return;
      visti[t] = true;
      out.push({ t: t, c: c, a: num(r.rapporto_x), b: num(r.rapporto_y),
                 v: num(r.vento_medio_kmh), raff: num(r.raffica_max_kmh), n: num(r.n_campioni) });
    });
    out.sort(function (p, q) { return p.t - q.t; });
    return { punti: out, scartate: scartate };
  }

  // Pezzi di linea: si spezza dove manca un'ora (o più) o dove il valore manca.
  function segmenti(punti, chiave) {
    var out = [], cur = [];
    punti.forEach(function (p, i) {
      var v = p[chiave];
      var staccato = i > 0 && (p.t - punti[i - 1].t) > 1.5 * ORA;
      if (v === null || v === undefined || staccato) { if (cur.length) out.push(cur); cur = []; }
      if (v !== null && v !== undefined) cur.push(p);
    });
    if (cur.length) out.push(cur);
    return out;
  }

  // Ore con movimento ma senza vento, raggruppate in fasce consecutive.
  function fasceSenzaVento(punti) {
    var out = [], cur = null;
    punti.forEach(function (p, i) {
      var contiguo = i > 0 && (p.t - punti[i - 1].t) <= 1.5 * ORA;
      if (p.v === null) {
        if (cur && contiguo && punti[i - 1].v === null) cur.fine = p.t;
        else { cur = { inizio: p.t, fine: p.t }; out.push(cur); }
      } else cur = null;
    });
    return out;
  }

  // Cima della scala del movimento: almeno 1,2; se un valore la supera, si allarga.
  function cimaMovimento(punti) {
    var m = 0;
    punti.forEach(function (p) { if (p.c > m) m = p.c; });
    if (m <= 1.2) return 1.2;
    var passo = m <= 2 ? 0.2 : (m <= 5 ? 0.5 : 1);
    return Math.ceil((m * 1.05) / passo) * passo;
  }

  function passoMovimento(cima) { return cima <= 1.6 ? 0.2 : (cima <= 3 ? 0.5 : (cima <= 6 ? 1 : Math.ceil(cima / 6))); }

  function cimaVento(valori) {
    var m = 0;
    valori.forEach(function (v) { if (v !== null && v > m) m = v; });
    return Math.max(10, Math.ceil(m / 10) * 10);
  }

  // Cima «comoda» per lo spostamento in gradi (1, 2, 2,5, 5 × potenze di 10).
  function cimaGradi(valori) {
    var m = 0;
    valori.forEach(function (v) { if (v !== null && v > m) m = v; });
    if (m <= 0) return 0.2;
    var e = Math.pow(10, Math.floor(Math.log10(m)));
    var cand = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < cand.length; i++) if (cand[i] * e >= m * 1.05) return cand[i] * e;
    return 10 * e;
  }

  // Passo delle tacche dei gradi: valori tondi (cima 0,5 → 0,1; 2 → 0,5; 5 → 1).
  function passoGradi(cima) {
    var e = Math.pow(10, Math.floor(Math.log10(cima) + 1e-9));
    var m = Math.round(cima / e * 10) / 10;           // 1, 2, 2,5, 5
    var f = m === 1 ? 0.2 : (m === 2 ? 0.5 : (m === 2.5 ? 0.5 : 1));
    return f * e;
  }

  function tacche(cima, passo) {
    var out = [];
    for (var v = 0; v <= cima + passo / 1000; v += passo) out.push(Math.round(v * 1000) / 1000);
    return out;
  }

  function settoreValido(s) { return SETTORI.indexOf(s) >= 0 ? s : null; }

  // Righe di risposta_direzione_oraria → punti della nuvola.
  function preparaNuvola(righe) {
    var out = [], scartate = 0;
    (Array.isArray(righe) ? righe : []).forEach(function (r) {
      var t = r ? leggiOra(r.ora) : null;
      var x = r ? num(r.vento_medio_kmh) : null;
      var y = r ? num(r.movimento_gradi) : null;
      if (t === null || x === null || y === null || x < 0 || y < 0) { scartate += 1; return; }
      out.push({ t: t, x: x, y: y, s: settoreValido(r.settore_sigla), raff: num(r.raffica_max_kmh), dir: num(r.vento_dir_gradi) });
    });
    out.sort(function (p, q) { return p.t - q.t; });
    return { punti: out, scartate: scartate };
  }

  // Conteggi per la legenda: solo le direzioni presenti, nell'ordine della rosa.
  function contaSettori(punti) {
    var n = {}; punti.forEach(function (p) { var k = p.s || 'nd'; n[k] = (n[k] || 0) + 1; });
    var out = [];
    SETTORI.forEach(function (s) { if (n[s]) out.push({ s: s, n: n[s] }); });
    if (n.nd) out.push({ s: null, n: n.nd });
    return out;
  }

  function coloreSettore(s) { return COLORE_SETTORE[s] || COLORE_ND; }

  // Numeri all'italiana: «0,42».
  function numIt(v, dec) {
    var n = num(v);
    if (n === null) return '—';
    return n.toFixed(dec).replace('.', ',');
  }

  // Il punto più vicino (in pixel) a una x, o a una (x, y), entro un raggio.
  function piuVicino(punti, fx, fy, px, py, raggio) {
    var best = null, dbest = Infinity;
    punti.forEach(function (p, i) {
      var dx = fx(p) - px, dy = fy ? fy(p) - py : 0;
      var dd = dx * dx + dy * dy;
      if (dd < dbest) { dbest = dd; best = i; }
    });
    if (best === null || (raggio && dbest > raggio * raggio)) return -1;
    return best;
  }

  // Tacche del tempo: 5 posizioni equidistanti nella finestra.
  function taccheTempo(da, a) {
    var out = [];
    for (var i = 0; i <= 4; i++) out.push(da + (a - da) * i / 4);
    return out;
  }

  // ── Disegno ─────────────────────────────────────────────────────────────
  var NS = 'http://www.w3.org/2000/svg';
  function s(tag, attr, testo) {
    var e = document.createElementNS(NS, tag);
    if (attr) Object.keys(attr).forEach(function (k) { if (attr[k] !== null && attr[k] !== undefined) e.setAttribute(k, attr[k]); });
    if (testo !== undefined && testo !== null) e.textContent = testo;
    return e;
  }
  function h(tag, classe, testo) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (testo !== undefined && testo !== null) e.textContent = testo;
    return e;
  }
  function r1(v) { return Math.round(v * 10) / 10; }
  function etichettaTempo(ms, ore, L) {
    var t = L.oraLocale(ms);            // «26/11 09:15»
    return ore <= 48 ? t : t.slice(0, 5);
  }
  // Dal punto toccato (in pixel dello schermo) alle coordinate del disegno, tolto il bordo.
  function posizione(ev, el, w) {
    var rect = el.getBoundingClientRect();
    var bl = el.clientLeft || 0, bt = el.clientTop || 0;
    var interno = el.clientWidth || (rect.width - 2 * bl);
    var k = w / Math.max(1, interno);
    return { x: (ev.clientX - rect.left - bl) * k, y: (ev.clientY - rect.top - bt) * k };
  }
  function sfumatura(svg, id, colore, forza) {
    var defs = s('defs');
    var g = s('linearGradient', { id: id, x1: 0, y1: 0, x2: 0, y2: 1 });
    g.appendChild(s('stop', { offset: '0%', 'stop-color': colore, 'stop-opacity': forza }));
    g.appendChild(s('stop', { offset: '100%', 'stop-color': colore, 'stop-opacity': 0 }));
    defs.appendChild(g); svg.appendChild(defs);
  }
  // Area sotto un tratto di linea, chiusa sulla base del grafico.
  function area(seg, fx, fy, base) {
    var d = percorso(seg, fx, fy);
    return d + ' L' + r1(fx(seg[seg.length - 1])) + ' ' + r1(base) + ' L' + r1(fx(seg[0])) + ' ' + r1(base) + ' Z';
  }
  function percorso(punti, fx, fy) {
    return punti.map(function (p, i) { return (i ? 'L' : 'M') + r1(fx(p)) + ' ' + r1(fy(p)); }).join(' ');
  }

  // Asse del tempo e griglia orizzontale comuni ai due grafici dell'andamento.
  function telaio(svg, o) {
    var g = s('g', { 'class': 'asse' });
    o.tacche.forEach(function (v) {
      var y = o.fy(v);
      g.appendChild(s('line', { x1: o.ml, x2: o.w - o.mr, y1: r1(y), y2: r1(y), 'class': 'griglia' }));
      g.appendChild(s('text', { x: o.ml - 6, y: r1(y) + 4, 'text-anchor': 'end' }, o.testoTacca(v)));
    });
    taccheTempo(o.da, o.a).forEach(function (t, i) {
      var x = o.fx(t);
      g.appendChild(s('line', { x1: r1(x), x2: r1(x), y1: o.hh - o.mb, y2: o.hh - o.mb + 4, 'class': 'tacca' }));
      // Con data e ora (48 ore) le etichette sono lunghe: una sì e una no, per non sovrapporsi.
      if (o.ore <= 48 && i % 2 === 1) return;
      g.appendChild(s('text', { x: r1(x), y: o.hh - o.mb + 16, 'text-anchor': i === 0 ? 'start' : (i === 4 ? 'end' : 'middle') }, etichettaTempo(t, o.ore, o.L)));
    });
    g.appendChild(s('line', { x1: o.ml, x2: o.w - o.mr, y1: o.hh - o.mb, y2: o.hh - o.mb, 'class': 'base' }));
    svg.appendChild(g);
  }

  // Disegna il grafico dell'andamento (movimento + vento) dentro `box`.
  // o: { punti, da, a, ore, larghezza, L, onPunto(i) }
  function disegnaAndamento(box, o) {
    var w = Math.max(280, Math.round(o.larghezza || 340));
    var ml = 40, mr = 12, mt = 12, mb = 26;
    var fx = function (t) { return ml + (w - ml - mr) * (t - o.da) / Math.max(1, (o.a - o.da)); };
    var punti = o.punti;

    // 1. movimento
    var hh = 190;
    var cima = cimaMovimento(punti);
    var fy = function (v) { return mt + (hh - mt - mb) * (1 - v / cima); };
    var svg = s('svg', { 'class': 'graf graf-movimento', width: w, height: hh, viewBox: '0 0 ' + w + ' ' + hh, role: 'img',
                         'aria-label': 'Andamento del movimento combinato delle due direzioni, rapporto con la soglia, ' + punti.length + ' ore' });
    sfumatura(svg, 'sf-movimento', COLORE_LINEA, 0.28);
    var gfa = s('g', { 'class': 'fasce-lettura' });
    FASCE.forEach(function (f) {
      var y1 = fy(Math.min(f.a, cima)), y2 = fy(f.da);
      if (f.da >= cima) return;
      gfa.appendChild(s('rect', { x: ml, y: r1(y1), width: w - ml - mr, height: r1(Math.max(0, y2 - y1)), fill: f.colore, 'class': f.classe }));
    });
    svg.appendChild(gfa);
    telaio(svg, { w: w, hh: hh, ml: ml, mr: mr, mb: mb, fx: fx, fy: fy, da: o.da, a: o.a, ore: o.ore, L: o.L,
                  tacche: tacche(cima, passoMovimento(cima)), testoTacca: function (v) { return numIt(v, 1); } });
    var ys = fy(1);
    svg.appendChild(s('line', { x1: ml, x2: w - mr, y1: r1(ys), y2: r1(ys), 'class': 'soglia', 'data-valore': '1' }));
    svg.appendChild(s('text', { x: ml + 4, y: r1(ys) - 4, 'text-anchor': 'start', 'class': 'soglia-testo' }, 'soglia'));
    var ga = s('g', { 'class': 'aree-movimento' });
    var gl = s('g', { 'class': 'linee-movimento' });
    segmenti(punti, 'c').forEach(function (seg) {
      if (seg.length > 1) ga.appendChild(s('path', { d: area(seg, function (p) { return fx(p.t); }, function (p) { return fy(p.c); }, hh - mb), fill: 'url(#sf-movimento)', stroke: 'none' }));
      if (seg.length === 1) gl.appendChild(s('circle', { cx: r1(fx(seg[0].t)), cy: r1(fy(seg[0].c)), r: 3, fill: COLORE_LINEA, 'class': 'isolato' }));
      else gl.appendChild(s('path', { d: percorso(seg, function (p) { return fx(p.t); }, function (p) { return fy(p.c); }),
                                      fill: 'none', stroke: COLORE_LINEA, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    });
    svg.appendChild(ga);
    svg.appendChild(gl);
    var cur1 = s('line', { y1: mt, y2: hh - mb, 'class': 'cursore', visibility: 'hidden' });
    var pal = s('circle', { r: 5, 'class': 'cursore-punto', fill: COLORE_LINEA, visibility: 'hidden' });
    svg.appendChild(cur1); svg.appendChild(pal);

    // 2. vento, sotto, con la stessa scala del tempo
    var hv = 130;
    var valV = punti.map(function (p) { return p.v; });
    var cimaV = cimaVento(valV);
    var fyv = function (v) { return mt + (hv - mt - mb) * (1 - v / cimaV); };
    var sv = s('svg', { 'class': 'graf graf-vento', width: w, height: hv, viewBox: '0 0 ' + w + ' ' + hv, role: 'img',
                        'aria-label': 'Vento medio nelle stesse ore, in chilometri orari' });
    var fasce = fasceSenzaVento(punti);
    var gf = s('g', { 'class': 'fasce-meteo' });
    fasce.forEach(function (f) {
      var x1 = Math.max(ml, fx(f.inizio - ORA / 2)), x2 = Math.min(w - mr, fx(f.fine + ORA / 2));
      gf.appendChild(s('rect', { x: r1(x1), y: mt, width: r1(Math.max(1.5, x2 - x1)), height: hv - mt - mb, 'class': 'senza-meteo' }));
    });
    sv.appendChild(gf);
    telaio(sv, { w: w, hh: hv, ml: ml, mr: mr, mb: mb, fx: fx, fy: fyv, da: o.da, a: o.a, ore: o.ore, L: o.L,
                 tacche: tacche(cimaV, cimaV <= 40 ? 10 : (cimaV <= 100 ? 20 : 50)), testoTacca: function (v) { return String(v); } });
    sfumatura(sv, 'sf-vento', COLORE_VENTO, 0.3);
    var gva = s('g', { 'class': 'aree-vento' });
    var gv = s('g', { 'class': 'linee-vento' });
    segmenti(punti, 'v').forEach(function (seg) {
      if (seg.length > 1) gva.appendChild(s('path', { d: area(seg, function (p) { return fx(p.t); }, function (p) { return fyv(p.v); }, hv - mb), fill: 'url(#sf-vento)', stroke: 'none' }));
      if (seg.length === 1) gv.appendChild(s('circle', { cx: r1(fx(seg[0].t)), cy: r1(fyv(seg[0].v)), r: 2.5, fill: COLORE_VENTO, 'class': 'isolato' }));
      else gv.appendChild(s('path', { d: percorso(seg, function (p) { return fx(p.t); }, function (p) { return fyv(p.v); }),
                                      fill: 'none', stroke: COLORE_VENTO, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    });
    sv.appendChild(gva);
    sv.appendChild(gv);
    var cur2 = s('line', { y1: mt, y2: hv - mb, 'class': 'cursore', visibility: 'hidden' });
    sv.appendChild(cur2);
    var nessunVento = valV.every(function (v) { return v === null; });
    if (nessunVento) sv.appendChild(s('text', { x: r1((ml + w - mr) / 2), y: r1(mt + (hv - mt - mb) / 2), 'text-anchor': 'middle', 'class': 'vuoto' }, 'Nessun dato meteo in questo periodo'));

    // Tocco: si cerca l'ora più vicina in orizzontale, su tutti e due i grafici.
    function tocca(ev, quale) {
      var px = posizione(ev, quale, w).x;
      var i = piuVicino(punti, function (p) { return fx(p.t); }, null, px, 0, 0);
      if (i < 0) return;
      mostra(i);
    }
    function mostra(i) {
      var p = punti[i];
      var x = r1(fx(p.t));
      [cur1, cur2].forEach(function (c) { c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('visibility', 'visible'); });
      pal.setAttribute('cx', x); pal.setAttribute('cy', r1(fy(p.c))); pal.setAttribute('visibility', 'visible');
      if (o.onPunto) o.onPunto(p);
    }
    [svg, sv].forEach(function (q) {
      q.addEventListener('click', function (ev) { tocca(ev, q); });
      q.addEventListener('pointermove', function (ev) { if (ev.pointerType === 'mouse') tocca(ev, q); });
    });

    var t1 = h('p', 'graf-titolo', 'Movimento rispetto alla soglia (A e B combinate)');
    box.appendChild(t1);
    box.appendChild(svg);
    var lf = h('p', 'legenda-fasce');
    [['fascia-calma', 'tranquillo'], ['fascia-attenzione', 'vicino alla soglia'], ['fascia-oltre', 'oltre la soglia']].forEach(function (x) {
      var v = h('span', 'voce-fascia'); v.appendChild(h('span', 'campione ' + x[0])); v.appendChild(document.createTextNode(x[1])); lf.appendChild(v);
    });
    box.appendChild(lf);
    box.appendChild(h('p', 'graf-titolo', 'Vento medio (km/h)'));
    box.appendChild(sv);
    if (fasce.length) {
      var leg = h('p', 'graf-nota graf-nota-meteo');
      var q = h('span', 'quadratino-meteo'); leg.appendChild(q);
      leg.appendChild(document.createTextNode(' dato meteo mancante'));
      box.appendChild(leg);
    }
    return { mostra: mostra };
  }

  // Disegna la nuvola dentro `box`.
  // o: { punti, larghezza, onPunto(p), isolato: settore o undefined, onIsola(settore) }
  function disegnaNuvola(box, o) {
    var w = Math.max(280, Math.round(o.larghezza || 340));
    var hh = 280, ml = 46, mr = 12, mt = 12, mb = 38;
    var punti = o.punti;
    var cx = cimaVento(punti.map(function (p) { return p.x; }));
    var cy = cimaGradi(punti.map(function (p) { return p.y; }));
    var fx = function (v) { return ml + (w - ml - mr) * v / cx; };
    var fy = function (v) { return mt + (hh - mt - mb) * (1 - v / cy); };
    var svg = s('svg', { 'class': 'graf graf-nuvola', width: w, height: hh, viewBox: '0 0 ' + w + ' ' + hh, role: 'img',
                         'aria-label': 'Spostamento dell\'albero rispetto a forza e direzione del vento, ' + punti.length + ' ore' });
    var g = s('g', { 'class': 'asse' });
    var passoY = passoGradi(cy);
    tacche(cy, passoY).forEach(function (v) {
      var y = fy(v);
      g.appendChild(s('line', { x1: ml, x2: w - mr, y1: r1(y), y2: r1(y), 'class': 'griglia' }));
      var dec = Math.max(0, Math.min(3, -Math.floor(Math.log10(passoY) + 1e-9)));
      g.appendChild(s('text', { x: ml - 6, y: r1(y) + 4, 'text-anchor': 'end' }, numIt(v, dec)));
    });
    tacche(cx, cx <= 40 ? 10 : (cx <= 100 ? 20 : 50)).forEach(function (v) {
      var x = fx(v);
      g.appendChild(s('line', { x1: r1(x), x2: r1(x), y1: hh - mb, y2: hh - mb + 4, 'class': 'tacca' }));
      g.appendChild(s('text', { x: r1(x), y: hh - mb + 16, 'text-anchor': 'middle' }, String(v)));
    });
    g.appendChild(s('line', { x1: ml, x2: w - mr, y1: hh - mb, y2: hh - mb, 'class': 'base' }));
    g.appendChild(s('text', { x: r1((ml + w - mr) / 2), y: hh - 4, 'text-anchor': 'middle', 'class': 'nome-asse' }, 'Vento medio (km/h)'));
    var ty = s('text', { x: 12, y: r1(mt + (hh - mt - mb) / 2), 'text-anchor': 'middle', 'class': 'nome-asse',
                         transform: 'rotate(-90 12 ' + r1(mt + (hh - mt - mb) / 2) + ')' }, 'Spostamento (°)');
    g.appendChild(ty);
    svg.appendChild(g);

    var gp = s('g', { 'class': 'punti' });
    punti.forEach(function (p, i) {
      var spento = o.isolato !== undefined && o.isolato !== p.s;
      gp.appendChild(s('circle', { cx: r1(fx(p.x)), cy: r1(fy(p.y)), r: 5, fill: coloreSettore(p.s), stroke: '#ffffff', 'stroke-width': 1.5,
                                   'fill-opacity': spento ? 0.12 : 0.9, 'stroke-opacity': spento ? 0.2 : 1,
                                   'data-settore': p.s || 'nd', 'data-i': i, 'class': 'punto' + (spento ? ' spento' : '') }));
    });
    svg.appendChild(gp);
    var anello = s('circle', { r: 8, 'class': 'cursore-anello', visibility: 'hidden' });
    svg.appendChild(anello);

    function mostra(i) {
      var p = punti[i];
      anello.setAttribute('cx', r1(fx(p.x))); anello.setAttribute('cy', r1(fy(p.y))); anello.setAttribute('visibility', 'visible');
      if (o.onPunto) o.onPunto(p);
    }
    svg.addEventListener('click', function (ev) {
      var pos = posizione(ev, svg, w), px = pos.x, py = pos.y;
      var vis = punti.map(function (p, i) { return { p: p, i: i }; })
                     .filter(function (x) { return o.isolato === undefined || o.isolato === x.p.s; });
      var j = piuVicino(vis, function (x) { return fx(x.p.x); }, function (x) { return fy(x.p.y); }, px, py, 24);
      if (j >= 0) mostra(vis[j].i);
    });

    box.appendChild(h('p', 'graf-titolo', 'Spostamento e vento, per direzione del vento'));
    box.appendChild(svg);

    // Legenda: solo le direzioni presenti, con quanti punti; toccandone una si isola.
    var leg = h('div', 'legenda-nuvola');
    contaSettori(punti).forEach(function (c) {
      var chiave = c.s;
      var b = h('button', 'voce-settore' + (o.isolato === chiave ? ' attiva' : '') + (o.isolato !== undefined && o.isolato !== chiave ? ' spenta' : ''));
      b.type = 'button';
      b.dataset.settore = chiave || 'nd';
      b.setAttribute('aria-pressed', o.isolato === chiave ? 'true' : 'false');
      var pt = h('span', 'pallino'); pt.style.background = coloreSettore(chiave);
      b.appendChild(pt);
      b.appendChild(document.createTextNode(' ' + (chiave || 'n.d.') + ' ' + c.n));
      b.title = chiave ? 'Vento da ' + NOMI_SETTORE[chiave] : 'Direzione non disponibile';
      b.addEventListener('click', function () { if (o.onIsola) o.onIsola(o.isolato === chiave ? undefined : chiave); });
      leg.appendChild(b);
    });
    box.appendChild(leg);
    return { mostra: mostra };
  }

  return {
    ORA: ORA, SETTORI: SETTORI, NOMI_SETTORE: NOMI_SETTORE, COLORE_SETTORE: COLORE_SETTORE, COLORE_ND: COLORE_ND,
    FINESTRE: FINESTRE, FINESTRA_INIZIALE: FINESTRA_INIZIALE, FASCE: FASCE,
    num: num, leggiOra: leggiOra, finestra: finestra, preparaSerie: preparaSerie, segmenti: segmenti,
    fasceSenzaVento: fasceSenzaVento, cimaMovimento: cimaMovimento, cimaVento: cimaVento, cimaGradi: cimaGradi,
    tacche: tacche, passoGradi: passoGradi, preparaNuvola: preparaNuvola, contaSettori: contaSettori, coloreSettore: coloreSettore,
    numIt: numIt, piuVicino: piuVicino, taccheTempo: taccheTempo,
    disegnaAndamento: disegnaAndamento, disegnaNuvola: disegnaNuvola
  };
});
