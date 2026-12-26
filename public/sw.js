// Só avisa como terminou o envio em segundo plano. Não guarda nem intercepta páginas.
addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));
addEventListener('backgroundfetchsuccess', (e) => e.waitUntil(e.updateUI({ title: 'Vídeos enviados' })));
addEventListener('backgroundfetchfail', (e) => e.waitUntil(e.updateUI({ title: 'O envio parou. Toque para continuar.' })));
addEventListener('backgroundfetchclick', (e) => e.waitUntil(clients.openWindow('/')));
