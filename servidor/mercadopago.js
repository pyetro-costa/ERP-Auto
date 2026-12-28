import { ErroEquipamento } from '../nucleo/util.js';

const BASE = 'https://api.mercadopago.com';
// Maquininha virtual que o Mercado Pago oferece no ambiente de testes.
export const TERMINAL_VIRTUAL = 'NEWLAND_N950__SBX0000001';

const SITUACAO = { processed: 'aprovado', failed: 'recusado', canceled: 'cancelado', refunded: 'cancelado', expired: 'expirado' };
// "qr" mostra o QR Code do Pix na tela da própria maquininha.
const TIPO = { pix: 'qr', debito: 'debit_card', credito: 'credit_card' };

/**
 * Pix e cartão na maquininha Point, pela API de Orders do Mercado Pago.
 * https://www.mercadopago.com.br/developers/pt/docs/mp-point/payment-processing
 */
export function criarMercadoPago({ token, terminal, base = BASE, avisar = console.error }) {
  async function chamar(metodo, caminho, { corpo, chave, extras = {} } = {}) {
    let resposta;
    try {
      resposta = await fetch(base + caminho, {
        method: metodo,
        headers: {
          authorization: `Bearer ${token}`, 'content-type': 'application/json',
          ...(chave && { 'x-idempotency-key': chave }), ...extras,
        },
        body: corpo && JSON.stringify(corpo),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ErroEquipamento('Sem resposta do Mercado Pago.');
    }
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const codigo = dados.errors?.[0]?.code ?? dados.error ?? '';
      avisar(`Mercado Pago recusou ${metodo} (${resposta.status}) ${codigo}`);
      const erro = new ErroEquipamento(codigo === 'already_queued_order_on_terminal'
        ? 'A maquininha está ocupada com outra cobrança.' : `O Mercado Pago recusou o pedido (${resposta.status}).`);
      // Recusa clara: nada foi criado. Erro 5xx não permite essa certeza.
      erro.definitivo = resposta.status < 500;
      throw erro;
    }
    return dados;
  }

  /** O mesmo pagamento sempre gera o mesmo pedido, então repetir com a mesma chave não cobra de novo. */
  const criar = ({ id, metodo, valor_centavos: valor }, maquininha = terminal || TERMINAL_VIRTUAL) => chamar('POST', '/v1/orders', {
    chave: id,
    corpo: {
      type: 'point',
      external_reference: id,
      expiration_time: 'PT3M',
      transactions: { payments: [{ amount: (valor / 100).toFixed(2) }] },
      config: {
        point: { terminal_id: maquininha, print_on_terminal: 'no_ticket' },
        payment_method: { default_type: TIPO[metodo] },
      },
      description: 'Compra no mini mercado',
    },
  });

  const buscar = (referencia) => chamar('GET', `/v1/orders/${encodeURIComponent(referencia)}`);

  function situacao(pedido) {
    if (pedido.status === 'action_required') {
      // Neste caso o Mercado Pago não atualiza mais o pedido: a resposta está só na maquininha.
      return pedido.transactions?.payments?.[0]?.status_detail === 'waiting_payment' ? 'pendente' : 'conferir';
    }
    return SITUACAO[pedido.status] ?? 'pendente';
  }

  const simular = ({ referencia, metodo }, aprovar) => chamar('POST', `/v1/orders/${encodeURIComponent(referencia)}/events`, {
    corpo: {
      status: aprovar ? 'processed' : 'failed',
      payment_method_type: TIPO[metodo],
      ...({ credito: { payment_method_id: 'visa', installments: 1 }, debito: { payment_method_id: 'debvisa' } }[metodo]),
    },
  });

  return {
    metodos: ['pix', 'debito', 'credito'],
    aviso: `Ambiente de testes do Mercado Pago${terminal ? '' : ', com maquininha virtual'}. Nada é cobrado.`,

    async cobrar(pagamento) {
      const pedido = await criar(pagamento);
      if (!pedido.id) throw new ErroEquipamento('O Mercado Pago respondeu sem o número do pedido.');
      return { referencia: pedido.id };
    },

    async consultar({ referencia }) {
      return { status: referencia ? situacao(await buscar(referencia)) : 'pendente' };
    },

    async cancelar(pagamento) {
      let { referencia } = pagamento;
      if (!referencia) {
        // A resposta da criação se perdeu, mas a maquininha pode ter recebido a cobrança.
        try {
          referencia = (await criar(pagamento)).id;
        } catch (erro) {
          if (erro.definitivo) return { status: 'cancelado' };
          throw erro;
        }
      }
      const antes = situacao(await buscar(referencia));
      if (antes !== 'pendente') return { status: antes };
      await chamar('POST', `/v1/orders/${encodeURIComponent(referencia)}/cancel`, {
        chave: `cancelar-${pagamento.id}`, extras: { 'x-allow-cancelable-status': 'at_terminal' },
      }).catch((erro) => { if (!erro.definitivo) throw erro; });
      // Com o cartão já na maquininha, o cancelamento é só um pedido: vale o que a consulta disser.
      return { status: situacao(await buscar(referencia)) };
    },

    simular,

    /**
     * Garante que o token é de testes antes de usar um aparelho real. O começo do token é igual nos dois
     * ambientes, então a prova é aprovar uma cobrança de mentira na maquininha virtual, o que só o
     * ambiente de testes permite. Nenhum cartão participa.
     */
    async exigirTokenDeTeste() {
      const { id: referencia } = await criar({ id: crypto.randomUUID(), metodo: 'credito', valor_centavos: 500 }, TERMINAL_VIRTUAL);
      await simular({ referencia, metodo: 'credito' }, true);
    },

    async listarMaquininhas() {
      const { data } = await chamar('GET', '/terminals/v1/list');
      return (data?.terminals ?? []).filter((m) => !m.id.endsWith('SBX0000001'));
    },

    /** No modo PDV, a maquininha passa a obedecer ao totem. */
    ligarModoPdv: (id) => chamar('PATCH', '/terminals/v1/setup', { corpo: { terminals: [{ id, operating_mode: 'PDV' }] } }),
  };
}
