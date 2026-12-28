import { prepararBanco } from './esquema.js';
import { criarCaixa } from './caixa.js';
import { juntarPagamentos } from './pagamentos.js';
import { criarEstoque } from './estoque.js';
import { criarPortaria } from './portaria.js';
import { criarRelatorios } from './relatorios.js';
import { ErroNegocio } from './util.js';

export const CAMERAS_PADRAO = ['Entrada', 'Corredor', 'Geladeiras', 'Caixa', 'Lado de fora'];

/** Nome usado quando a configuração não traz outro. */
export const NOME_LOJA = 'Coroados To Go';

/**
 * Monta as regras da loja sobre um banco e um conjunto de equipamentos.
 * Não depende de Node nem de navegador, por isso a demonstração usa este mesmo código.
 */
export function criarLoja({ banco, equipamentos, agora = () => new Date(), nome = NOME_LOJA, fuso = 'America/Sao_Paulo' }) {
  prepararBanco(banco);
  if (!banco.um('SELECT id FROM cameras LIMIT 1')) {
    for (const camera of CAMERAS_PADRAO) banco.rodar('INSERT INTO cameras (nome) VALUES (?)', camera);
  }
  const iso = () => agora().toISOString();
  const pagamento = juntarPagamentos(equipamentos.pagamento);
  const base = { banco, agora, iso, fuso, ...equipamentos, pagamento };
  const estoque = criarEstoque(base);
  const portaria = criarPortaria(base);
  const caixa = criarCaixa({ ...base, estoque, portaria });
  const relatorios = criarRelatorios({ ...base, portaria });
  const cameras = {
    registrar(id, tipo) {
      if (!banco.um('SELECT id FROM cameras WHERE id = ?', id)) throw new ErroNegocio('Câmera não encontrada.', { status: 404 });
      if (!['movimento', 'online', 'offline'].includes(tipo)) throw new ErroNegocio('Evento de câmera desconhecido.');
      banco.transacao(() => {
        banco.rodar('INSERT INTO camera_eventos (camera_id, tipo, momento) VALUES (?, ?, ?)', id, tipo, iso());
        if (tipo === 'offline') banco.rodar('UPDATE cameras SET online = 0 WHERE id = ?', id);
        else banco.rodar('UPDATE cameras SET online = 1, ultimo_sinal = ? WHERE id = ?', iso(), id);
      });
    },
  };
  return { nome, fuso, pagamento, banco, estoque, portaria, caixa, relatorios, cameras };
}
