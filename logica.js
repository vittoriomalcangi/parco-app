// logica.js — le regole dell'app, senza nulla di grafico.
// Sta in un file a sé perché si prova da solo (con dati finti) e perché le regole
// non devono confondersi con il disegno della pagina.
//
// REGOLE CHE QUESTO FILE FA RISPETTARE
//  1. Il silenzio si calcola QUI, dall'ora dell'ultimo segnale (ultimo_ts), non
//     da minuti_silenzio: quel numero viene scritto solo quando arriva un
//     pacchetto, quindi per un sensore spento resta congelato (26/11/2026).
//  2. «Pende» e «muto» sono due cose diverse: pende = inclinazione oltre soglia;
//     muto = il sensore tace. Il silenzio non è mai un allarme rosso.
//  3. Un valore che non si capisce non diventa mai «regolare»: diventa una voce
//     visibile («Stato non riconosciuto», «ora non leggibile»).
//  4. «Tutto regolare» si dice solo se c'è almeno un albero regolare e nessun
//     problema di nessun tipo.
(function (radice, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else radice.ParcoLogica = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CLASSE = {
    PENDE: 'pende',
    MUTO: 'muto',
    ATTENZIONE: 'attenzione',
    SCONOSCIUTO: 'sconosciuto',
    REGOLARE: 'regolare',
    NON_VALUTATO: 'non_valutato'
  };

  // Ordine di gravità: è anche l'ordine in cui compaiono gli elenchi.
  var GRAVITA = ['pende', 'muto', 'attenzione', 'sconosciuto', 'regolare', 'non_valutato'];

  var ETICHETTA = {
    pende: 'Pende',
    muto: 'Muto',
    attenzione: 'Attenzione',
    sconosciuto: 'Da controllare',
    regolare: 'Regolare',
    non_valutato: 'Non valutato'
  };

  // ── Numeri e date ──────────────────────────────────────────────────────
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  // Legge le date come le scrive Postgres/PostgREST, comprese quelle con lo
  // spazio al posto della «T» e il fuso corto («+00»). Senza fuso → non leggibile:
  // un'ora ambigua non si indovina. Restituisce i millisecondi, o null.
  function leggiData(s) {
    if (s === null || s === undefined || s === '') return null;
    if (s instanceof Date) return isNaN(s.getTime()) ? null : s.getTime();
    var m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d+))?(Z|[+-]\d\d(?::?\d\d)?)$/.exec(String(s).trim());
    if (!m) return null;
    var ms = m[7] ? Math.round(Number('0.' + m[7]) * 1000) : 0;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], ms);
    if (isNaN(t)) return null;
    if (m[8] !== 'Z') {
      var segno = m[8].charAt(0) === '-' ? -1 : 1;
      var cifre = m[8].slice(1).replace(':', '');
      var hh = +cifre.slice(0, 2), mm = cifre.length > 2 ? +cifre.slice(2, 4) : 0;
      t -= segno * (hh * 60 + mm) * 60000;
    }
    return t;
  }

  function maiuscolo(v) {
    return (v === null || v === undefined) ? '' : String(v).trim().toUpperCase();
  }

  // ── La classe di un albero ─────────────────────────────────────────────
  // r: una riga di v_albero_completo. oraMs: «adesso». silenzioMin: soglia in minuti.
  function classifica(r, oraMs, silenzioMin) {
    var stato = maiuscolo(r.stato_acuto);
    var flag = r.flag_silenzio === true;
    var t = leggiData(r.ultimo_ts);
    var haTs = r.ultimo_ts !== null && r.ultimo_ts !== undefined && r.ultimo_ts !== '';
    var minuti = (t === null) ? null : Math.max(0, Math.round((oraMs - t) / 60000));
    var anomalia = null;
    if (t !== null && t > oraMs + 10 * 60000) anomalia = 'Ora del segnale nel futuro: controllare l\'orologio del sensore.';

    var out = {
      classe: null, motivo: '', minutiSilenzio: minuti, ultimoNoto: null, anomalia: anomalia
    };

    // Senza stato o grigio: l'albero non è valutabile (e questo vale più del silenzio,
    // come nello storico degli allarmi).
    if (stato === '' || stato === 'GRIGIO') {
      out.classe = CLASSE.NON_VALUTATO;
      out.motivo = r.device_eui ? 'Dati o morfologia mancanti' : 'Albero senza sensore';
      if (stato === '') out.motivo = 'Nessuno stato calcolato';
      return out;
    }
    if (['ROSSO', 'GIALLO', 'VERDE'].indexOf(stato) < 0) {
      out.classe = CLASSE.SCONOSCIUTO;
      out.motivo = 'Stato non riconosciuto: ' + stato;
      return out;
    }

    // Silenzio: o lo dice il database, o lo dice l'orologio. Basta uno dei due.
    var muto = false;
    if (flag) { muto = true; out.motivo = 'Il sensore non risponde'; }
    else if (!haTs) { muto = true; out.motivo = 'Nessun segnale registrato'; }
    else if (t === null) { muto = true; out.motivo = 'Ora dell\'ultimo segnale non leggibile'; }
    else if (minuti > silenzioMin) { muto = true; out.motivo = 'Il sensore non risponde'; }

    if (muto) {
      out.classe = CLASSE.MUTO;
      // Se lo stato salvato era un'inclinazione vera (non il silenzio «impastato»
      // nel rosso), non la si butta: si dice com'era l'ultima volta.
      if (!flag && stato === 'ROSSO') out.ultimoNoto = 'pende';
      if (!flag && stato === 'GIALLO') out.ultimoNoto = 'attenzione';
      return out;
    }

    if (stato === 'ROSSO') { out.classe = CLASSE.PENDE; out.motivo = 'Inclinazione oltre la soglia'; }
    else if (stato === 'GIALLO') { out.classe = CLASSE.ATTENZIONE; out.motivo = 'Vicino alla soglia'; }
    else { out.classe = CLASSE.REGOLARE; out.motivo = 'Regolare'; }
    return out;
  }

  // Rapporto scostamento/soglia per asse (null se manca uno dei due o la soglia è 0).
  function rapporti(r) {
    function uno(s, c) {
      var a = num(s), b = num(c);
      if (a === null || b === null || b <= 0) return null;
      return a / b;
    }
    return { a: uno(r.scostamento_x_gradi, r.soglia_x_gradi), b: uno(r.scostamento_y_gradi, r.soglia_y_gradi) };
  }

  function rapportoMax(r) {
    var p = rapporti(r), v = [];
    if (p.a !== null) v.push(p.a);
    if (p.b !== null) v.push(p.b);
    return v.length ? Math.max.apply(null, v) : null;
  }

  // ── Elaborazione dell'elenco ───────────────────────────────────────────
  function confrontaNomi(a, b) {
    return String(a).localeCompare(String(b), 'it', { numeric: true, sensitivity: 'base' });
  }

  function elabora(righe, oraMs, silenzioMin) {
    var alberi = righe.map(function (r) {
      var c = classifica(r, oraMs, silenzioMin);
      return { riga: r, classe: c.classe, motivo: c.motivo, minutiSilenzio: c.minutiSilenzio,
               ultimoNoto: c.ultimoNoto, anomalia: c.anomalia, rapporto: rapportoMax(r) };
    });
    alberi.sort(function (x, y) {
      var g = GRAVITA.indexOf(x.classe) - GRAVITA.indexOf(y.classe);
      if (g !== 0) return g;
      if (x.classe === CLASSE.PENDE || x.classe === CLASSE.ATTENZIONE) {
        var rx = x.rapporto === null ? -1 : x.rapporto, ry = y.rapporto === null ? -1 : y.rapporto;
        if (rx !== ry) return ry - rx;
      }
      if (x.classe === CLASSE.MUTO) {
        // il silenzio più lungo per primo; chi non ha una data va in fondo
        var mx = x.minutiSilenzio === null ? -1 : x.minutiSilenzio, my = y.minutiSilenzio === null ? -1 : y.minutiSilenzio;
        if (mx !== my) return my - mx;
      }
      return confrontaNomi(x.riga.tree_id, y.riga.tree_id);
    });
    return alberi;
  }

  function riassunto(alberi) {
    var n = { pende: 0, muto: 0, attenzione: 0, sconosciuto: 0, regolare: 0, non_valutato: 0 };
    alberi.forEach(function (a) { n[a.classe] += 1; });
    var problemi = n.pende + n.muto + n.attenzione + n.sconosciuto;
    return {
      conteggi: n,
      totale: alberi.length,
      problemi: problemi,
      // «Tutto regolare» è l'unica frase rassicurante dell'app: ci vuole almeno
      // un albero regolare, e nessun problema di nessun tipo.
      tuttoRegolare: problemi === 0 && n.regolare > 0
    };
  }

  // ── Vento per zona ─────────────────────────────────────────────────────
  // Il vento sta su ogni albero, ma è quello dell'ultimo invio di QUEL sensore:
  // un sensore muto porta un vento vecchio. Per ogni zona si usa quindi l'albero
  // con il segnale più recente, e solo se il segnale è entro la soglia del silenzio.
  function ventoPerZona(righe, oraMs, silenzioMin) {
    var perZona = {};
    righe.forEach(function (r) {
      var t = leggiData(r.ultimo_ts);
      var kmh = num(r.vento_kmh);
      if (t === null || kmh === null) return;
      if ((oraMs - t) / 60000 > silenzioMin) return;
      var z = (r.zona === null || r.zona === undefined || r.zona === '') ? 'Senza zona' : String(r.zona);
      if (!perZona[z] || t > perZona[z].t) {
        perZona[z] = { zona: z, kmh: kmh, dir: r.vento_direzione_sigla || null, t: t };
      }
    });
    return Object.keys(perZona).sort(confrontaNomi).map(function (k) { return perZona[k]; });
  }

  // ── Testi ──────────────────────────────────────────────────────────────
  function gradi(n) {
    var v = num(n);
    if (v === null) return '—';
    return v.toFixed(1).replace('.', ',') + '°';
  }

  function durata(minuti) {
    if (minuti === null || minuti === undefined) return 'da data non nota';
    var m = Math.round(minuti);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60);
    if (h < 48) return h + ' h';
    var g = Math.floor(h / 24);
    return g + ' giorni';
  }

  // «26/11 09:15», sempre in ora italiana, ovunque sia chi guarda.
  function oraLocale(ms) {
    if (ms === null || ms === undefined || isNaN(ms)) return '—';
    var parti = new Intl.DateTimeFormat('it-IT', {
      timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date(ms));
    var o = {};
    parti.forEach(function (p) { o[p.type] = p.value; });
    var hh = o.hour === '24' ? '00' : o.hour;
    return o.day + '/' + o.month + ' ' + hh + ':' + o.minute;
  }

  function parolaDeriva(stato) {
    switch (maiuscolo(stato)) {
      case 'VERDE': return 'regolare';
      case 'GIALLO': return 'attenzione';
      case 'ROSSO': return 'allarme';
      case 'GRIGIO': return 'non valutata';
      default: return stato ? 'stato non riconosciuto' : 'non disponibile';
    }
  }

  function derivaRate(r) {
    var x = num(r.deriva_rate_x), y = num(r.deriva_rate_y);
    var v = [];
    if (x !== null) v.push(Math.abs(x));
    if (y !== null) v.push(Math.abs(y));
    return v.length ? Math.max.apply(null, v) : null;
  }


  // ── Pagina dell'albero: date, coordinate, foto ─────────────────────────
  function partiRoma(ms, opzioni) {
    var o = {};
    new Intl.DateTimeFormat('it-IT', Object.assign({ timeZone: 'Europe/Rome', hour12: false }, opzioni))
      .formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    if (o.hour === '24') o.hour = '00';
    return o;
  }

  // «10/11/2026»
  function dataCompleta(ms) {
    if (ms === null || ms === undefined || isNaN(ms)) return '—';
    var o = partiRoma(ms, { day: '2-digit', month: '2-digit', year: 'numeric' });
    return o.day + '/' + o.month + '/' + o.year;
  }

  // «10/11/2026 14:31»
  function dataOraCompleta(ms) {
    if (ms === null || ms === undefined || isNaN(ms)) return '—';
    var o = partiRoma(ms, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return o.day + '/' + o.month + '/' + o.year + ' ' + o.hour + ':' + o.minute;
  }

  // Le etichette arrivano come nomi di file («chioma-nord»): si leggono come parole.
  function etichettaFoto(s) {
    if (s === null || s === undefined) return 'Foto';
    var t = String(s).replace(/[-_]+/g, ' ').trim();
    if (!t) return 'Foto';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // Un collegamento a una foto vale solo se punta al magazzino del NOSTRO Supabase.
  // Tutto il resto (javascript:, altri siti, testo strano) non diventa mai un <img>.
  function urlFotoValido(url, base) {
    if (typeof url !== 'string' || !base) return false;
    var b = String(base).replace(/\/+$/, '');
    return url.indexOf(b + '/storage/') === 0 && !/\s/.test(url);
  }

  // Raggruppa le foto come le vuole la pagina: prima l'ultimo rilievo (così lo
  // segna il server), poi i rilievi precedenti, un gruppo per giorno, dal più recente.
  function gruppiFoto(foto) {
    function t(f) { return leggiData(f.scattata); }
    function perData(a, b) {
      var ta = t(a), tb = t(b);
      if (ta !== tb) return (ta === null ? Infinity : ta) - (tb === null ? Infinity : tb);
      return confrontaNomi(a.nome || '', b.nome || '');
    }
    var ultimo = foto.filter(function (f) { return f.ultimo === true; }).sort(perData);
    var altre = foto.filter(function (f) { return f.ultimo !== true; });
    var perGiorno = {}, ordine = [];
    altre.forEach(function (f) {
      var ms = t(f);
      var g = ms === null ? 'Data non nota' : dataCompleta(ms);
      if (!perGiorno[g]) { perGiorno[g] = { giorno: g, foto: [], max: ms === null ? -Infinity : ms }; ordine.push(g); }
      perGiorno[g].foto.push(f);
      if (ms !== null && ms > perGiorno[g].max) perGiorno[g].max = ms;
    });
    var precedenti = ordine.map(function (g) { perGiorno[g].foto.sort(perData); return perGiorno[g]; })
      .sort(function (a, b) { return b.max - a.max; })
      .map(function (g) { return { giorno: g.giorno, foto: g.foto }; });
    return {
      ultimo: ultimo,
      ultimoGiorno: ultimo.length && t(ultimo[0]) !== null ? dataCompleta(t(ultimo[0])) : null,
      precedenti: precedenti
    };
  }

  // «45,46150° N, 9,19000° E»
  function coordinateTesto(lat, lng) {
    function uno(v, pos, neg) { return Math.abs(v).toFixed(5).replace('.', ',') + '° ' + (v >= 0 ? pos : neg); }
    return uno(lat, 'N', 'S') + ', ' + uno(lng, 'E', 'O');
  }

  function coordinateDecimali(lat, lng) { return lat.toFixed(6) + ', ' + lng.toFixed(6); }

  function linkMappa(lat, lng) {
    return 'https://www.google.com/maps/search/?api=1&query=' + lat.toFixed(6) + ',' + lng.toFixed(6);
  }

  return {
    CLASSE: CLASSE, GRAVITA: GRAVITA, ETICHETTA: ETICHETTA,
    num: num, leggiData: leggiData, classifica: classifica, rapporti: rapporti,
    rapportoMax: rapportoMax, elabora: elabora, riassunto: riassunto,
    ventoPerZona: ventoPerZona, gradi: gradi, durata: durata, oraLocale: oraLocale,
    parolaDeriva: parolaDeriva, derivaRate: derivaRate,
    dataCompleta: dataCompleta, dataOraCompleta: dataOraCompleta, etichettaFoto: etichettaFoto,
    urlFotoValido: urlFotoValido, gruppiFoto: gruppiFoto, coordinateTesto: coordinateTesto,
    coordinateDecimali: coordinateDecimali, linkMappa: linkMappa
  };
});
