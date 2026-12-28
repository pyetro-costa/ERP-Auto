// Equipamentos e serviços de mentira. Cada um tem os mesmos métodos que o de verdade precisará ter,
// então trocar por um modelo real não mexe nas regras da loja.
export function criarSimulados() {
  const cobrancas = new Map();
  let faces = 0;
  const simulados = {
    sefazFora: false,
    responder(id, status) {
      if (cobrancas.get(id) === 'pendente') cobrancas.set(id, status);
    },
    pagamento: {
      metodos: ['pix', 'debito', 'credito'],
      aviso: 'Pagamento simulado, nada é cobrado.',
      simular: async ({ id }, aprovar) => simulados.responder(id, aprovar ? 'aprovado' : 'recusado'),
      async cobrar({ id, metodo }) {
        cobrancas.set(id, 'pendente');
        return { referencia: id, copia_cola: metodo === 'pix' ? `PIX-SIMULADO-${id.slice(0, 8)}` : null };
      },
      consultar: async ({ id }) => ({ status: cobrancas.get(id) ?? 'pendente' }),
      async cancelar({ id }) {
        if (cobrancas.get(id) !== 'aprovado') cobrancas.set(id, 'cancelado');
        return { status: cobrancas.get(id) };
      },
    },
    fiscal: {
      async emitir({ venda }) {
        if (simulados.sefazFora) throw new Error('SEFAZ fora do ar (simulado)');
        return { chave: `SEM-VALOR-FISCAL-${String(venda.numero).padStart(6, '0')}` };
      },
    },
    facial: {
      sincronizar: async () => {},
      cadastrar: async ({ id }) => `rosto-${id}-${++faces}`,
      remover: async () => {},
    },
  };
  return simulados;
}
