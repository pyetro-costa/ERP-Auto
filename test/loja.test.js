import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../servidor/banco.js';
import { criarLoja } from '../nucleo/index.js';
import { criarLojaExemplo } from '../nucleo/exemplo.js';
import { criarSimulados } from '../nucleo/simulados.js';

async function preparar() {
  const relogio = { ms: Date.parse('2027-01-10T15:00:00Z') };
  const simulados = criarSimulados();
  const loja = criarLoja({ banco: abrirBanco(':memory:'), equipamentos: simulados, agora: () => new Date(relogio.ms) });
  const agua = loja.estoque.criar({ codigo_barras: '2001', nome: 'Água', preco_centavos: 350 });
  const cerveja = loja.estoque.criar({ codigo_barras: '2002', nome: 'Cerveja', preco_centavos: 600, maior_idade: true });
  loja.estoque.movimentar(agua.id, { tipo: 'entrada', quantidade: 10 });
  const adulto = await loja.portaria.criarCliente({ nome: 'Ana', maior_idade: true, usar_facial: true, consentimento: true });
  const menor = await loja.portaria.criarCliente({ nome: 'Lia' });
  const passar = (leitor, c, metodo = 'codigo') =>
    loja.portaria.identificar({ leitor, metodo, chave: metodo === 'facial' ? c.facial_id : c.codigo });
  const responder = (vendaId, status) =>
    simulados.responder(loja.banco.um("SELECT id FROM pagamentos WHERE venda_id = ? AND status = 'pendente'", vendaId).id, status);
  const saldo = () => loja.banco.um('SELECT estoque FROM produtos WHERE id = ?', agua.id).estoque;
  return { ...loja, loja, relogio, simulados, agua, cerveja, adulto, menor, passar, responder, saldo };
}

test('compra completa: entra pelo rosto, paga, estoque baixa, nota sai e a visita fecha com compra', async () => {
  const t = await preparar();
  assert.equal((await t.passar('entrada', t.adulto, 'facial')).liberado, true);
  const { id, identificada } = t.caixa.abrir();
  assert.equal(identificada, true);
  t.caixa.adicionar(id, '2001');
  t.caixa.adicionar(id, '2001');
  assert.equal((await t.caixa.pagar(id, 'pix')).status, 'aguardando');
  t.responder(id, 'aprovado');
  const venda = await t.caixa.consultar(id);
  assert.equal(venda.status, 'paga');
  assert.equal(venda.total_centavos, 700);
  assert.equal(venda.nota.status, 'autorizada');
  assert.equal(t.saldo(), 8);
  t.relogio.ms += 60_000;
  await t.passar('saida', t.adulto, 'facial');
  assert.equal(t.relatorios.listarVisitas()[0].situacao, 'com_compra');
  assert.equal(t.relatorios.resumo().faturamento_centavos, 700);
});

test('resposta repetida da operadora não baixa estoque duas vezes', async () => {
  const t = await preparar();
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  await t.caixa.pagar(id, 'debito');
  const pg = t.banco.um('SELECT id FROM pagamentos').id;
  t.caixa.aplicarResultado(pg, 'aprovado');
  t.caixa.aplicarResultado(pg, 'aprovado');
  t.caixa.aplicarResultado(pg, 'recusado');
  assert.equal(t.saldo(), 9);
  assert.equal(t.caixa.ver(id).status, 'paga');
});

test('pagamento recusado mantém os itens e permite tentar de novo', async () => {
  const t = await preparar();
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  await t.caixa.pagar(id, 'credito');
  t.responder(id, 'recusado');
  const venda = await t.caixa.consultar(id);
  assert.equal(venda.status, 'aberta');
  assert.equal(venda.itens.length, 1);
  assert.equal(t.saldo(), 10);
  assert.equal((await t.caixa.pagar(id, 'pix')).status, 'aguardando');
});

test('aprovação vence o cancelamento quando a operadora já cobrou', async () => {
  const t = await preparar();
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  await t.caixa.pagar(id, 'pix');
  t.responder(id, 'aprovado');
  assert.equal((await t.caixa.cancelar(id)).status, 'paga');
});

test('dinheiro que chega depois do cancelamento vira estorno a fazer', async () => {
  const t = await preparar();
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  await t.caixa.pagar(id, 'pix');
  const pg = t.banco.um('SELECT id FROM pagamentos').id;
  assert.equal((await t.caixa.cancelar(id)).status, 'cancelada');
  t.caixa.aplicarResultado(pg, 'aprovado');
  assert.equal(t.relatorios.resumo().estornos, 1);
  assert.equal(t.relatorios.listarVendas()[0].pagamento, 'estornar');
  assert.equal(t.saldo(), 10);
});

test('sem resposta da operadora, a compra não é liberada para cobrar de novo', async () => {
  const t = await preparar();
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  const { cancelar } = t.simulados.pagamento;
  t.simulados.pagamento.cobrar = async () => { throw new Error('sem internet'); };
  t.simulados.pagamento.cancelar = async () => { throw new Error('sem internet'); };
  assert.equal((await t.caixa.pagar(id, 'pix')).status, 'aguardando');
  await assert.rejects(t.caixa.pagar(id, 'pix'), { status: 409 });
  t.simulados.pagamento.cancelar = cancelar;
  assert.equal((await t.caixa.cancelarPagamento(id)).status, 'aberta');
});

test('pagamento esquecido vence depois de três minutos', async () => {
  const t = await preparar();
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  await t.caixa.pagar(id, 'pix');
  t.relogio.ms += 4 * 60_000;
  await t.caixa.resolverPendentes();
  const venda = t.caixa.ver(id);
  assert.equal(venda.status, 'aberta');
  assert.equal(venda.pagamento.status, 'expirado');
});

