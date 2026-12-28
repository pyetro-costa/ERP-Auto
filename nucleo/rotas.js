import { ErroNegocio } from './util.js';

/** Recebe { metodo, caminho, corpo, admin } e devolve { status, corpo }. Serve ao servidor e à demonstração. */
export function criarRotas(loja, simulados, { pagamentoReal = false, portaReal = false, avisoPagamento = '' } = {}) {
  const { caixa, estoque, portaria, relatorios, cameras, banco } = loja;
  const movimento = (nome) => {
    const camera = banco.um('SELECT id FROM cameras WHERE nome = ? AND online = 1', nome);
    if (camera) cameras.registrar(camera.id, 'movimento');
  };

  const rotas = [
    ['GET', '/api/config', () => ({
      nome: loja.nome,
      teste: true,
      metodos: loja.metodos,
      pagamento_simulado: !pagamentoReal,
      porta_simulada: !portaReal,
      aviso_pagamento: avisoPagamento,
    })],

    ['POST', '/api/vendas', () => { movimento('Caixa'); return caixa.abrir(); }],
    ['GET', '/api/vendas/:id', (p) => caixa.ver(p.id)],
    ['DELETE', '/api/vendas/:id', (p) => caixa.cancelar(p.id)],
    ['POST', '/api/vendas/:id/itens', (p, c) => caixa.adicionar(p.id, c.codigo)],
    ['PUT', '/api/vendas/:id/itens/:produto', (p, c) => caixa.mudarQuantidade(p.id, Number(p.produto), c.quantidade)],
    ['POST', '/api/vendas/:id/identificar', (p, c) => caixa.identificar(p.id, c.codigo)],
    ['POST', '/api/vendas/:id/pagamento', (p, c) => caixa.pagar(p.id, c.metodo)],
    ['GET', '/api/vendas/:id/pagamento', (p) => caixa.consultar(p.id)],
    ['DELETE', '/api/vendas/:id/pagamento', (p) => caixa.cancelarPagamento(p.id)],

    ['GET', '/api/admin/resumo', () => relatorios.resumo()],
    ['GET', '/api/admin/produtos', () => estoque.listar()],
    ['POST', '/api/admin/produtos', (p, c) => estoque.criar(c)],
    ['PUT', '/api/admin/produtos/:id', (p, c) => estoque.alterar(Number(p.id), c)],
    ['POST', '/api/admin/produtos/:id/estoque', (p, c) => estoque.movimentar(Number(p.id), c)],
    ['GET', '/api/admin/clientes', () => portaria.listarClientes()],
    ['POST', '/api/admin/clientes', (p, c) => portaria.criarCliente(c)],
    ['PUT', '/api/admin/clientes/:id', (p, c) => portaria.bloquear(Number(p.id), c.bloqueado)],
    ['POST', '/api/admin/clientes/:id/facial', (p, c) => portaria.cadastrarFacial(Number(p.id), c.consentimento)],
    ['DELETE', '/api/admin/clientes/:id/facial', (p) => portaria.removerFacial(Number(p.id))],
    ['GET', '/api/admin/vendas', () => relatorios.listarVendas()],
    ['POST', '/api/admin/notas', async () => { await caixa.processarNotas(); return relatorios.resumo(); }],
    ['GET', '/api/admin/visitas', () => relatorios.listarVisitas()],
    ['GET', '/api/admin/visitas/:id', (p) => relatorios.visita(Number(p.id))],
    ['GET', '/api/admin/cameras', () => relatorios.listarCameras()],
  ];

  // Fazem o papel do leitor facial, da maquininha e das câmeras enquanto eles não existem.
  if (!portaReal) {
    rotas.push(
      ['GET', '/api/simulador/porta', () => ({
        clientes: portaria.listarClientes().map(({ id, nome, facial_id, codigo, bloqueado }) => ({ id, nome, facial_id, codigo, bloqueado })),
        na_loja: portaria.visitasAbertas().map((v) => v.cliente_id),
      })],
      ['POST', '/api/simulador/porta', async (p, c) => {
        if (c.leitor === 'entrada') movimento('Lado de fora');
        const resultado = await portaria.identificar(c);
        if (resultado.liberado) movimento('Entrada');
        if (resultado.liberado && c.leitor === 'entrada') movimento('Corredor');
        return resultado;
      }],
    );
  }
  if (!pagamentoReal) {
    rotas.push(
      ['POST', '/api/simulador/pagamento', async (p, c) => {
        const pg = banco.um("SELECT id FROM pagamentos WHERE venda_id = ? AND status = 'pendente'", String(c.venda));
        if (pg) simulados.responder(pg.id, c.aprovar ? 'aprovado' : 'recusado');
        return caixa.consultar(String(c.venda));
      }],
    );
  }
  rotas.push(
    ['GET', '/api/simulador/produtos', () => estoque.listar().filter((x) => x.ativo)
      .map(({ codigo_barras, nome, preco_centavos, maior_idade }) => ({ codigo_barras, nome, preco_centavos, maior_idade }))],
    ['POST', '/api/simulador/camera', (p, c) => { cameras.registrar(c.id, c.tipo); return relatorios.listarCameras(); }],
    ['POST', '/api/simulador/sefaz', async (p, c) => {
      simulados.sefazFora = Boolean(c.fora);
      if (!simulados.sefazFora) await caixa.processarNotas();
      return { fora: simulados.sefazFora };
    }],
    ['GET', '/api/simulador/sefaz', () => ({ fora: simulados.sefazFora })],
  );

  const compiladas = rotas.map(([metodo, modelo, acao]) => ({
    metodo, acao, admin: modelo.startsWith('/api/admin/'),
    padrao: new RegExp(`^${modelo.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`),
  }));

  return async function tratar({ metodo, caminho, corpo, admin = false }) {
    for (const rota of compiladas) {
      const achou = rota.metodo === metodo && rota.padrao.exec(caminho);
      if (!achou) continue;
      if (rota.admin && !admin) return { status: 401, corpo: { erro: 'Entre com a senha da administração.', codigo: 'login' } };
      try {
        return { status: 200, corpo: await rota.acao(achou.groups ?? {}, corpo ?? {}) };
      } catch (erro) {
        if (!(erro instanceof ErroNegocio)) throw erro;
        return { status: erro.status, corpo: { erro: erro.message, codigo: erro.codigo } };
      }
    }
    return { status: 404, corpo: { erro: 'Endereço não encontrado.', codigo: 'rota' } };
  };
}
