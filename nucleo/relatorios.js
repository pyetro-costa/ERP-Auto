import { ErroNegocio, diaLocal } from './util.js';

export function criarRelatorios({ banco, agora, fuso, portaria }) {
  const SOMA = '(SELECT COALESCE(SUM(preco_centavos * quantidade), 0) FROM venda_itens WHERE venda_id = v.id)';

  /** com_compra, sem_compra, ou conferir quando o sistema não tem como saber. */
  function situacao(visita) {
    if (visita.compras > 0) return 'com_compra';
    if (!visita.saida_em) return 'na_loja';
    const semDono = banco.um(
      `SELECT COUNT(*) AS n FROM vendas WHERE visita_id IS NULL AND status = 'paga' AND concluida_em BETWEEN ? AND ?`,
      visita.entrada_em, visita.saida_em).n;
    return !visita.saida_registrada || semDono ? 'conferir' : 'sem_compra';
  }

  const VISITA = `SELECT v.*, c.nome,
    (SELECT COUNT(*) FROM vendas x WHERE x.visita_id = v.id AND x.status = 'paga') AS compras
    FROM visitas v JOIN clientes c ON c.id = v.cliente_id`;

  const listarVisitas = () => banco.todos(`${VISITA} ORDER BY v.entrada_em DESC, v.id DESC LIMIT 100`)
    .map((v) => ({ ...v, situacao: situacao(v) }));

  const listarVendas = () => banco.todos(
    `SELECT v.id, v.numero, v.status, v.criada_em, v.concluida_em, c.nome AS cliente, ${SOMA} AS total_centavos,
       p.metodo, p.status AS pagamento, p.conferir, n.status AS nota
     FROM vendas v
     LEFT JOIN visitas t ON t.id = v.visita_id LEFT JOIN clientes c ON c.id = t.cliente_id
     LEFT JOIN pagamentos p ON p.rowid = (SELECT MAX(rowid) FROM pagamentos WHERE venda_id = v.id)
     LEFT JOIN notas n ON n.venda_id = v.id
     WHERE v.status <> 'cancelada' OR p.status = 'estornar'
     ORDER BY v.numero DESC LIMIT 100`)
    .map((v) => ({ ...v, itens: banco.todos('SELECT nome, quantidade, preco_centavos FROM venda_itens WHERE venda_id = ? ORDER BY rowid', v.id) }));

  const listarCameras = () => banco.todos(
    `SELECT c.*, (SELECT MAX(momento) FROM camera_eventos WHERE camera_id = c.id AND tipo = 'movimento') AS ultimo_movimento
     FROM cameras c ORDER BY c.id`);

  return {
    listarVisitas,
    listarVendas,
    listarCameras,

    resumo() {
      const hoje = diaLocal(agora(), fuso);
      const desde = new Date(agora().getTime() - 48 * 3600_000).toISOString();
      const pagas = banco.todos(
        `SELECT v.concluida_em, ${SOMA} AS total FROM vendas v WHERE v.status = 'paga' AND v.concluida_em >= ?`, desde)
        .filter((v) => diaLocal(v.concluida_em, fuso) === hoje);
      const faturamento = pagas.reduce((s, v) => s + v.total, 0);
      const mais = banco.todos(
        `SELECT i.nome, i.quantidade, i.preco_centavos * i.quantidade AS valor, v.concluida_em
         FROM venda_itens i JOIN vendas v ON v.id = i.venda_id WHERE v.status = 'paga' AND v.concluida_em >= ?`, desde)
        .filter((i) => diaLocal(i.concluida_em, fuso) === hoje)
        .reduce((m, i) => {
          const atual = m.get(i.nome) ?? { nome: i.nome, quantidade: 0, valor_centavos: 0 };
          atual.quantidade += i.quantidade;
          atual.valor_centavos += i.valor;
          return m.set(i.nome, atual);
        }, new Map());
      const contar = (sql) => banco.um(sql).n;
      return {
        faturamento_centavos: faturamento,
        vendas: pagas.length,
        ticket_centavos: pagas.length ? Math.round(faturamento / pagas.length) : 0,
        mais_vendidos: [...mais.values()].sort((a, b) => b.valor_centavos - a.valor_centavos).slice(0, 5),
        na_loja: portaria.visitasAbertas(),
        estoque_baixo: banco.todos(
          'SELECT id, nome, estoque, estoque_minimo FROM produtos WHERE ativo = 1 AND estoque <= estoque_minimo ORDER BY estoque'),
        notas_pendentes: contar("SELECT COUNT(*) AS n FROM notas WHERE status = 'pendente'"),
        estornos: contar("SELECT COUNT(*) AS n FROM pagamentos WHERE status = 'estornar'"),
        a_conferir: contar("SELECT COUNT(*) AS n FROM pagamentos WHERE conferir = 1 AND status = 'pendente'"),
        cameras_fora: banco.todos('SELECT nome FROM cameras WHERE online = 0').map((c) => c.nome),
        visitas_a_ver: listarVisitas().filter((v) =>
          ['sem_compra', 'conferir'].includes(v.situacao) && diaLocal(v.saida_em, fuso) === hoje).length,
      };
    },

    /** Junta porta, câmeras e caixa em uma linha do tempo só. */
    visita(id) {
      const visita = banco.um(`${VISITA} WHERE v.id = ?`, id);
      if (!visita) throw new ErroNegocio('Visita não encontrada.', { status: 404 });
      const fim = visita.saida_em ?? agora().toISOString();
      const acessos = banco.todos('SELECT momento, metodo, motivo FROM acessos WHERE visita_id = ?', id)
        .map((a) => ({ momento: a.momento, tipo: 'porta', texto: `${a.motivo} (${{ facial: 'rosto', codigo: 'código', botao: 'botão' }[a.metodo]})` }));
      const cameras = banco.todos(
        `SELECT e.momento, c.nome FROM camera_eventos e JOIN cameras c ON c.id = e.camera_id
         WHERE e.tipo = 'movimento' AND e.momento BETWEEN ? AND ?`, visita.entrada_em, fim)
        .map((e) => ({ momento: e.momento, tipo: 'camera', texto: `Movimento na câmera ${e.nome}` }));
      const vendas = banco.todos(
        `SELECT v.numero, v.status, v.criada_em, v.concluida_em, ${SOMA} AS total_centavos FROM vendas v WHERE v.visita_id = ?`, id)
        .flatMap((v) => [
          { momento: v.criada_em, tipo: 'caixa', texto: `Compra ${v.numero} iniciada no totem` },
          ...(v.concluida_em ? [{ momento: v.concluida_em, tipo: 'caixa', texto: `Compra ${v.numero} paga`, valor_centavos: v.total_centavos }] : []),
        ]);
      const outros = banco.um(
        'SELECT COUNT(*) AS n FROM visitas WHERE id <> ? AND entrada_em < ? AND COALESCE(saida_em, ?) > ?',
        id, fim, fim, visita.entrada_em).n;
      return {
        ...visita,
        situacao: situacao(visita),
        // As câmeras não sabem quem é quem: com mais gente na loja, o movimento pode ser de outra pessoa.
        outras_pessoas: outros,
        eventos: [...acessos, ...cameras, ...vendas].sort((a, b) => a.momento.localeCompare(b.momento)),
      };
    },
  };
}
