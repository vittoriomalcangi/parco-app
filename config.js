// config.js — impostazioni dell'app. Si modificano solo qui.
// La chiave `anon` e' PUBBLICA per costruzione (sta nel browser di chiunque
// apra la pagina): a proteggere i dati e' la RLS di Supabase, non questa stringa.
// Non scrivere MAI qui la chiave `service_role`.
window.PARCO_CONFIG = {
  SUPA_URL: 'https://sldotadtisgekovgvsqr.supabase.co',
  SUPA_ANON: 'sb_publishable_I1i4jqEnjNyZ-ydndF9zbw_0fV999jV',
  // Dopo quanti minuti senza segnale un albero e' MUTO (decisione del 26/11/2026: 24 ore).
  // Stesso valore di config.silenzio_minuti nel database: se uno cambia, cambia anche l'altro.
  SILENZIO_MIN: 1440,
  // Ogni quanti minuti l'app rilegge i dati da sola.
  AGGIORNA_MIN: 5,
  // Dove chiedere il messaggio per una password nuova (pagina del form, gia' esistente).
  LINK_PASSWORD: 'https://vittoriomalcangi.github.io/analisi-albero/nuova-password.html',
  // VISTA 3D del parco, su un'altra piattaforma. Scrivere l'indirizzo fra gli apici,
  // deve cominciare con https://  — finche' e' vuoto il pulsante resta spento.
  LINK_3D: 'https://apeiron3d.com/l/zmEXNnVtX7/',
  // Facoltativo: indirizzo della vista 3D di UN albero. {albero} diventa il codice
  // dell'albero (es. P1-12) e {parco} la sigla del parco. Esempio:
  //   'https://piattaforma.esempio.it/parco?albero={albero}'
  // Se resta vuoto, il pulsante della pagina dell'albero apre la vista del parco.
  LINK_3D_ALBERO: '',
  // NOTIFICHE (30/11/2026): chiave PUBBLICA delle notifiche. È fatta per stare qui.
  // La chiave PRIVATA sta solo nei segreti di Supabase (VAPID_PRIVATA): MAI qui.
  // Deve essere uguale al segreto VAPID_PUBBLICA della funzione `notifiche`.
  VAPID_PUBBLICA: 'BLxG7hiIBPgvQCiTCzC2F95OaKQVYKw7EgZawAn272yOtq3MRnK1rD02mQjhG15gjmwPf-0OiBdLuWRebJbrynI'
};
