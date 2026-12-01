// accesso-app.js — il login dell'app.
// Stessa meccanica del login del form (accesso.js): parla direttamente con
// Supabase (nessuna libreria), tiene la sessione sul dispositivo, legge il
// profilo, ammette solo i ruoli «tecnico» e «admin» (decisione del 26/11/2026).
//
// DIFFERENZE DAL FORM, APPOSTA
//  • La sessione sta sotto un NOME DIVERSO (parcoAppSessione): questa app e il
//    form stanno sullo stesso dominio github.io e il browser tiene la memoria
//    per dominio, non per cartella. Con nomi diversi un «Esci» di qui non
//    sloggia il form, e viceversa.
//  • Ogni chiamata ai dati passa da leggi(): se il gettone è scaduto lo rinnova
//    e ritenta UNA volta; se non basta, la sessione si chiude e si torna al login.
//  • I testi dei dati (nomi, zone) non entrano mai nella pagina come HTML.
(function () {
  'use strict';

  var CFG = window.PARCO_CONFIG || {};
  var K_SESS = 'parcoAppSessione';
  var K_PARCO = 'parcoAppParco';

  var stato = { sessione: null, profilo: null, parco: null, parchi: [] };
  var opzioni = {};

  function el(tag, classe, testo) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (testo !== undefined && testo !== null) e.textContent = testo;
    return e;
  }

  function Errore(messaggio, codice) {
    var e = new Error(messaggio);
    e.codice = codice || 0;
    return e;
  }

  function base() { return String(CFG.SUPA_URL || '').replace(/\/+$/, ''); }

  function chiama(percorso, o) {
    o = o || {};
    var testate = { 'apikey': CFG.SUPA_ANON, 'Content-Type': 'application/json' };
    if (o.gettone) testate['Authorization'] = 'Bearer ' + o.gettone;
    return window.fetch(base() + percorso, {
      method: o.metodo || 'GET',
      headers: testate,
      body: o.corpo ? JSON.stringify(o.corpo) : undefined
    });
  }

  // ── Sessione ───────────────────────────────────────────────────────────
  function salvaSessione(s) {
    stato.sessione = {
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      scade_a: Date.now() + ((s.expires_in || 3600) * 1000)
    };
    try { localStorage.setItem(K_SESS, JSON.stringify(stato.sessione)); } catch (e) {}
  }

  function leggiSessione() {
    try {
      var s = JSON.parse(localStorage.getItem(K_SESS) || 'null');
      if (s && s.access_token) { stato.sessione = s; return s; }
    } catch (e) {}
    return null;
  }

  function dimentica() {
    stato = { sessione: null, profilo: null, parco: null, parchi: [] };
    try { localStorage.removeItem(K_SESS); } catch (e) {}
    try { sessionStorage.removeItem(K_PARCO); } catch (e) {}
  }

  async function entra(email, password) {
    var r = await chiama('/auth/v1/token?grant_type=password', {
      metodo: 'POST', corpo: { email: email, password: password }
    });
    var d = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      if (r.status === 400) throw Errore('Indirizzo o password non validi.', 400);
      var m = (d && (d.error_description || d.msg || d.message)) || '';
      throw Errore('Accesso non riuscito' + (m ? ': ' + m : '.'), r.status);
    }
    salvaSessione(d);
  }

  async function rinnova() {
    if (!stato.sessione || !stato.sessione.refresh_token) return false;
    try {
      var r = await chiama('/auth/v1/token?grant_type=refresh_token', {
        metodo: 'POST', corpo: { refresh_token: stato.sessione.refresh_token }
      });
      if (!r.ok) return false;
      salvaSessione(await r.json());
      return true;
    } catch (e) {
      return false;
    }
  }

  async function gettone() {
    if (!stato.sessione) return null;
    if (stato.sessione.scade_a - Date.now() < 60000) await rinnova();
    return stato.sessione ? stato.sessione.access_token : null;
  }

  // Lettura dei dati. Mai scrive. Restituisce il JSON, oppure lancia un errore
  // con .codice (401 = sessione finita, 0 = rete assente, altro = risposta del server).
  async function leggi(percorso, opz) {
    opz = opz || {};
    var g = await gettone();
    if (!g) throw Errore('Sessione scaduta.', 401);
    var r;
    try { r = await chiama(percorso, { gettone: g }); }
    catch (e) { throw Errore('Rete non raggiungibile.', 0); }
    if (r.status === 401) {
      var ok = await rinnova();
      if (!ok) {
        if (opz.nonEsce) throw Errore('Accesso negato.', 401);
        dimentica(); throw Errore('Sessione scaduta.', 401);
      }
      try { r = await chiama(percorso, { gettone: stato.sessione.access_token }); }
      catch (e2) { throw Errore('Rete non raggiungibile.', 0); }
      if (r.status === 401) {
        // Per le funzioni di servizio (foto) un «no» non chiude tutta l'app:
        // i dati principali, letti con lo stesso gettone, funzionano.
        if (opz.nonEsce) { var e4 = Errore('Accesso negato dal server.', 401); e4.dettaglio = await dettaglio(r); throw e4; }
        dimentica(); throw Errore('Sessione scaduta.', 401);
      }
    }
    if (!r.ok) {
      var e5 = Errore('Il server ha risposto con errore ' + r.status + '.', r.status);
      e5.dettaglio = await dettaglio(r);
      throw e5;
    }
    try { return await r.json(); }
    catch (e3) { throw Errore('Risposta del server non leggibile.', -1); }
  }

  // Chiamata a una funzione del database (RPC) con il login. Usata SOLO per le
  // notifiche (30/11/2026): iscrivere o togliere questo telefono, chiedere la
  // prova. Il messaggio d'errore del database torna così com'è (è in italiano).
  async function rpc(nome, corpo) {
    if (!/^push_[a-z_]+$/.test(String(nome))) throw Errore('Funzione non ammessa.', -1);
    var g = await gettone();
    if (!g) throw Errore('Sessione scaduta.', 401);
    var percorso = '/rest/v1/rpc/' + nome;
    var r;
    try { r = await chiama(percorso, { metodo: 'POST', gettone: g, corpo: corpo || {} }); }
    catch (e) { throw Errore('Rete non raggiungibile.', 0); }
    if (r.status === 401 && await rinnova()) {
      try { r = await chiama(percorso, { metodo: 'POST', gettone: stato.sessione.access_token, corpo: corpo || {} }); }
      catch (e2) { throw Errore('Rete non raggiungibile.', 0); }
    }
    var testo = '';
    try { testo = await r.text(); } catch (e3) {}
    var d = null;
    try { d = testo ? JSON.parse(testo) : null; } catch (e4) {}
    if (!r.ok) {
      var m = d && (d.message || d.msg) ? String(d.message || d.msg) : '';
      throw Errore(m || ('Il server ha risposto con errore ' + r.status + '.'), r.status);
    }
    return d;
  }

  // Le funzioni del progetto rispondono «ERR motivo» in chiaro: si riporta solo quello.
  async function dettaglio(r) {
    try {
      var t = String(await r.text()).trim();
      return t.indexOf('ERR ') === 0 ? t.slice(4, 200) : '';
    } catch (e) { return ''; }
  }

  // ── Schermate ──────────────────────────────────────────────────────────
  function velo() {
    var v = document.getElementById('velo');
    if (!v) { v = el('div'); v.id = 'velo'; document.body.appendChild(v); }
    v.textContent = '';
    var s = el('div', 'velo-scheda');
    v.appendChild(s);
    return s;
  }

  function viaVelo() {
    var v = document.getElementById('velo');
    if (v) v.remove();
  }

  function schermataLogin(avviso) {
    var s = velo();
    s.appendChild(el('h2', null, 'Parco IoT'));
    s.appendChild(el('p', 'sott', 'Stato degli alberi monitorati. Accesso riservato.'));
    var l1 = el('label', null, 'Indirizzo email'); l1.setAttribute('for', 'ac-mail');
    var mail = el('input'); mail.id = 'ac-mail'; mail.type = 'email';
    mail.autocomplete = 'username'; mail.setAttribute('autocapitalize', 'off'); mail.spellcheck = false;
    var l2 = el('label', null, 'Password'); l2.setAttribute('for', 'ac-pwd');
    var pwd = el('input'); pwd.id = 'ac-pwd'; pwd.type = 'password'; pwd.autocomplete = 'current-password';
    var bott = el('button', null, 'Entra'); bott.id = 'ac-entra'; bott.type = 'button';
    var msg = el('div', 'ko', avviso || ''); msg.id = 'ac-msg'; msg.setAttribute('role', 'alert');
    s.appendChild(l1); s.appendChild(mail); s.appendChild(l2); s.appendChild(pwd); s.appendChild(bott);
    if (CFG.LINK_PASSWORD) {
      var a = el('a', 'recupero', 'Password dimenticata?'); a.href = CFG.LINK_PASSWORD;
      s.appendChild(a);
    }
    s.appendChild(msg);

    async function prova() {
      var e = (mail.value || '').trim(), p = pwd.value || '';
      if (!e || !p) { msg.className = 'ko'; msg.textContent = 'Indirizzo e password sono obbligatori.'; return; }
      bott.disabled = true; msg.className = ''; msg.textContent = 'Verifica in corso…';
      try {
        await entra(e, p);
        await dopoIngresso();
      } catch (err) {
        var testo = err.message || 'Accesso non riuscito.';
        if (msg.isConnected) {
          // La schermata di login c'è ancora (password sbagliata): si resta lì.
          msg.className = 'ko';
          msg.textContent = testo;
          bott.disabled = false;
        } else {
          // La schermata è stata sostituita da «Un momento…»: si torna al login con l'avviso.
          dimentica();
          schermataLogin(testo);
        }
      }
    }
    bott.addEventListener('click', prova);
    pwd.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') prova(); });
  }

  function schermataParco(elenco, cambio) {
    var s = velo();
    s.appendChild(el('h2', null, 'Quale parco?'));
    var sel = el('select'); sel.id = 'ac-parco';
    elenco.forEach(function (p) {
      var o = el('option', null, p.nome + (p.sigla ? ' (' + p.sigla + ')' : ''));
      o.value = p.parco_id; sel.appendChild(o);
    });
    var ok = el('button', null, 'Conferma'); ok.id = 'ac-ok'; ok.type = 'button';
    s.appendChild(sel); s.appendChild(ok);
    ok.addEventListener('click', function () {
      var scelto = elenco.filter(function (p) { return p.parco_id === sel.value; })[0];
      if (!scelto) return;
      if (!scelto.sigla) {
        var m = el('div', 'ko', 'Questo parco non ha una sigla: va assegnata dall\'amministratore.');
        s.appendChild(m); return;
      }
      fissaParco(scelto); viaVelo(); pronti();
    });
  }

  function fissaParco(p) {
    stato.parco = p;
    try { sessionStorage.setItem(K_PARCO, JSON.stringify(p)); } catch (e) {}
  }

  async function dopoIngresso() {
    var s = velo();
    s.appendChild(el('h2', null, 'Un momento…'));
    s.appendChild(el('p', 'sott', 'Lettura del profilo.'));

    var righe = await leggi('/rest/v1/profili?select=id,email,ruolo,parco_id');
    if (!righe || !righe.length) {
      dimentica();
      throw Errore('Nessun profilo associato a questo utente. Segnalalo all\'amministratore.');
    }
    stato.profilo = righe[0];

    if (stato.profilo.ruolo !== 'tecnico' && stato.profilo.ruolo !== 'admin') {
      dimentica();
      schermataLogin('Questo accesso non è abilitato a consultare l\'app.');
      return;
    }

    stato.parchi = (await leggi('/rest/v1/parchi?select=parco_id,nome,sigla&order=nome.asc')) || [];
    if (!stato.parchi.length) {
      dimentica();
      schermataLogin('Nessun parco associato a questo accesso.');
      return;
    }

    var admin = stato.profilo.ruolo === 'admin';

    if (!admin) {
      // Il tecnico lavora sul parco del suo profilo: non sceglie, e se il profilo
      // non indica un parco visibile lo si dice, non si prende il primo a caso.
      var suo = stato.parchi.filter(function (p) { return p.parco_id === stato.profilo.parco_id; })[0];
      if (!suo) {
        dimentica();
        schermataLogin('Il profilo non indica un parco consultabile. Segnalalo all\'amministratore.');
        return;
      }
      fissaParco(suo); viaVelo(); pronti();
      return;
    }

    var salvato = null;
    try { salvato = JSON.parse(sessionStorage.getItem(K_PARCO) || 'null'); } catch (e) {}
    if (salvato) {
      var ancora = stato.parchi.filter(function (p) { return p.parco_id === salvato.parco_id; })[0];
      if (ancora && ancora.sigla) { fissaParco(ancora); viaVelo(); pronti(); return; }
    }
    if (stato.parchi.length === 1) {
      if (!stato.parchi[0].sigla) {
        // Il testo si compone PRIMA di dimenticare la sessione, che svuota l'elenco.
        var senzaSigla = 'Il parco "' + stato.parchi[0].nome + '" non ha una sigla: va assegnata prima.';
        dimentica();
        schermataLogin(senzaSigla);
        return;
      }
      fissaParco(stato.parchi[0]); viaVelo(); pronti(); return;
    }
    schermataParco(stato.parchi, false);
  }

  function pronti() {
    if (typeof opzioni.onPronto === 'function') {
      opzioni.onPronto({ profilo: stato.profilo, parco: stato.parco, parchi: stato.parchi });
    }
  }

  function tornaAlLogin(avviso) {
    dimentica();
    schermataLogin(avviso || '');
  }

  async function avvia(o) {
    opzioni = o || {};
    if (!base() || !CFG.SUPA_ANON) {
      var s = velo();
      s.appendChild(el('h2', null, 'Configurazione incompleta'));
      s.appendChild(el('p', 'sott', 'In config.js vanno inseriti l\'indirizzo del progetto e la chiave pubblica.'));
      return;
    }
    if (leggiSessione()) {
      try { await dopoIngresso(); return; }
      catch (e) {
        // Senza rete il profilo non si legge: si resta fuori e lo si dice.
        if (e.codice === 0) {
          velo();
          var sc = document.querySelector('#velo .velo-scheda');
          sc.appendChild(el('h2', null, 'Nessuna connessione'));
          sc.appendChild(el('p', 'sott', 'Non riesco a raggiungere il server. Controlla la rete e riprova.'));
          var rip = el('button', null, 'Riprova'); rip.type = 'button'; rip.id = 'ac-riprova';
          rip.addEventListener('click', function () { avvia(opzioni); });
          sc.appendChild(rip);
          return;
        }
        tornaAlLogin('Sessione non verificabile: ' + (e.message || 'errore'));
        return;
      }
    }
    schermataLogin('');
  }

  window.Accesso = {
    avvia: avvia,
    leggi: leggi,
    rpc: rpc,
    esci: function () { dimentica(); location.reload(); },
    tornaAlLogin: tornaAlLogin,
    cambiaParco: function () { if (stato.profilo && stato.profilo.ruolo === 'admin') schermataParco(stato.parchi, true); },
    get utente() { return stato.profilo; },
    get parco() { return stato.parco; },
    get admin() { return !!(stato.profilo && stato.profilo.ruolo === 'admin'); }
  };
})();
