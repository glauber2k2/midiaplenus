// Avisa como terminou o envio em segundo plano e descarta o que foi cancelado. Não guarda nem intercepta páginas.
import { limparCancelados } from './segundo-plano.js';

addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));

const aoTerminar = (titulo) => (e) => e.waitUntil(Promise.all([
  titulo && e.updateUI({ title: titulo }),
  registration.backgroundFetch.getIds().then((ids) => limparCancelados({ ativos: ids.filter((id) => id !== e.registration.id) })),
]));
addEventListener('backgroundfetchsuccess', aoTerminar('Vídeos enviados'));
addEventListener('backgroundfetchfail', aoTerminar('O envio parou. Toque para continuar.'));
addEventListener('backgroundfetchabort', aoTerminar(''));
addEventListener('backgroundfetchclick', (e) => e.waitUntil(clients.openWindow('/')));
