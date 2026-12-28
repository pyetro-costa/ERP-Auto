import { ErroNegocio, criarTrava, texto } from './util.js';

const VISITA_ESQUECIDA_MS = 3 * 3600_000;
// O leitor reconhece de novo quem continua parado na frente dele.
const MESMA_ENTRADA_MS = 60_000;

export function criarPortaria({ banco, agora, iso, facial }) {
  const trava = criarTrava(agora);

  function obterCliente(id) {
    const cliente = banco.um('SELECT * FROM clientes WHERE id = ?', id);
    if (!cliente) throw new ErroNegocio('Cliente não encontrado.', { status: 404 });
    return cliente;
  }

  function codigoLivre() {
    for (;;) {
      const [n] = crypto.getRandomValues(new Uint32Array(1));
      const codigo = String(n % 1_000_000).padStart(6, '0');
      if (!banco.um('SELECT id FROM clientes WHERE codigo = ?', codigo)) return codigo;
    }
  }

  const visitaAberta = (clienteId) =>
    banco.um('SELECT * FROM visitas WHERE cliente_id = ? AND saida_em IS NULL', clienteId);

  const visitasAbertas = () => banco.todos(
    `SELECT v.id, v.cliente_id, v.entrada_em, c.nome FROM visitas v JOIN clientes c ON c.id = v.cliente_id
     WHERE v.saida_em IS NULL ORDER BY v.entrada_em`);

  function registrarAcesso(leitor, metodo, cliente, visitaId, liberado, motivo) {
    banco.rodar(
      'INSERT INTO acessos (momento, leitor, metodo, cliente_id, visita_id, liberado, motivo) VALUES (?, ?, ?, ?, ?, ?, ?)',
      iso(), leitor, metodo, cliente?.id ?? null, visitaId, liberado ? 1 : 0, motivo,
    );
    return { liberado, motivo, nome: liberado ? cliente?.nome ?? null : null };
  }

  function entrar(metodo, cliente) {
    const negar = (motivo) => registrarAcesso('entrada', metodo, cliente, null, false, motivo);
    if (!cliente) return negar(metodo === 'facial' ? 'Rosto não cadastrado' : 'Código não encontrado');
    if (cliente.bloqueado) return negar('Cadastro bloqueado');
    const aberta = visitaAberta(cliente.id);
    if (aberta && agora().getTime() - new Date(aberta.entrada_em).getTime() < MESMA_ENTRADA_MS) {
      return registrarAcesso('entrada', metodo, cliente, aberta.id, true, 'Entrada liberada');
    }
    // Se a saída anterior não foi vista, encerra aquela visita e marca para conferência.
    banco.rodar(
      'UPDATE visitas SET saida_em = ?, saida_registrada = 0 WHERE cliente_id = ? AND saida_em IS NULL',
      iso(), cliente.id,
    );
    const { id } = banco.um('INSERT INTO visitas (cliente_id, entrada_em) VALUES (?, ?) RETURNING id', cliente.id, iso());
    return registrarAcesso('entrada', metodo, cliente, id, true, 'Entrada liberada');
  }

  // A saída é sempre liberada. Prender alguém dentro da loja é risco à vida e abuso.
  // O botão não diz quem saiu: só dá para saber quando havia uma única pessoa na loja.
  function sair(metodo, cliente) {
    const abertas = metodo === 'botao' ? visitasAbertas() : [];
    const visita = metodo === 'botao' ? (abertas.length === 1 ? abertas[0] : null) : cliente && visitaAberta(cliente.id);
    if (visita) banco.rodar('UPDATE visitas SET saida_em = ? WHERE id = ?', iso(), visita.id);
    const motivo = visita ? 'Saída registrada'
      : abertas.length ? 'Saída pelo botão, sem saber quem' : 'Saída sem entrada correspondente';
    return registrarAcesso('saida', metodo, cliente, visita?.id ?? null, true, motivo);
  }

  async function enviarAoLeitor(id) {
    await facial.sincronizar(obterCliente(id));
    banco.rodar('UPDATE clientes SET no_leitor = 1 WHERE id = ?', id);
  }

  async function cadastrarFacial(id, consentimento) {
    const cliente = obterCliente(id);
    if (!consentimento) throw new ErroNegocio('Para usar o rosto, a pessoa precisa autorizar.');
    if (!cliente.maior_idade) throw new ErroNegocio('Cadastro do rosto só para maiores de 18 anos.');
    if (!cliente.no_leitor) await enviarAoLeitor(id);
    const facialId = await facial.cadastrar(cliente);
    banco.rodar('UPDATE clientes SET facial_id = ?, consentimento_em = ? WHERE id = ?', facialId, iso(), id);
    return obterCliente(id);
  }

  return {
    trava,
    visitaAberta,
    visitasAbertas,

    /** Fecha visitas longas demais, de quem saiu pelo botão sem ser identificado. */
    encerrarEsquecidas() {
      const limite = new Date(agora().getTime() - VISITA_ESQUECIDA_MS).toISOString();
      banco.rodar('UPDATE visitas SET saida_em = ?, saida_registrada = 0 WHERE saida_em IS NULL AND entrada_em < ?', iso(), limite);
    },
    clientePorCodigo: (codigo) => banco.um('SELECT * FROM clientes WHERE codigo = ?', String(codigo ?? '')),

    /** Chamado pelo leitor da porta. `chave` é a referência facial ou o código digitado; o botão de saída não tem chave. */
    identificar({ leitor, metodo, chave }) {
      if (!['entrada', 'saida'].includes(leitor)) throw new ErroNegocio('Leitor desconhecido.');
      if (!['facial', 'codigo'].includes(metodo) && !(metodo === 'botao' && leitor === 'saida')) throw new ErroNegocio('Forma de identificação desconhecida.');
      const origem = `${leitor}:${metodo}`;
      const travado = leitor === 'entrada' && metodo === 'codigo' && trava.travada(origem);
      const resultado = banco.transacao(() => {
        if (travado) return registrarAcesso(leitor, metodo, null, null, false, 'Muitas tentativas. Espere um minuto');
        const coluna = metodo === 'facial' ? 'facial_id' : 'codigo';
        const cliente = metodo === 'botao' ? undefined : banco.um(`SELECT * FROM clientes WHERE ${coluna} = ?`, String(chave ?? ''));
        return leitor === 'entrada' ? entrar(metodo, cliente) : sair(metodo, cliente);
      });
      if (metodo === 'codigo' && !travado) trava[resultado.liberado ? 'acertou' : 'errou'](origem);
      return resultado;
    },

    listarClientes: () => banco.todos('SELECT * FROM clientes ORDER BY nome'),

    async criarCliente(dados) {
      const nome = texto(dados.nome, 'Nome');
      const telefone = texto(dados.telefone, 'Telefone', { max: 20, obrigatorio: false });
      if (dados.usar_facial && !dados.consentimento) {
        throw new ErroNegocio('Para usar o rosto, a pessoa precisa autorizar. Sem isso, ela entra com o código.');
      }
      if (dados.usar_facial && !dados.maior_idade) {
        throw new ErroNegocio('Cadastro do rosto só para maiores de 18 anos. Quem é menor entra com o código.');
      }
      const { id } = banco.um(
        'INSERT INTO clientes (nome, telefone, maior_idade, codigo, criado_em) VALUES (?, ?, ?, ?, ?) RETURNING id',
        nome, telefone, dados.maior_idade ? 1 : 0, codigoLivre(), iso(),
      );
      // O cadastro vale mesmo com o leitor desligado; o envio é repetido depois.
      await enviarAoLeitor(id).catch(() => {});
      if (!dados.usar_facial) return obterCliente(id);
      try {
        return await cadastrarFacial(id, dados.consentimento);
      } catch (erro) {
        if (!(erro instanceof ErroNegocio)) throw erro;
        return { ...obterCliente(id), aviso: `Cliente salvo, mas o rosto não foi cadastrado. ${erro.message}` };
      }
    },

    cadastrarFacial,

    async sincronizarLeitor() {
      for (const { id } of banco.todos('SELECT id FROM clientes WHERE no_leitor = 0')) await enviarAoLeitor(id);
    },

    bloquear(id, bloqueado) {
      obterCliente(id);
      banco.rodar('UPDATE clientes SET bloqueado = ? WHERE id = ?', bloqueado ? 1 : 0, id);
      return obterCliente(id);
    },

    async removerFacial(id) {
      const cliente = obterCliente(id);
      if (cliente.facial_id) await facial.remover(cliente);
      banco.rodar('UPDATE clientes SET facial_id = NULL, consentimento_em = NULL WHERE id = ?', id);
      return obterCliente(id);
    },
  };
}
