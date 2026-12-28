import { criarLoja } from './index.js';

// Prefixo 2 é reservado para uso interno da loja, então estes códigos não são de produtos reais.
function ean(n) {
  const base = `200${String(n).padStart(9, '0')}`;
  const soma = [...base].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (soma % 10)) % 10);
}

const PRODUTOS = [
  ['Água mineral 500 ml', 350, 120, 48, 12], ['Refrigerante lata 350 ml', 600, 290, 36, 12],
  ['Suco de laranja 1 L', 1290, 750, 9, 4], ['Leite integral 1 L', 690, 470, 24, 8],
  ['Café torrado 500 g', 2490, 1780, 7, 4], ['Pão de forma', 990, 610, 5, 5],
  ['Arroz branco 1 kg', 790, 520, 14, 5], ['Macarrão 500 g', 490, 280, 18, 5],
  ['Chocolate ao leite 80 g', 850, 480, 22, 8], ['Batata frita 90 g', 1090, 620, 3, 6],
  ['Papel higiênico 4 un.', 890, 540, 11, 4], ['Cerveja lata 350 ml', 590, 330, 40, 12, 1],
];

/** Loja com dados inventados, como se já estivesse aberta há algumas horas. */
export async function criarLojaExemplo({ banco, simulados }) {
  let atraso = 5 * 3600_000;
  const agora = () => new Date(Date.now() - atraso);
  const loja = criarLoja({ banco, equipamentos: simulados, agora });
  const { estoque, portaria, caixa, cameras } = loja;
  const minutos = (n) => { atraso -= n * 60_000; };

  PRODUTOS.forEach(([nome, preco, custo, saldo, minimo, adulto], i) => {
    const p = estoque.criar({ codigo_barras: ean(i + 1), nome, preco_centavos: preco, custo_centavos: custo, estoque_minimo: minimo, maior_idade: adulto });
    estoque.movimentar(p.id, { tipo: 'entrada', quantidade: saldo, motivo: 'Estoque inicial' });
  });
  const pessoas = [];
  for (const [nome, maior, rosto] of [['Ana Ribeiro', 1, 1], ['Caio Mendes', 1, 1], ['Lia Duarte', 0, 0], ['Rui Tavares', 1, 0]]) {
    pessoas.push(await portaria.criarCliente({ nome, maior_idade: maior, usar_facial: rosto, consentimento: rosto }));
  }
  const passar = (leitor, c) => portaria.identificar({ leitor, metodo: c.facial_id ? 'facial' : 'codigo', chave: c.facial_id ?? c.codigo });

  async function visita(cliente, produtos, metodo) {
    cameras.registrar(1, 'movimento');
    await passar('entrada', cliente);
    minutos(2);
    cameras.registrar(2, 'movimento');
    minutos(1);
    cameras.registrar(3, 'movimento');
    if (produtos.length) {
      minutos(2);
      cameras.registrar(4, 'movimento');
      const { id } = caixa.abrir();
      for (const n of produtos) caixa.adicionar(id, ean(n));
      await caixa.pagar(id, metodo);
      minutos(1);
      simulados.responder(banco.um("SELECT id FROM pagamentos WHERE venda_id = ? AND status = 'pendente'", id).id, 'aprovado');
      await caixa.consultar(id);
    }
    minutos(1);
    await passar('saida', cliente);
    minutos(25);
  }
  await visita(pessoas[0], [4, 4, 5, 6], 'pix');
  await visita(pessoas[2], [2, 9], 'debito');
  await visita(pessoas[1], [12, 12, 12, 10], 'credito');
  await visita(pessoas[3], [], null);
  await visita(pessoas[0], [7, 8, 11], 'pix');
  atraso = 0;
  return loja;
}
