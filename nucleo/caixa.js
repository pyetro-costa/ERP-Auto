import { ErroNegocio, inteiro } from './util.js';

const VALIDADE_PAGAMENTO_MS = 3 * 60_000;
const COMPRA_ESQUECIDA_MS = 60 * 60_000;
// Depois de cancelado, um Pix ainda pode ser pago por quem já leu o código.
const VIGIAR_CANCELADO_MS = 30 * 60_000;

export function criarCaixa({ banco, agora, iso, estoque, portaria, pagamento, fiscal }) {
  function obter(id) {
    const venda = banco.um('SELECT * FROM vendas WHERE id = ?', id);
    if (!venda) throw new ErroNegocio('Compra não encontrada.', { status: 404 });
    return venda;
  }

  function exigirAberta(id) {
    const venda = obter(id);
    if (venda.status !== 'aberta') {
      throw new ErroNegocio('Esta compra não pode mais ser alterada.', { status: 409, codigo: 'fechada' });
    }
    return venda;
  }

  const itens = (id) => banco.todos(
    `SELECT i.produto_id, i.nome, i.preco_centavos, i.quantidade, p.maior_idade
     FROM venda_itens i JOIN produtos p ON p.id = i.produto_id WHERE i.venda_id = ? ORDER BY i.rowid`, id);
  const total = (id) => banco.um(
    'SELECT COALESCE(SUM(preco_centavos * quantidade), 0) AS total FROM venda_itens WHERE venda_id = ?', id).total;
  const pendente = (id) => banco.um("SELECT * FROM pagamentos WHERE venda_id = ? AND status = 'pendente'", id);

  /** O que o totem mostra. Não leva nome nem outro dado do cliente. */
  function ver(id) {
    const venda = obter(id);
    return {
      id: venda.id,
      numero: venda.numero,
      status: venda.status,
      identificada: venda.visita_id !== null,
      itens: itens(id),
      total_centavos: total(id),
      pagamento: banco.um(
        'SELECT metodo, status, copia_cola, conferir FROM pagamentos WHERE venda_id = ? ORDER BY criado_em DESC, rowid DESC LIMIT 1', id) ?? null,
      nota: banco.um('SELECT status, chave FROM notas WHERE venda_id = ?', id) ?? null,
    };
  }

  function exigirMaiorDeIdade(venda) {
    const cliente = venda.visita_id && banco.um(
      'SELECT c.maior_idade FROM visitas v JOIN clientes c ON c.id = v.cliente_id WHERE v.id = ?', venda.visita_id);
    if (!cliente) {
      throw new ErroNegocio('Produto para maiores de 18 anos. Digite seu código de acesso.', { status: 409, codigo: 'identificar' });
    }
    if (!cliente.maior_idade) {
      throw new ErroNegocio('Produto só para maiores de 18 anos com idade confirmada no cadastro.', { status: 403, codigo: 'menor' });
    }
  }

  /** Aplica a resposta da operadora. Pode chegar repetida ou atrasada sem cobrar nem baixar estoque duas vezes. */
  function aplicarResultado(pagamentoId, resultado) {
    banco.transacao(() => {
      const pg = banco.um('SELECT * FROM pagamentos WHERE id = ?', pagamentoId);
      if (!pg) throw new ErroNegocio('Pagamento não encontrado.', { status: 404 });
      if (resultado === 'pendente' || ['aprovado', 'estornar'].includes(pg.status)) return;
      if (resultado === 'conferir') {
        banco.rodar("UPDATE pagamentos SET conferir = 1 WHERE id = ? AND status = 'pendente'", pg.id);
        return;
      }
      const mudar = (status) => banco.rodar('UPDATE pagamentos SET status = ?, conferir = 0 WHERE id = ?', status, pg.id);
      if (pg.status !== 'pendente') {
        if (resultado === 'aprovado') mudar('estornar');
        return;
      }
      mudar(resultado);
      if (resultado !== 'aprovado') {
        banco.rodar("UPDATE vendas SET status = 'aberta' WHERE id = ?", pg.venda_id);
        return;
      }
      banco.rodar("UPDATE vendas SET status = 'paga', concluida_em = ? WHERE id = ?", iso(), pg.venda_id);
      // Estoque pode ficar negativo: o produto já está na mão do cliente, então o saldo é que estava errado.
      for (const item of itens(pg.venda_id)) {
        estoque.lancar(item.produto_id, 'venda', -item.quantidade, { vendaId: pg.venda_id });
      }
      banco.rodar("INSERT INTO notas (venda_id, status) VALUES (?, 'pendente')", pg.venda_id);
    });
  }

  let emitindo = null;
  /** Emite as notas que faltam. Falha da SEFAZ não segura a venda: a nota fica na fila. */
  function processarNotas() {
    emitindo ??= (async () => {
      for (const { venda_id: id } of banco.todos("SELECT venda_id FROM notas WHERE status = 'pendente'")) {
        try {
          const { chave } = await fiscal.emitir({ venda: obter(id), itens: itens(id), total_centavos: total(id) });
          banco.rodar(
            "UPDATE notas SET status = 'autorizada', chave = ?, erro = NULL, tentativas = tentativas + 1 WHERE venda_id = ?", chave, id);
        } catch (erro) {
          banco.rodar('UPDATE notas SET erro = ?, tentativas = tentativas + 1 WHERE venda_id = ?', erro.message, id);
        }
      }
    })().finally(() => { emitindo = null; });
    return emitindo;
  }

  async function encerrarPagamento(pg, motivo) {
    // A operadora dá a palavra final: se já aprovou, a compra é concluída.
    const { status } = await pagamento.cancelar(pg);
    // "pendente" aqui é cancelamento ainda não confirmado: a compra continua travada.
    aplicarResultado(pg.id, ['aprovado', 'pendente', 'conferir'].includes(status) ? status : motivo);
    if (status === 'aprovado') await processarNotas();
  }

  return {
    ver,
    aplicarResultado,
    processarNotas,

    abrir() {
      const id = crypto.randomUUID();
      banco.transacao(() => {
        // Com uma só pessoa na loja, a compra é dela. Com mais de uma, o totem pede o código.
        const visitas = portaria.visitasAbertas();
        banco.rodar(
          `INSERT INTO vendas (id, numero, visita_id, status, criada_em)
           VALUES (?, (SELECT COALESCE(MAX(numero), 0) + 1 FROM vendas), ?, 'aberta', ?)`,
          id, visitas.length === 1 ? visitas[0].id : null, iso());
      });
      return ver(id);
    },

    identificar(id, codigo) {
      const venda = exigirAberta(id);
      if (portaria.trava.travada('totem')) throw new ErroNegocio('Muitas tentativas. Espere um minuto.', { status: 429 });
      const cliente = portaria.clientePorCodigo(codigo);
      const visita = cliente && portaria.visitaAberta(cliente.id);
      if (!visita) {
        portaria.trava.errou('totem');
        throw new ErroNegocio('Código não encontrado entre as pessoas que estão na loja.', { status: 404 });
      }
      portaria.trava.acertou('totem');
      banco.rodar('UPDATE vendas SET visita_id = ? WHERE id = ?', visita.id, venda.id);
      return ver(id);
    },

    adicionar(id, codigoBarras) {
      const venda = exigirAberta(id);
      const produto = banco.um('SELECT * FROM produtos WHERE codigo_barras = ? AND ativo = 1', String(codigoBarras ?? '').trim());
      if (!produto) throw new ErroNegocio('Produto não encontrado. Confira o código.', { status: 404, codigo: 'produto' });
      if (produto.maior_idade) exigirMaiorDeIdade(venda);
      banco.rodar(
        `INSERT INTO venda_itens (venda_id, produto_id, nome, preco_centavos, quantidade) VALUES (?, ?, ?, ?, 1)
         ON CONFLICT (venda_id, produto_id) DO UPDATE SET quantidade = quantidade + 1`,
        id, produto.id, produto.nome, produto.preco_centavos);
      return ver(id);
    },

    mudarQuantidade(id, produtoId, quantidade) {
      exigirAberta(id);
      inteiro(quantidade, 'Quantidade', { max: 99 });
      if (quantidade === 0) banco.rodar('DELETE FROM venda_itens WHERE venda_id = ? AND produto_id = ?', id, produtoId);
      else banco.rodar('UPDATE venda_itens SET quantidade = ? WHERE venda_id = ? AND produto_id = ?', quantidade, id, produtoId);
      return ver(id);
    },

    async pagar(id, metodo) {
      if (!pagamento.metodos.includes(metodo)) throw new ErroNegocio('Esta forma de pagamento não está disponível.');
      const pagamentoId = crypto.randomUUID();
      const valor = banco.transacao(() => {
        const venda = exigirAberta(id);
        const lista = itens(id);
        if (!lista.length) throw new ErroNegocio('Passe pelo menos um produto.');
        if (lista.some((i) => i.maior_idade)) exigirMaiorDeIdade(venda);
        const soma = total(id);
        banco.rodar(
          "INSERT INTO pagamentos (id, venda_id, metodo, valor_centavos, status, criado_em) VALUES (?, ?, ?, ?, 'pendente', ?)",
          pagamentoId, id, metodo, soma, iso());
        banco.rodar("UPDATE vendas SET status = 'aguardando' WHERE id = ?", id);
        return soma;
      });
      try {
        const { referencia, copia_cola: copiaCola = null } = await pagamento.cobrar({
          id: pagamentoId, metodo, valor_centavos: valor, itens: itens(id),
          expira_em: new Date(agora().getTime() + VALIDADE_PAGAMENTO_MS).toISOString(),
        });
        banco.rodar('UPDATE pagamentos SET copia_cola = ?, referencia = ? WHERE id = ?', copiaCola, referencia, pagamentoId);
      } catch {
        // Sem resposta não quer dizer sem cobrança. Só libera a compra depois de cancelar na operadora;
        // se nem isso funcionar, o pagamento segue pendente e a consulta seguinte resolve.
        await encerrarPagamento({ id: pagamentoId, metodo, valor_centavos: valor, referencia: null }, 'erro').catch(() => {});
      }
      return ver(id);
    },

    async consultar(id) {
      const pg = pendente(id);
      if (pg) {
        const { status } = await pagamento.consultar(pg);
        aplicarResultado(pg.id, status);
        const idade = agora().getTime() - new Date(pg.criado_em).getTime();
        if (status === 'pendente' && idade > VALIDADE_PAGAMENTO_MS) await encerrarPagamento(pg, 'expirado');
        if (status === 'aprovado') await processarNotas();
      }
      return ver(id);
    },

    async cancelarPagamento(id) {
      const pg = pendente(id);
      if (pg) await encerrarPagamento(pg, 'cancelado');
      return ver(id);
    },

    async cancelar(id) {
      const pg = pendente(id);
      if (pg) await encerrarPagamento(pg, 'cancelado');
      if (obter(id).status === 'aberta') banco.rodar("UPDATE vendas SET status = 'cancelada' WHERE id = ?", id);
      return ver(id);
    },

    /** O dono olhou a maquininha e diz o que aconteceu. */
    async conferirPagamento(id, aprovado) {
      const pg = pendente(id);
      if (!pg?.conferir) throw new ErroNegocio('Este pagamento não precisa mais de conferência.', { status: 409 });
      aplicarResultado(pg.id, aprovado ? 'aprovado' : 'recusado');
      if (aprovado) await processarNotas();
      else banco.rodar("UPDATE vendas SET status = 'cancelada' WHERE id = ? AND status = 'aberta'", id);
      return ver(id);
    },

    /** Resolve pagamentos que ficaram pendentes porque o totem desligou no meio da compra. */
    async resolverPendentes() {
      for (const { venda_id: id } of banco.todos("SELECT venda_id FROM pagamentos WHERE status = 'pendente'")) {
        await this.consultar(id).catch(() => {});
      }
      banco.rodar("UPDATE vendas SET status = 'cancelada' WHERE status = 'aberta' AND criada_em < ?",
        new Date(agora().getTime() - COMPRA_ESQUECIDA_MS).toISOString());
      const desde = new Date(agora().getTime() - VIGIAR_CANCELADO_MS).toISOString();
      for (const pg of banco.todos(
        "SELECT * FROM pagamentos WHERE status IN ('cancelado', 'expirado') AND referencia IS NOT NULL AND criado_em >= ?", desde)) {
        const { status } = await pagamento.consultar(pg).catch(() => ({ status: 'pendente' }));
        if (status === 'aprovado') aplicarResultado(pg.id, 'aprovado');
      }
    },
  };
}
