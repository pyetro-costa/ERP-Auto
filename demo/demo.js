import { abrirBancoNavegador } from './banco.js';
import { criarLojaExemplo } from '../nucleo/exemplo.js';
import { criarRotas } from '../nucleo/rotas.js';
import { criarSimulados } from '../nucleo/simulados.js';
import { criarApi } from '../web/comum.js';
import { montarAdmin } from '../web/admin.js';
import { montarPorta } from '../web/porta.js';
import { montarTotem } from '../web/totem.js';

const montar = { porta: montarPorta, totem: montarTotem, admin: montarAdmin };
const carregando = document.getElementById('carregando');

try {
  const simulados = criarSimulados();
  const banco = abrirBancoNavegador(await globalThis.initSqlJs());
  const tratar = criarRotas(await criarLojaExemplo({ banco, simulados }), simulados);
  const api = criarApi((metodo, caminho, corpo) => tratar({ metodo, caminho, corpo, admin: true }));
  const telas = Object.fromEntries(Object.entries(montar).map(([nome, m]) => [nome, m(document.getElementById(`tela-${nome}`), api)]));

  const abrir = async () => {
    const nome = location.hash.slice(1) in telas ? location.hash.slice(1) : 'porta';
    for (const outra of Object.keys(telas)) {
      document.getElementById(`tela-${outra}`).hidden = outra !== nome;
      document.querySelector(`.passos a[href="#${outra}"]`).toggleAttribute('aria-current', outra === nome);
    }
    await telas[nome].atualizar();
    window.scrollTo(0, 0);
  };
  addEventListener('hashchange', abrir);
  await abrir();
  carregando.remove();
} catch (erro) {
  console.error(erro);
  carregando.textContent = 'A demonstração não abriu. Recarregue a página.';
}
