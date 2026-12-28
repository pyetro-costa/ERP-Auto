// Apoio aos arquivos .bat: sai com 0 se o sistema está no ar. --esperar tenta por 30 segundos; --url mostra o endereço.
import { lerConfig } from './config.js';
import { sistemaNoAr } from './rede.js';

const { porta_http: porta } = lerConfig();
if (process.argv.includes('--url')) {
  console.log(`http://127.0.0.1:${porta}`);
} else {
  const fim = Date.now() + (process.argv.includes('--esperar') ? 30_000 : 0);
  let noAr = await sistemaNoAr(porta);
  while (!noAr && Date.now() < fim) {
    await new Promise((ok) => setTimeout(ok, 500));
    noAr = await sistemaNoAr(porta);
  }
  process.exitCode = noAr ? 0 : 1;
}
