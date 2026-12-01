// notifiche-app.js — le notifiche sul telefono (30/11/2026), separate da app.js.
//
// COSA FA
//   Nella Home, un riquadro «Notifiche su questo telefono»:
//   • se il telefono può riceverle e non sono attive → «Attiva le notifiche»;
//   • se sono attive → «Manda una notifica di prova» e «Disattiva»;
//   • su iPhone, se l'app non è stata aggiunta alla schermata Home, spiega come
//     farlo (Apple manda le notifiche solo alle app aggiunte alla Home);
//   • se il permesso è stato negato, spiega dove riattivarlo.
//   Il permesso si chiede SOLO al tocco del pulsante (Apple lo pretende).
//
// COSA SCRIVE
//   Solo l'iscrizione di QUESTO telefono, attraverso le funzioni del database
//   push_iscrivi / push_disiscrivi / push_prova (migrazione 23). Nient'altro.
//   Chi riceve cosa lo decide il database: le persone del parco dell'albero.
//
// IL FILE sw.js (service worker) riceve le notifiche anche ad app chiusa e,
// al tocco, apre la pagina dell'albero.
(function (radice, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else radice.ParcoNotifiche = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Parti senza pagina (provate a parte) ───────────────────────────────
  // Da che telefono/browser si arriva. `a` contiene ciò che si sa dell'ambiente.
  function capisci(a) {
    if (!a.chiave) return 'senza_chiave';
    if (a.ios && !a.standalone) return 'ios_da_installare';
    if (!a.haSW || !a.haPush || !a.haNotif) return a.ios ? 'ios_vecchio' : 'non_supportato';
    if (a.permesso === 'denied') return 'negato';
    if (a.iscritto) return 'attive';
    return 'spente';
  }

  function eIos(ua, piattaforma, tocchi) {
    if (/iP(hone|ad|od)/.test(ua || '')) return true;
    // iPad recenti si presentano come un Mac con lo schermo a sfioramento.
    return piattaforma === 'MacIntel' && (tocchi || 0) > 1;
  }

  // La chiave pubblica delle notifiche è scritta in «base64url»: il browser la vuole in byte.
  function daBase64Url(s) {
    var b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var bin = atob(b), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function stessiByte(a, b) {
    if (!a || !b) return false;
    var x = new Uint8Array(a), y = new Uint8Array(b);
    if (x.length !== y.length) return false;
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  function nomeDispositivo(ua) {
    ua = ua || '';
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua)) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Mac OS X/.test(ua)) return 'Mac';
    if (/Linux/.test(ua)) return 'Linux';
    return 'altro';
  }

  var TESTI = {
    senza_chiave: 'Notifiche non ancora configurate: manca la chiave pubblica in config.js.',
    ios_vecchio: 'Questo iPhone non può ricevere notifiche dalle app web: serve iOS 16.4 o più recente ' +
      '(Impostazioni → Generali → Aggiornamento software).',
    non_supportato: 'Questo browser non può ricevere notifiche. Su Android usa Chrome; su iPhone usa Safari ' +
      'e aggiungi l\'app alla schermata Home.',
    negato: 'Le notifiche di Parco IoT sono bloccate su questo telefono. Per riattivarle — Android: tocca il ' +
      'lucchetto accanto all\'indirizzo, poi «Notifiche» (o Impostazioni → App → Chrome → Notifiche); ' +
      'iPhone: Impostazioni → Notifiche → Parco IoT. Poi ricarica la pagina.',
    spente: 'Ricevi un avviso quando un albero pende o si avvicina alla soglia, quando la deriva cresce, ' +
      'quando un sensore tace da 24 ore o la stazione meteo da 3 ore.',
    attive: 'Notifiche attive su questo telefono.'
  };

  // ── Parte con la pagina ────────────────────────────────────────────────
  var S = { box: null, stato: null, iscrizione: null, reg: null, msg: '', msgTipo: '', occupato: false };

  function el(tag, classe, testo) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (testo !== undefined && testo !== null) e.textContent = String(testo);
    return e;
  }

  function chiave() { return String((window.PARCO_CONFIG || {}).VAPID_PUBBLICA || '').trim(); }

  function ambiente() {
    var n = window.navigator || {};
    var standalone = n.standalone === true;
    try { standalone = standalone || window.matchMedia('(display-mode: standalone)').matches; } catch (e) {}
    return {
      chiave: chiave(),
      ios: eIos(n.userAgent, n.platform, n.maxTouchPoints),
      standalone: standalone,
      haSW: 'serviceWorker' in n,
      haPush: 'PushManager' in window,
      haNotif: 'Notification' in window,
      permesso: ('Notification' in window) ? window.Notification.permission : 'default',
      iscritto: !!S.iscrizione
    };
  }

  function messaggio(testo, tipo) { S.msg = testo || ''; S.msgTipo = tipo || ''; disegna(); }

  function bottone(testo, classe, fn) {
    var b = el('button', classe, testo); b.type = 'button';
    b.disabled = S.occupato;
    b.addEventListener('click', fn);
    return b;
  }

  function disegna() {
    var box = S.box; if (!box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    S.stato = capisci(ambiente());
    box.className = 'notifiche ' + S.stato;

    var h = el('h2', null);
    if (window.ParcoExtra && window.ParcoExtra.icona) h.appendChild(window.ParcoExtra.icona('campana', 'ico'));
    h.appendChild(document.createTextNode('Notifiche su questo telefono'));
    box.appendChild(h);

    if (S.stato === 'ios_da_installare') {
      box.appendChild(el('p', null, 'Su iPhone le notifiche arrivano solo se l\'app è aggiunta alla schermata Home:'));
      var ol = el('ol', 'passi');
      ['Apri questa pagina con Safari.',
       'Tocca il pulsante Condividi (il quadrato con la freccia in su).',
       'Scegli «Aggiungi alla schermata Home», poi «Aggiungi».',
       'Apri Parco IoT dalla nuova icona, entra con email e password e torna qui: comparirà «Attiva le notifiche».'
      ].forEach(function (t) { ol.appendChild(el('li', null, t)); });
      box.appendChild(ol);
    } else {
      box.appendChild(el('p', null, TESTI[S.stato] || ''));
    }

    var riga = el('div', 'comandi');
    if (S.stato === 'spente') riga.appendChild(bottone('Attiva le notifiche su questo telefono', 'bott bott-pieno', attiva));
    if (S.stato === 'attive') {
      riga.appendChild(bottone('Manda una notifica di prova', 'bott bott-pieno', prova));
      riga.appendChild(bottone('Disattiva', 'bott', disattiva));
    }
    if (riga.firstChild) box.appendChild(riga);
    if (S.msg) {
      var m = el('p', 'msg ' + S.msgTipo, S.msg);
      m.setAttribute('role', 'status');
      box.appendChild(m);
    }
  }

  function erroreLeggibile(e) {
    var t = (e && e.message) ? String(e.message) : String(e || 'errore');
    if (e && e.codice === 0) return 'Rete non raggiungibile: riprova.';
    return t;
  }

  async function iscriviSulServer(sub) {
    var j = sub.toJSON();
    await window.Accesso.rpc('push_iscrivi', {
      p_endpoint: j.endpoint,
      p_p256dh: j.keys && j.keys.p256dh,
      p_auth: j.keys && j.keys.auth,
      p_dispositivo: nomeDispositivo(navigator.userAgent)
    });
  }

  async function attiva() {
    if (S.occupato) return;
    S.occupato = true; messaggio('Attivazione in corso…');
    var sub = null;
    try {
      // Il permesso PRIMA di ogni altra attesa: su iPhone va chiesto subito al tocco.
      var permesso = await window.Notification.requestPermission();
      if (permesso !== 'granted') {
        S.occupato = false;
        messaggio(permesso === 'denied' ? '' : 'Permesso non concesso: le notifiche restano spente.', 'errore');
        return;
      }
      var reg = S.reg || await navigator.serviceWorker.ready;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: daBase64Url(chiave()) });
      await iscriviSulServer(sub);
      S.iscrizione = sub;
      S.occupato = false;
      messaggio('Fatto. Per controllare, tocca «Manda una notifica di prova».', 'ok');
    } catch (e) {
      // Se il server non l'ha registrata, si toglie anche dal telefono: niente
      // iscrizioni a metà che sembrano attive ma non ricevono niente.
      if (sub) { try { await sub.unsubscribe(); } catch (e2) {} }
      S.iscrizione = null;
      S.occupato = false;
      messaggio('Attivazione non riuscita: ' + erroreLeggibile(e), 'errore');
    }
  }

  async function disattiva() {
    if (S.occupato || !S.iscrizione) return;
    S.occupato = true; messaggio('Disattivazione in corso…');
    var sub = S.iscrizione;
    var avvisoServer = '';
    try { await window.Accesso.rpc('push_disiscrivi', { p_endpoint: sub.endpoint }); }
    catch (e) { avvisoServer = ' (il server non ha risposto: smetterà comunque di arrivare)'; }
    try { await sub.unsubscribe(); } catch (e) {}
    S.iscrizione = null;
    S.occupato = false;
    messaggio('Notifiche disattivate su questo telefono' + avvisoServer + '.', 'ok');
  }

  async function prova() {
    if (S.occupato) return;
    S.occupato = true; messaggio('Richiesta in corso…');
    try {
      await window.Accesso.rpc('push_prova', {});
      S.occupato = false;
      messaggio('Prova richiesta: dovrebbe arrivare entro un minuto o due.', 'ok');
    } catch (e) {
      S.occupato = false;
      messaggio('Prova non riuscita: ' + erroreLeggibile(e), 'errore');
    }
  }

  // All'avvio: si registra il service worker e si guarda se questo telefono è
  // già iscritto. Se sì, si ricorda al server (in silenzio) che appartiene alla
  // persona collegata adesso: serve se il telefono passa a un'altra persona o se
  // il server l'aveva tolto. Se la chiave è cambiata, l'iscrizione vecchia non
  // riceverebbe più niente: si toglie e si torna a «Attiva».
  async function avvia(box) {
    S.box = box;
    if (!box) return;
    disegna();
    var a = ambiente();
    if (!a.chiave || !a.haSW) return;
    try {
      S.reg = await navigator.serviceWorker.register('sw.js');
    } catch (e) {
      messaggio('Il telefono non ha accettato il programma delle notifiche: ' + erroreLeggibile(e), 'errore');
      return;
    }
    if (!('PushManager' in window) || !S.reg.pushManager) { disegna(); return; }
    try {
      var sub = await S.reg.pushManager.getSubscription();
      if (sub && sub.options && sub.options.applicationServerKey &&
          !stessiByte(sub.options.applicationServerKey, daBase64Url(chiave()).buffer)) {
        try { await sub.unsubscribe(); } catch (e) {}
        sub = null;
        S.msg = 'Le notifiche sono state rinnovate: tocca di nuovo «Attiva».'; S.msgTipo = 'errore';
      }
      if (sub && window.Notification && window.Notification.permission === 'granted') {
        S.iscrizione = sub;
        try { await iscriviSulServer(sub); }
        catch (e) { S.msg = 'Notifiche attive sul telefono, ma il server non ha confermato: ' + erroreLeggibile(e); S.msgTipo = 'errore'; }
      }
    } catch (e) {}
    disegna();
  }

  return {
    avvia: avvia,
    // per le prove
    capisci: capisci, eIos: eIos, daBase64Url: daBase64Url, stessiByte: stessiByte,
    nomeDispositivo: nomeDispositivo, TESTI: TESTI,
    _stato: function () { return S; }
  };
});
