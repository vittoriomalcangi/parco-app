// config.js — impostazioni dell'app. Si modificano solo qui.
// La chiave `anon` e' PUBBLICA per costruzione (sta nel browser di chiunque
// apra la pagina): a proteggere i dati e' la RLS di Supabase, non questa stringa.
// Non scrivere MAI qui la chiave `service_role`.
window.PARCO_CONFIG = {
  SUPA_URL: 'https://sldotadtisgekovgvsqr.supabase.co',
  SUPA_ANON: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNsZG90YWR0aXNnZWtvdmd2c3FyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQxNjMzNDIsImV4cCI6MjA5OTczOTM0Mn0.A6B4nX33wH_DRBVVBCXquR-HNkK88qVPV2o5HKZa-xw',
  // Dopo quanti minuti senza segnale un albero e' MUTO (decisione del 26/11/2026: 24 ore).
  // Stesso valore di config.silenzio_minuti nel database: se uno cambia, cambia anche l'altro.
  SILENZIO_MIN: 1440,
  // Ogni quanti minuti l'app rilegge i dati da sola.
  AGGIORNA_MIN: 5,
  // Dove chiedere il messaggio per una password nuova (pagina del form, gia' esistente).
  LINK_PASSWORD: 'https://vittoriomalcangi.github.io/analisi-albero/nuova-password.html',
  // VISTA 3D del parco, su un'altra piattaforma. Scrivere l'indirizzo fra gli apici,
  // deve cominciare con https://  — finche' e' vuoto il pulsante resta spento.
  LINK_3D: '',
  // Facoltativo: indirizzo della vista 3D di UN albero. {albero} diventa il codice
  // dell'albero (es. P1-12) e {parco} la sigla del parco. Esempio:
  //   'https://piattaforma.esempio.it/parco?albero={albero}'
  // Se resta vuoto, il pulsante della pagina dell'albero apre la vista del parco.
  LINK_3D_ALBERO: ''
};
