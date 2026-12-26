// Mostra o link da equipe: npm run link https://endereco-da-pagina [novo]
import { gravarSegredos, lerSegredos, novaChave } from './segredos.mjs';

const args = process.argv.slice(2);
const endereco = args.find((a) => URL.canParse(a));
const segredos = lerSegredos();
if (!endereco) { console.error('Informe o endereço da página. Exemplo: npm run link https://upload-plenus.exemplo.workers.dev'); process.exit(1); }
if (!segredos.CHAVE_LINK) { console.error('Rode antes: npm run autorizar'); process.exit(1); }
if (args.includes('novo')) {
  segredos.CHAVE_LINK = novaChave();
  gravarSegredos(segredos);
  console.log('\nLink novo criado. Ele só passa a valer, e o antigo só deixa de funcionar, depois de: npm run publicar');
}
console.log(`\nLink da equipe:\n${new URL('/', endereco).href}#${segredos.CHAVE_LINK}\n`);
