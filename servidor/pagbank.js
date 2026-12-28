import { ErroEquipamento } from '../nucleo/util.js';

// Só o ambiente de testes. A produção depende da homologação do PagBank e da nota fiscal de verdade.
const BASE = 'https://sandbox.api.pagseguro.com';

const SITUACAO = { PAID: 'aprovado', DECLINED: 'recusado', CANCELED: 'cancelado' };

/**
 * Pix pela API de Pedidos do PagBank.
 * https://developer.pagbank.com.br/reference/criar-pedido-com-qr-code-pix-v2
 */
export function criarPagBank({ token, base = BASE, avisar = console.error }) {
  async function chamar(metodo, caminho, corpo) {
    let resposta;
    try {
      resposta = await fetch(base + caminho, {
        method: metodo,
        headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' },
        body: corpo && JSON.stringify(corpo),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ErroEquipamento('Sem resposta do PagBank.');
    }
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const motivos = (dados.error_messages ?? []).map((e) => [e.code, e.parameter_name, e.description].filter(Boolean).join(' ')).join('; ');
      avisar(`PagBank recusou ${metodo} ${caminho.split('/')[1]}: ${resposta.status} ${motivos}`);
      throw new ErroEquipamento(`O PagBank recusou o pedido (${resposta.status}).`);
    }
    return dados;
  }

  const cobrancaDe = (pedido) => {
    const cobranca = pedido.charges?.[0];
    if (!cobranca) throw new ErroEquipamento('O PagBank respondeu sem a cobrança.');
    return cobranca;
  };
  const buscar = async (referencia) => cobrancaDe(await chamar('GET', `/orders/${encodeURIComponent(referencia)}`));
  const situacao = (cobranca) => SITUACAO[cobranca.status] ?? 'pendente';

  return {
    metodos: ['pix'],
    aviso: 'Ambiente de testes do PagBank. Não pague com dinheiro de verdade.',

    async cobrar({ id, valor_centavos: valor, itens, expira_em: expira }) {
      const pedido = await chamar('POST', '/orders', {
        reference_id: id,
        // Comprador de exemplo da documentação. Falta definir com o PagBank o que enviar em uma venda anônima.
        customer: { name: 'Cliente de teste', email: 'cliente@example.com', tax_id: '12345678909' },
        items: itens.map((i) => ({ reference_id: String(i.produto_id), name: i.nome.slice(0, 100), quantity: i.quantidade, unit_amount: i.preco_centavos })),
        charges: [{
          reference_id: id,
          description: 'Compra no mini mercado',
          amount: { value: valor, currency: 'BRL' },
          payment_method: { type: 'PIX', pix: { expiration_date: expira } },
        }],
      });
      const copiaCola = cobrancaDe(pedido).qr_code?.text;
      if (!pedido.id || !copiaCola) throw new ErroEquipamento('O PagBank respondeu sem o código Pix.');
      return { referencia: pedido.id, copia_cola: copiaCola };
    },

    async consultar({ referencia }) {
      // Sem referência, o código nunca chegou ao totem, então ninguém teve como pagar.
      return { status: referencia ? situacao(await buscar(referencia)) : 'pendente' };
    },

    async cancelar({ referencia }) {
      if (!referencia) return { status: 'cancelado' };
      const cobranca = await buscar(referencia);
      // Cancelar uma cobrança já paga devolveria o dinheiro, por isso só cancela a que ainda espera.
      if (situacao(cobranca) !== 'pendente') return { status: situacao(cobranca) };
      // A documentação não garante cancelar Pix em espera. Se não der, o código vence sozinho
      // e o caixa segue vigiando se alguém pagou.
      await chamar('POST', `/charges/${encodeURIComponent(cobranca.id)}/cancel`, { amount: { value: cobranca.amount.value } }).catch(() => {});
      return { status: 'cancelado' };
    },
  };
}
