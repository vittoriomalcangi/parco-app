// sw.js — il «service worker» dell'app (30/11/2026).
// Gira nel telefono anche ad app chiusa, con un solo compito: mostrare le
// notifiche che arrivano e, al tocco, aprire la pagina dell'albero.
// NON salva copie dell'app e non legge i dati del parco: l'app si carica
// sempre fresca da GitHub, come prima.
'use strict';

var SW = (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && self.registration) ? self : null;

if (SW) {
  SW.addEventListener('install', function () { SW.skipWaiting(); });
  SW.addEventListener('activate', function (ev) { ev.waitUntil(SW.clients.claim()); });
}

// Che cosa mostrare. Il messaggio arriva cifrato e il telefono lo decifra:
// { id, tipo, titolo, testo, albero }.
function preparaNotifica(dati) {
  var d = (dati && typeof dati === 'object') ? dati : {};
  var tipo = typeof d.tipo === 'string' ? d.tipo : 'avviso';
  var albero = typeof d.albero === 'string' && d.albero ? d.albero : null;
  return {
    titolo: (typeof d.titolo === 'string' && d.titolo) ? d.titolo.slice(0, 120) : 'Parco IoT',
    opzioni: {
      body: (typeof d.testo === 'string' ? d.testo : '').slice(0, 300),
      icon: 'icone/icona-192.png',
      badge: 'icone/badge-96.png',
      // Un avviso nuovo dello stesso tipo sullo stesso albero sostituisce il vecchio
      // invece di accumularsi; l'allarme però suona di nuovo e resta finché non lo si tocca.
      tag: albero ? 'albero-' + albero + '-' + tipo : 'parco-' + tipo,
      renotify: tipo === 'allarme',
      requireInteraction: tipo === 'allarme',
      data: { albero: albero }
    }
  };
}

// Dove portare chi tocca la notifica: la pagina dell'albero, o la Home.
function indirizzoDa(albero, base) {
  return new URL(albero ? './#/albero/' + encodeURIComponent(albero) : './', base).href;
}

if (SW) SW.addEventListener('push', function (ev) {
  var dati = null;
  try { dati = ev.data ? ev.data.json() : null; }
  catch (e) { dati = { testo: ev.data ? ev.data.text() : '' }; }
  var n = preparaNotifica(dati);
  ev.waitUntil(SW.registration.showNotification(n.titolo, n.opzioni));
});

if (SW) SW.addEventListener('notificationclick', function (ev) {
  ev.notification.close();
  var albero = ev.notification.data && ev.notification.data.albero;
  var url = indirizzoDa(albero, SW.registration.scope);
  ev.waitUntil(SW.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (finestre) {
    for (var i = 0; i < finestre.length; i++) {
      var f = finestre[i];
      if (f.url.indexOf(SW.registration.scope) === 0 && 'focus' in f) {
        return f.focus().then(function (ff) {
          var x = ff || f;
          return ('navigate' in x) ? x.navigate(url) : x;
        });
      }
    }
    return SW.clients.openWindow(url);
  }));
});

if (typeof module === 'object' && module.exports) module.exports = { preparaNotifica: preparaNotifica, indirizzoDa: indirizzoDa };