test('SEFAZ fora do ar não segura a venda, e a nota sai depois', async () => {
  const t = await preparar();
  t.simulados.sefazFora = true;
  const { id } = t.caixa.abrir();
  t.caixa.adicionar(id, '2001');
  await t.caixa.pagar(id, 'pix');
  t.responder(id, 'aprovado');
  assert.equal((await t.caixa.consultar(id)).nota.status, 'pendente');
  assert.equal(t.relatorios.resumo().notas_pendentes, 1);
  t.simulados.sefazFora = false;
  await t.caixa.processarNotas();
  assert.equal(t.caixa.ver(id).nota.status, 'autorizada');
});

test('bebida alcoólica exige pessoa identificada e maior de idade', async () => {
  const t = await preparar();
  await t.passar('entrada', t.adulto);
  await t.passar('entrada', t.menor);
  const { id, identificada } = t.caixa.abrir();
  assert.equal(identificada, false, 'com duas pessoas na loja, o sistema não adivinha');
  assert.throws(() => t.caixa.adicionar(id, '2002'), { codigo: 'identificar' });
  t.caixa.identificar(id, t.adulto.codigo);
  t.caixa.adicionar(id, '2002');
  t.caixa.identificar(id, t.menor.codigo);
  assert.throws(() => t.caixa.adicionar(id, '2002'), { codigo: 'menor' });
  await assert.rejects(t.caixa.pagar(id, 'pix'), { codigo: 'menor' });
});

test('porta: bloqueado e desconhecido não entram, mas a saída sempre abre', async () => {
  const t = await preparar();
  await t.passar('entrada', t.menor);
  t.portaria.bloquear(t.menor.id, true);
  assert.equal((await t.passar('saida', t.menor)).liberado, true);
  assert.equal((await t.passar('entrada', t.menor)).liberado, false);
  assert.equal((await t.portaria.identificar({ leitor: 'entrada', metodo: 'facial', chave: 'x' })).liberado, false);
  assert.equal((await t.portaria.identificar({ leitor: 'saida', metodo: 'facial', chave: 'x' })).liberado, true);
});

test('porta: cinco códigos errados travam a digitação por um minuto', async () => {
  const t = await preparar();
  for (let i = 0; i < 5; i++) await t.portaria.identificar({ leitor: 'entrada', metodo: 'codigo', chave: 'errado' });
  assert.equal((await t.passar('entrada', t.adulto)).liberado, false);
  assert.equal((await t.passar('entrada', t.adulto, 'facial')).liberado, true, 'o rosto continua funcionando');
  t.relogio.ms += 61_000;
  assert.equal((await t.passar('entrada', t.menor)).liberado, true);
});

test('visita: sem compra, saída não vista e venda sem dono', async () => {
  const t = await preparar();
  const situacao = () => t.relatorios.listarVisitas().map((v) => v.situacao);
  await t.passar('entrada', t.adulto);
  t.relogio.ms += 60_000;
  await t.passar('saida', t.adulto);
  assert.deepEqual(situacao(), ['sem_compra']);
  t.relogio.ms += 60_000;
  await t.passar('entrada', t.adulto);
  t.relogio.ms += 60_000;
  await t.passar('entrada', t.adulto);
  assert.deepEqual(situacao(), ['na_loja', 'conferir', 'sem_compra']);
});

test('botão de saída: fecha a visita só quando não há dúvida de quem saiu', async () => {
  const t = await preparar();
  const botao = () => t.portaria.identificar({ leitor: 'saida', metodo: 'botao' });
  await t.passar('entrada', t.adulto);
  await t.passar('entrada', t.menor);
  assert.equal((await botao()).liberado, true);
  assert.equal(t.portaria.visitasAbertas().length, 2);
  await t.passar('saida', t.menor);
  await botao();
  assert.equal(t.portaria.visitasAbertas().length, 0);
  await t.passar('entrada', t.adulto);
  t.relogio.ms += 4 * 3600_000;
  t.portaria.encerrarEsquecidas();
  assert.equal(t.relatorios.listarVisitas()[0].situacao, 'conferir');
});

test('facial exige autorização e pode ser apagado', async () => {
  const t = await preparar();
  await assert.rejects(t.portaria.criarCliente({ nome: 'Rui', usar_facial: true }), /autorizar/);
  const semRosto = await t.portaria.removerFacial(t.adulto.id);
  assert.equal(semRosto.facial_id, null);
  assert.equal((await t.passar('entrada', semRosto)).liberado, true);
});

test('estoque: perda, contagem e histórico batem com o saldo', async () => {
  const t = await preparar();
  t.estoque.movimentar(t.agua.id, { tipo: 'perda', quantidade: 3, motivo: 'Vencido' });
  t.estoque.movimentar(t.agua.id, { tipo: 'contagem', quantidade: 5 });
  assert.equal(t.saldo(), 5);
  assert.equal(t.banco.um('SELECT SUM(quantidade) AS s FROM estoque_movimentos WHERE produto_id = ?', t.agua.id).s, 5);
  assert.throws(() => t.estoque.criar({ codigo_barras: '2001', nome: 'Outro', preco_centavos: 1 }), { status: 409 });
});

test('dados de exemplo ficam coerentes', async () => {
  const loja = await criarLojaExemplo({ banco: abrirBanco(':memory:'), simulados: criarSimulados() });
  assert.deepEqual(loja.relatorios.listarVisitas().map((v) => v.situacao),
    ['com_compra', 'sem_compra', 'com_compra', 'com_compra', 'com_compra']);
  assert.equal(loja.portaria.visitasAbertas().length, 0);
});
