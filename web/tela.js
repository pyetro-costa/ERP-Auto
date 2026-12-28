import { apiServidor } from './comum.js';
import { montarAdmin } from './admin.js';
import { montarPorta } from './porta.js';
import { montarTotem } from './totem.js';

const el = document.getElementById('tela');
const montar = { '/totem': montarTotem, '/porta': montarPorta, '/admin': montarAdmin }[location.pathname];
const tela = montar(el, apiServidor);

async function abrir() {
  try {
    await tela.atualizar();
  } catch {
    el.textContent = 'Ligando o sistema…';
    setTimeout(abrir, 3000);
  }
}
abrir();
