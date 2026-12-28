import { ErroNegocio, inteiro, texto } from './util.js';

export function criarEstoque({ banco, iso }) {
  function obter(id) {
    const produto = banco.um('SELECT * FROM produtos WHERE id = ?', id);
    if (!produto) throw new ErroNegocio('Produto não encontrado.', { status: 404 });
    return produto;
  }

  function validar(dados) {
    const codigo = texto(dados.codigo_barras, 'Código de barras', { max: 14 });
    if (!/^\d{3,14}$/.test(codigo)) throw new ErroNegocio('Código de barras: use só números.');
    const ncm = texto(dados.ncm, 'NCM', { max: 8, obrigatorio: false });
    if (ncm && !/^\d{8}$/.test(ncm)) throw new ErroNegocio('NCM: são 8 números.');
    return [
      codigo,
      texto(dados.nome, 'Nome'),
      inteiro(dados.preco_centavos, 'Preço', { min: 1 }),
      inteiro(dados.custo_centavos ?? 0, 'Custo'),
      inteiro(dados.estoque_minimo ?? 0, 'Estoque mínimo'),
      dados.maior_idade ? 1 : 0,
      ncm,
      dados.ativo === false ? 0 : 1,
    ];
  }

  function recusarRepetido(codigo, id = 0) {
    if (banco.um('SELECT id FROM produtos WHERE codigo_barras = ? AND id <> ?', codigo, id)) {
      throw new ErroNegocio('Já existe um produto com esse código de barras.', { status: 409 });
    }
  }

  /** Precisa rodar dentro de uma transação: saldo e histórico andam juntos. */
  function lancar(produtoId, tipo, quantidade, { vendaId = null, motivo = '' } = {}) {
    banco.rodar('UPDATE produtos SET estoque = estoque + ? WHERE id = ?', quantidade, produtoId);
    banco.rodar(
      'INSERT INTO estoque_movimentos (produto_id, tipo, quantidade, venda_id, motivo, criado_em) VALUES (?, ?, ?, ?, ?, ?)',
      produtoId, tipo, quantidade, vendaId, motivo, iso(),
    );
  }

  return {
    lancar,
    listar: () => banco.todos('SELECT * FROM produtos ORDER BY ativo DESC, nome'),
    criar(dados) {
      const valores = validar(dados);
      recusarRepetido(valores[0]);
      const { id } = banco.um(
        `INSERT INTO produtos (codigo_barras, nome, preco_centavos, custo_centavos, estoque_minimo, maior_idade, ncm, ativo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        ...valores,
      );
      return obter(id);
    },
    alterar(id, dados) {
      const valores = validar(dados);
      obter(id);
      recusarRepetido(valores[0], id);
      banco.rodar(
        `UPDATE produtos SET codigo_barras = ?, nome = ?, preco_centavos = ?, custo_centavos = ?,
         estoque_minimo = ?, maior_idade = ?, ncm = ?, ativo = ? WHERE id = ?`,
        ...valores, id,
      );
      return obter(id);
    },
    /** entrada soma, perda desconta, contagem ajusta o saldo para o que foi contado na prateleira. */
    movimentar(id, { tipo, quantidade, motivo }) {
      if (!['entrada', 'perda', 'contagem'].includes(tipo)) throw new ErroNegocio('Escolha entrada, perda ou contagem.');
      inteiro(quantidade, 'Quantidade', { min: tipo === 'contagem' ? 0 : 1 });
      const nota = texto(motivo, 'Motivo', { obrigatorio: false });
      return banco.transacao(() => {
        const produto = obter(id);
        const variacao = { entrada: quantidade, perda: -quantidade, contagem: quantidade - produto.estoque }[tipo];
        lancar(id, tipo, variacao, { motivo: nota });
        return obter(id);
      });
    },
  };
}
