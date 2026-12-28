import { mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { abrirBanco } from './banco.js';
import { criarServidor } from './http.js';
import { criarLoja } from '../nucleo/index.js';
import { criarLojaExemplo } from '../nucleo/exemplo.js';
import { criarRotas } from '../nucleo/rotas.js';
import { criarSimulados } from '../nucleo/simulados.js';

const exemplo = process.argv.includes('--exemplo');
const porta = Number(process.env.PORTA ?? 3000);
const endereco = process.env.ENDERECO ?? '127.0.0.1';
const senhaAdmin = process.env.SENHA_ADMIN || randomBytes(4).toString('hex');

const simulados = criarSimulados();
let loja;
if (exemplo) {
  loja = await criarLojaExemplo({ banco: abrirBanco(':memory:'), simulados });
} else {
  mkdirSync('dados', { recursive: true });
  loja = criarLoja({ banco: abrirBanco('dados/loja.db'), equipamentos: simulados, nome: process.env.NOME_LOJA, fuso: process.env.FUSO });
}

const manutencao = setInterval(async () => {
  try {
    loja.portaria.encerrarEsquecidas();
    await loja.caixa.resolverPendentes();
    await loja.caixa.processarNotas();
  } catch (erro) {
    console.error('Falha na rotina de pendências:', erro);
  }
}, 30_000);

const servidor = criarServidor({ tratar: criarRotas(loja, simulados), senhaAdmin });
servidor.listen(porta, endereco, () => {
  console.log(`Sistema no ar: http://localhost:${porta}`);
  console.log('Pagamento, nota fiscal, porta e câmeras estão SIMULADOS. Não use para vender.');
  if (!process.env.SENHA_ADMIN) console.log(`Senha da administração (muda a cada início): ${senhaAdmin}`);
});

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    clearInterval(manutencao);
    servidor.close(() => { loja.banco.fechar(); process.exit(0); });
    servidor.closeAllConnections();
  });
}
