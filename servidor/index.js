import { mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { abrirBanco } from './banco.js';
import { PASTA_DADOS, lerConfig } from './config.js';
import { criarServidor } from './http.js';
import { criarFacial, criarLeitor, criarServidorLeitor } from './idface.js';
import { criarMercadoPago } from './mercadopago.js';
import { criarPagBank } from './pagbank.js';
import { criarLoja } from '../nucleo/index.js';
import { criarLojaExemplo } from '../nucleo/exemplo.js';
import { criarRotas } from '../nucleo/rotas.js';
import { criarSimulados } from '../nucleo/simulados.js';

const exemplo = process.argv.includes('--exemplo');
const config = lerConfig();
const senhaAdmin = config.senha_admin || randomBytes(4).toString('hex');
const portaReal = !exemplo && Boolean(config.idface_entrada);

const simulados = criarSimulados();
let loja;
if (exemplo) {
  loja = await criarLojaExemplo({ banco: abrirBanco(':memory:'), simulados });
} else {
  mkdirSync(PASTA_DADOS, { recursive: true });
  const leitor = (endereco) => endereco && criarLeitor({ endereco, usuario: config.idface_usuario, senha: config.idface_senha });
  const pagBank = config.pagbank_token && criarPagBank({ token: config.pagbank_token });
  const mercadoPago = config.mercadopago_token && criarMercadoPago({ token: config.mercadopago_token, terminal: config.mercadopago_terminal });
  const equipamentos = {
    fiscal: simulados.fiscal,
    // O que não tiver operadora configurada fica com o simulado, que vem por último.
    pagamento: [...(config.pix_por === 'pagbank' ? [pagBank, mercadoPago] : [mercadoPago, pagBank]), simulados.pagamento].filter(Boolean),
    facial: portaReal ? criarFacial({ entrada: leitor(config.idface_entrada), saida: leitor(config.idface_saida) }) : simulados.facial,
  };
  loja = criarLoja({ banco: abrirBanco(join(PASTA_DADOS, 'loja.db')), equipamentos, nome: config.nome_loja });
}

const tarefas = [
  () => loja.portaria.encerrarEsquecidas(),
  () => loja.caixa.resolverPendentes(),
  () => loja.caixa.processarNotas(),
  () => loja.portaria.sincronizarLeitor(),
];
let cuidando = false;
const manutencao = setInterval(async () => {
  if (cuidando) return;
  cuidando = true;
  // Uma tarefa com problema, como o leitor desligado, não impede as outras.
  for (const tarefa of tarefas) await Promise.resolve().then(tarefa).catch((erro) => console.error(`Pendência: ${erro.message}`));
  cuidando = false;
}, 30_000);

const rotas = criarRotas(loja, simulados, { portaReal });
const servidores = [criarServidor({ tratar: rotas, senhaAdmin })];
servidores[0].listen(config.porta_http, '127.0.0.1', () => {
  console.log(`Sistema no ar: http://127.0.0.1:${config.porta_http}`);
  for (const { metodo, aviso } of loja.pagamento.descricao()) console.log(`Pagamento por ${metodo}: ${aviso}`);
  console.log(`Porta: ${portaReal ? `leitor em ${config.idface_entrada}` : 'simulada'}`);
  console.log('Nota fiscal e câmeras: simuladas. Não use para vender.');
  if (!config.senha_admin) console.log(`Senha da administração (muda a cada início): ${senhaAdmin}`);
});
if (portaReal) {
  if (!config.idface_chave) throw new Error('Falta ligar o leitor a este computador. Rode: npm run instalar');
  servidores.push(criarServidorLeitor({ portaria: loja.portaria, chave: config.idface_chave }).listen(config.porta_leitor, '0.0.0.0'));
}
for (const servidor of servidores) {
  servidor.on('error', (erro) => {
    console.error(erro.code === 'EADDRINUSE' ? `A porta de rede ${erro.port} está em uso. O sistema já está aberto, ou outro programa a usa: rode instalar.bat para escolher outra.` : erro);
    // 2 avisa ao manter.bat que abrir de novo não resolve.
    process.exit(erro.code === 'EADDRINUSE' ? 2 : 1);
  });
}

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, async () => {
    clearInterval(manutencao);
    await Promise.all(servidores.map((s) => new Promise((ok) => { s.close(ok); s.closeAllConnections(); })));
    loja.banco.fechar();
    process.exit(0);
  });
}
