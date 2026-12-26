// Porta de entrada do endereço midiaplenus.pages.dev: usa o mesmo servidor de src/index.js.
import worker from '../../src/index.js';

export const onRequest = ({ request, env }) => worker.fetch(request, env);
