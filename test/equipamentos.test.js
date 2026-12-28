import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { abrirBanco } from '../servidor/banco.js';
import { criarFacial, criarLeitor, criarServidorLeitor } from '../servidor/idface.js';
import { criarMercadoPago } from '../servidor/mercadopago.js';
import { criarPagBank } from '../servidor/pagbank.js';
import { criarLoja } from '../nucleo/index.js';
import { criarSimulados } from '../nucleo/simulados.js';

// Servidores de mentira, escritos a partir da documentação dos fabricantes. Provam que as peças
// se encaixam, não que os aparelhos e o PagBank respondem exatamente assim.
async function escutar(t, tratar) {
  const servidor = createServer(async (req, res) => {
    let corpo = '';
    for await (const parte of req) corpo += parte;
    const url = new URL(req.url, 'http://x');
    const [status, resposta] = tratar({ metodo: req.method, rota: url.pathname, consulta: url.searchParams, corpo, cabecalhos: req.headers });
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(resposta === undefined ? '' : JSON.stringify(resposta));
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  t.after(() => { servidor.close(); servidor.closeAllConnections(); });
  return `http://127.0.0.1:${servidor.address().port}`;
}

async function pagBankDeMentira(t) {
  const estado = { pedidos: new Map(), cancelamentos: 0, cancelaPendente: true };
  const base = await escutar(t, ({ metodo, rota, corpo, cabecalhos }) => {
    if (cabecalhos.authorization !== 'Bearer ficha') return [401, { error_messages: [{ code: '40001' }] }];
    if (metodo === 'POST' && rota === '/orders') {
      const c = JSON.parse(corpo);
      const id = `ORDE_${estado.pedidos.size + 1}`;
      estado.pedidos.set(id, { id, recebido: c, charges: [{ ...c.charges[0], id: `CHAR_${id}`, status: 'WAITING', qr_code: { text: `000201-${id}` } }] });
      return [201, estado.pedidos.get(id)];
    }
    if (metodo === 'GET') return estado.pedidos.has(rota.split('/')[2]) ? [200, estado.pedidos.get(rota.split('/')[2])] : [404, {}];
    estado.cancelamentos++;
    if (!estado.cancelaPendente) return [400, {}];
    [...estado.pedidos.values()].map((p) => p.charges[0]).find((c) => c.id === rota.split('/')[2]).status = 'CANCELED';
    return [201, {}];
  });
  const mudar = (status) => { [...estado.pedidos.values()].at(-1).charges[0].status = status; };
  return { estado, mudar, pagamento: criarPagBank({ token: 'ficha', base, avisar() {} }) };
}

function lojaCom(equipamentos) {
  const relogio = { ms: Date.parse('2027-01-10T15:00:00Z') };
  const loja = criarLoja({ banco: abrirBanco(':memory:'), equipamentos: { ...criarSimulados(), ...equipamentos }, agora: () => new Date(relogio.ms) });
  loja.estoque.criar({ codigo_barras: '2001', nome: 'Água', preco_centavos: 350 });
  const comprar = async (metodo = 'pix') => {
    const { id } = loja.caixa.abrir();
    loja.caixa.adicionar(id, '2001');
    return loja.caixa.pagar(id, metodo);
  };
  return { loja, relogio, comprar };
}

test('PagBank: cria o Pix com o valor certo e conclui quando ele é pago', async (t) => {
  const pb = await pagBankDeMentira(t);
  const { loja, comprar } = lojaCom({ pagamento: pb.pagamento });
  const venda = await comprar();
  assert.equal(venda.pagamento.copia_cola, '000201-ORDE_1');
  const { charges: [c], items } = pb.estado.pedidos.get('ORDE_1').recebido;
  assert.deepEqual([c.amount, c.payment_method.type, items[0].unit_amount], [{ value: 350, currency: 'BRL' }, 'PIX', 350]);
  assert.equal(c.payment_method.pix.expiration_date, '2027-01-10T15:03:00.000Z');
  assert.equal((await loja.caixa.consultar(venda.id)).status, 'aguardando');
  pb.mudar('PAID');
  assert.equal((await loja.caixa.consultar(venda.id)).status, 'paga');
  await assert.rejects(loja.caixa.pagar(loja.caixa.abrir().id, 'credito'), /não está disponível/);
});

test('PagBank: desistir de um Pix já pago conclui a venda, sem devolver o dinheiro', async (t) => {
  const pb = await pagBankDeMentira(t);
  const { loja, comprar } = lojaCom({ pagamento: pb.pagamento });
  const { id } = await comprar();
  pb.mudar('PAID');
  assert.equal((await loja.caixa.cancelarPagamento(id)).status, 'paga');
  assert.equal(pb.estado.cancelamentos, 0);
});

test('PagBank: Pix pago depois do cancelamento aparece para devolver', async (t) => {
  const pb = await pagBankDeMentira(t);
  pb.estado.cancelaPendente = false;
  const { loja, comprar } = lojaCom({ pagamento: pb.pagamento });
  const { id } = await comprar();
  assert.equal((await loja.caixa.cancelar(id)).status, 'cancelada');
  pb.mudar('PAID');
  await loja.caixa.resolverPendentes();
  assert.equal(loja.relatorios.resumo().estornos, 1);
});

test('PagBank: token errado devolve a compra para o cliente tentar de novo', async (t) => {
  const pb = await pagBankDeMentira(t);
  const url = await escutar(t, () => [401, {}]);
  const { comprar } = lojaCom({ pagamento: criarPagBank({ token: 'x', base: url, avisar() {} }) });
  const venda = await comprar();
  assert.deepEqual([venda.status, venda.pagamento.status], ['aberta', 'erro']);
  assert.equal(pb.estado.pedidos.size, 0);
});

async function mercadoPagoDeMentira(t) {
  const estado = { pedidos: new Map(), cobrancas: 0, falhar: 0, naMaquininha: false, producao: false, modo: 'STANDALONE' };
  const base = await escutar(t, ({ metodo, rota, corpo, cabecalhos }) => {
    const [, , , id, acao] = rota.split('/');
    if (rota === '/terminals/v1/list') {
      return [200, { data: { terminals: ['SBX0000001', 'N950NCB1'].map((n) => ({ id: `NEWLAND_N950__${n}`, operating_mode: estado.modo })) } }];
    }
    if (metodo === 'PATCH') { estado.modo = JSON.parse(corpo).terminals[0].operating_mode; return [200, {}]; }
    if (acao === 'events' && estado.producao) return [403, {}];
    if (metodo === 'POST' && rota === '/v1/orders') {
      const chave = cabecalhos['x-idempotency-key'];
      if (!estado.pedidos.has(`ORD${chave}`)) {
        estado.cobrancas++;
        estado.pedidos.set(`ORD${chave}`, { id: `ORD${chave}`, status: 'created', recebido: JSON.parse(corpo) });
      }
      return estado.falhar-- > 0 ? [500, {}] : [201, estado.pedidos.get(`ORD${chave}`)];
    }
    const pedido = estado.pedidos.get(id);
    if (acao === 'cancel') {
      if (estado.naMaquininha) return [202, pedido];
      pedido.status = 'canceled';
    }
    if (acao === 'events') { pedido.status = JSON.parse(corpo).status; return [204]; }
    return [200, pedido];
  });
  const mudar = (dados) => Object.assign([...estado.pedidos.values()].at(-1), dados);
  return { estado, mudar, pagamento: [criarMercadoPago({ token: 'x', base, avisar() {} }), criarSimulados().pagamento] };
}

test('Mercado Pago: cobra o cartão na maquininha, e o Pix aparece nela', async (t) => {
  const mp = await mercadoPagoDeMentira(t);
  const { loja, comprar } = lojaCom({ pagamento: mp.pagamento });
  const { id } = await comprar('debito');
  const { recebido } = [...mp.estado.pedidos.values()][0];
  assert.deepEqual([recebido.type, recebido.transactions.payments[0].amount, recebido.config.payment_method.default_type], ['point', '3.50', 'debit_card']);
  await loja.pagamento.simular(loja.banco.um('SELECT * FROM pagamentos'), true);
  assert.equal((await loja.caixa.consultar(id)).status, 'paga');
  const pix = await comprar('pix');
  assert.equal(pix.pagamento.copia_cola, null);
  assert.equal([...mp.estado.pedidos.values()][1].recebido.config.payment_method.default_type, 'qr');
});

test('Mercado Pago: só aceita maquininha real com token de testes comprovado', async (t) => {
  const mp = await mercadoPagoDeMentira(t);
  const [point] = mp.pagamento;
  await point.exigirTokenDeTeste();
  assert.match([...mp.estado.pedidos.values()][0].recebido.config.point.terminal_id, /SBX0000001$/, 'a prova não toca no aparelho');
  const maquininhas = await point.listarMaquininhas();
  assert.deepEqual(maquininhas.map((m) => m.id), ['NEWLAND_N950__N950NCB1']);
  await point.ligarModoPdv(maquininhas[0].id);
  assert.equal(mp.estado.modo, 'PDV');
  mp.estado.producao = true;
  await assert.rejects(point.exigirTokenDeTeste(), /recusou/);
});

test('cada forma de pagamento fica com a primeira operadora que a aceita', async (t) => {
  const [pb, mp] = [await pagBankDeMentira(t), await mercadoPagoDeMentira(t)];
  const { loja, comprar } = lojaCom({ pagamento: [pb.pagamento, ...mp.pagamento] });
  assert.equal((await comprar('pix')).pagamento.copia_cola, '000201-ORDE_1');
  await comprar('credito');
  assert.equal(mp.estado.cobrancas, 1);
  assert.deepEqual(loja.pagamento.metodos, ['pix', 'debito', 'credito']);
});

test('Mercado Pago: com o cartão na maquininha, a compra só é liberada quando o cancelamento se confirma', async (t) => {
  const mp = await mercadoPagoDeMentira(t);
  const { loja, comprar } = lojaCom({ pagamento: mp.pagamento });
  const { id } = await comprar('credito');
  mp.estado.naMaquininha = true;
  mp.mudar({ status: 'at_terminal' });
  assert.equal((await loja.caixa.cancelarPagamento(id)).status, 'aguardando');
  mp.mudar({ status: 'canceled' });
  assert.equal((await loja.caixa.consultar(id)).status, 'aberta');
});

test('Mercado Pago: resposta perdida na criação não deixa cobrança solta', async (t) => {
  const mp = await mercadoPagoDeMentira(t);
  const { comprar } = lojaCom({ pagamento: mp.pagamento });
  mp.estado.falhar = 1;
  const venda = await comprar('credito');
  assert.deepEqual([venda.status, venda.pagamento.status], ['aberta', 'erro']);
  assert.equal(mp.estado.cobrancas, 1);
  assert.equal([...mp.estado.pedidos.values()][0].status, 'canceled');
});

test('Mercado Pago: resultado que só a maquininha sabe espera o dono conferir', async (t) => {
  const mp = await mercadoPagoDeMentira(t);
  const { loja, relogio, comprar } = lojaCom({ pagamento: mp.pagamento });
  const { id } = await comprar('credito');
  mp.mudar({ status: 'action_required', transactions: { payments: [{ status_detail: 'check_on_terminal' }] } });
  assert.equal((await loja.caixa.consultar(id)).pagamento.conferir, 1);
  relogio.ms += 10 * 60_000;
  await loja.caixa.resolverPendentes();
  assert.equal(loja.relatorios.resumo().a_conferir, 1);
  assert.equal((await loja.caixa.conferirPagamento(id, true)).status, 'paga');
  await assert.rejects(loja.caixa.conferirPagamento(id, true), { status: 409 });
  assert.equal(loja.relatorios.resumo().a_conferir, 0);
});

async function leitorDeMentira(t, { recusar = [] } = {}) {
  const estado = { chamadas: [], sessao: 0, rostos: new Set(), ligado: true };
  const endereco = await escutar(t, ({ rota, consulta, corpo }) => {
    if (!estado.ligado) return [500, {}];
    if (rota === '/login.fcgi') {
      return JSON.parse(corpo).password === 'certa' ? [200, { session: `s${++estado.sessao}` }] : [401, {}];
    }
    if (consulta.get('session') !== `s${estado.sessao}`) return [401, {}];
    const dados = rota === '/user_set_image.fcgi' ? corpo : JSON.parse(corpo);
    estado.chamadas.push([rota.slice(1, -5), dados, consulta]);
    if (recusar.some((r) => JSON.stringify(dados).includes(r))) return [400, { error: 'parâmetro desconhecido' }];
    if (rota === '/remote_enroll.fcgi') { estado.rostos.add(dados.user_id); return [200, { success: true, user_id: dados.user_id, user_image: 'Zm90bw==' }]; }
    if (rota === '/user_destroy_image.fcgi') { estado.rostos.delete(dados.user_id); return [200]; }
    return [200, { changes: 1 }];
  });
  return { estado, leitor: criarLeitor({ endereco, usuario: 'admin', senha: 'certa' }) };
}

async function avisar(base, caminho, corpo, tipo = 'application/x-www-form-urlencoded') {
  const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': tipo }, body: corpo });
  const texto = await r.text();
  return { status: r.status, corpo: texto ? JSON.parse(texto) : null };
}

test('iDFace: cadastra código e rosto, copia para a saída e apaga dos dois', async (t) => {
  const [entrada, saida] = [await leitorDeMentira(t), await leitorDeMentira(t)];
  const { loja } = lojaCom({ facial: criarFacial({ entrada: entrada.leitor, saida: saida.leitor }) });
  const ana = await loja.portaria.criarCliente({ nome: 'Ana', maior_idade: true, usar_facial: true, consentimento: true });
  assert.equal(ana.facial_id, `idface-${ana.id}`);
  const pin = saida.estado.chamadas.find(([r, d]) => r === 'create_objects' && d.object === 'pins')[1];
  assert.deepEqual(pin.values, [{ user_id: ana.id, value: ana.codigo }]);
  const copia = saida.estado.chamadas.find(([r]) => r === 'user_set_image');
  assert.deepEqual([copia[1], copia[2].get('user_id')], ['foto', String(ana.id)]);
  await loja.portaria.removerFacial(ana.id);
  assert.equal(entrada.estado.rostos.size, 0);
  entrada.estado.sessao++; // sessão vencida no leitor
  await loja.portaria.cadastrarFacial(ana.id, true);
  assert.equal(entrada.estado.rostos.size, 1);
});

test('iDFace: leitor desligado não impede o cadastro, e o código vai depois', async (t) => {
  const { leitor, estado } = await leitorDeMentira(t);
  estado.ligado = false;
  const { loja } = lojaCom({ facial: criarFacial({ entrada: leitor }) });
  const ana = await loja.portaria.criarCliente({ nome: 'Ana', maior_idade: true, usar_facial: true, consentimento: true });
  assert.match(ana.aviso, /rosto não foi cadastrado/);
  assert.equal(ana.no_leitor, 0);
  estado.ligado = true;
  await loja.portaria.sincronizarLeitor();
  assert.equal(loja.portaria.listarClientes()[0].no_leitor, 1);
});

test('iDFace: decide a entrada, ignora repetição e registra a saída pelo botão', async (t) => {
  const { leitor } = await leitorDeMentira(t);
  const { loja, relogio } = lojaCom({ facial: criarFacial({ entrada: leitor }) });
  const servidor = criarServidorLeitor({ portaria: loja.portaria, chave: 'segredo' });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  t.after(() => { servidor.close(); servidor.closeAllConnections(); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const ana = await loja.portaria.criarCliente({ nome: 'Ana', maior_idade: true, usar_facial: true, consentimento: true });
  const rosto = `device_id=1&event=3&user_id=${ana.id}&portal_id=1`;

  assert.equal((await avisar(base, '/errado/entrada/new_user_identified.fcgi', rosto)).status, 404);
  assert.equal(loja.portaria.visitasAbertas().length, 0);
  assert.deepEqual((await avisar(base, '/segredo/entrada/session_is_valid.fcgi', '')).corpo, { session_is_valid: true });

  const { corpo: { result } } = await avisar(base, '/segredo/entrada/new_user_identified.fcgi', rosto);
  assert.equal(result.event, 7);
  assert.deepEqual(result.actions, [{ action: 'sec_box', parameters: 'id=65793, reason=1' }]);
  relogio.ms += 5000;
  await avisar(base, '/segredo/entrada/new_user_identified.fcgi', rosto);
  assert.equal(loja.relatorios.listarVisitas().length, 1, 'a mesma pessoa parada não vira duas visitas');

  const estranho = (await avisar(base, '/segredo/entrada/new_user_identified.fcgi', 'user_id=0&event=3')).corpo.result;
  assert.deepEqual([estranho.event, estranho.actions], [6, []]);

  relogio.ms += 120_000;
  await avisar(base, '/segredo/entrada/new_rex_log.fcgi', JSON.stringify({ device_id: 1, rex_log: { event: 11 } }), 'application/json');
  assert.equal(loja.portaria.visitasAbertas().length, 0);
  assert.equal((await avisar(base, '/segredo/entrada/new_pin.fcgi', `pin=${ana.codigo}`)).corpo.result.event, 7);
});

test('iDFace: a configuração segue quando o modelo não conhece um ajuste', async (t) => {
  const { leitor, estado } = await leitorDeMentira(t, { recusar: ['local_identification'] });
  const passos = await leitor.configurar('http://10.0.0.5:3001/segredo/entrada');
  assert.deepEqual(passos.filter((p) => !p.ok).map((p) => p.nome), ['Reconhecer o rosto no próprio leitor']);
  assert.equal(estado.chamadas[0][1].values[0].ip, 'http://10.0.0.5:3001/segredo/entrada');
  assert.equal(await leitor.enderecoLocal(), '127.0.0.1');
  await assert.rejects(criarLeitor({ endereco: '127.0.0.1:1', usuario: 'a', senha: 'b' }).configurar('x'), /não respondeu/);
});
