import { dinheiro, html, ligar, qrCode, teclado, teclar } from './comum.js';

const PARADO_MS = 90_000;
const AVISO_MS = 20_000;
// Um pouco mais que a validade da cobrança. Depois disso o sistema resolve sozinho e o totem fica livre.
const PAGAMENTO_MAX_MS = 4 * 60_000;
const METODOS = { pix: 'Pix', debito: 'Cartão de débito', credito: 'Cartão de crédito' };

export function montarTotem(el, api) {
  let config = { nome: '', pagamentos: [] };
  let prateleira = [];
  let venda = null;
  let tela = 'inicio';
  let aviso = '';
  let digitado = '';
  let codigoEsperando = null;
  let ultimoToque = Date.now();
  let restante = 0;
  let voltaEm = 0;
  let consultando = false;
  let pagandoDesde = 0;
  const forma = () => config.pagamentos.find((p) => p.metodo === venda.pagamento?.metodo) ?? {};

  const telas = {
    inicio: () => html`
      <section class="t-inicio">
        <div>
          <h1>Passe o primeiro produto no leitor</h1>
          <p>Ou toque no botão para começar. Aceitamos ${config.pagamentos.length > 1 ? 'Pix e cartão' : 'Pix'}.</p>
          <button class="principal" data-acao="comecar">Começar a compra</button>
        </div>
      </section>`,

    compra: () => html`
      <section class="t-compra">
        <div class="t-lista">
          <h1>Sua compra</h1>
          ${venda.itens.length ? html`<ul>${venda.itens.map((i) => html`
            <li>
              <span class="t-nome">${i.nome}<small>${dinheiro(i.preco_centavos)} cada</small></span>
              <span class="t-qtd">
                <button data-acao="mudar" data-id="${i.produto_id}" data-q="${i.quantidade - 1}" aria-label="Tirar um ${i.nome}">−</button>
                <b>${i.quantidade}</b>
                <button data-acao="mudar" data-id="${i.produto_id}" data-q="${i.quantidade + 1}" aria-label="Mais um ${i.nome}">+</button>
              </span>
              <strong>${dinheiro(i.preco_centavos * i.quantidade)}</strong>
            </li>`)}</ul>` : html`<p class="vazio">Passe os produtos no leitor, um de cada vez.</p>`}
        </div>
        <aside class="t-total">
          <p>Total</p>
          <output>${dinheiro(venda.total_centavos)}</output>
          <div class="t-pagar">${config.pagamentos.map(({ metodo: m }) => html`
            <button class="principal" data-acao="pagar" data-metodo="${m}" ${venda.itens.length ? '' : 'disabled'}>${METODOS[m]}</button>`)}</div>
          <button class="secundario" data-acao="digitar">Digitar código de barras</button>
          <button class="secundario" data-acao="cancelar">Cancelar compra</button>
        </aside>
      </section>`,

    digitar: () => html`
      <section class="t-foco">
        <h1>Digite o código de barras</h1>
        ${teclado(digitado, 13, 'tecla')}
        <div class="linha"><button class="secundario" data-acao="voltar">Voltar</button>
        <button class="principal" data-acao="confirmarProduto" ${digitado ? '' : 'disabled'}>Adicionar</button></div>
      </section>`,

    identificar: () => html`
      <section class="t-foco">
        <h1>Digite seu código de acesso</h1>
        <p>${codigoEsperando ? 'Este produto é só para maiores de 18 anos.' : 'Assim a compra fica no seu nome.'}
          São os 6 números do seu cadastro.</p>
        ${teclado(digitado, 6, 'tecla')}
        <div class="linha"><button class="secundario" data-acao="voltar">Voltar</button>
        <button class="principal" data-acao="confirmarCliente" ${digitado.length === 6 ? '' : 'disabled'}>Confirmar</button></div>
      </section>`,

    pagamento: () => html`
      <section class="t-foco">
        <h1>${venda.pagamento?.metodo !== 'pix' ? 'Aproxime ou insira o cartão na maquininha'
          : venda.pagamento.copia_cola ? 'Abra o app do banco e leia o código' : 'Abra o app do banco e leia o código na maquininha'}</h1>
        <output>${dinheiro(venda.total_centavos)}</output>
        ${venda.pagamento?.metodo === 'pix' ? html`${venda.pagamento.copia_cola ? qrCode(venda.pagamento.copia_cola) : ''}` : ''}
        ${forma().aviso ? html`<p>${forma().aviso}</p>` : ''}
        <p>Esperando o pagamento…</p>
        ${forma().simulavel ? html`<div class="simular"><p>Simulação: faça o papel da operadora</p><div class="linha">
          <button data-acao="simular" data-aprovar="1">Aprovar pagamento</button><button data-acao="simular">Recusar</button></div></div>` : ''}
        <button class="secundario" data-acao="desistir">Voltar e trocar a forma</button>
      </section>`,

    conferir: () => html`
      <section class="t-foco">
        <h1>Não conseguimos confirmar o pagamento</h1>
        <p>Se a maquininha ou o app do banco mostrou "aprovado", está tudo certo e você pode levar a compra ${venda.numero}. Se mostrou outra coisa, chame o responsável pela loja.</p>
        <button class="principal" data-acao="inicio">Entendi</button>
      </section>`,

    pronto: () => html`
      <section class="t-foco t-pronto">
        <h1>Pagamento aprovado. Boa semana!</h1>
        <output>${dinheiro(venda.total_centavos)}</output>
        <p>Compra ${venda.numero}. ${venda.nota?.status === 'autorizada'
          ? `Nota fiscal emitida${config.teste ? ' (simulada, sem valor fiscal)' : ''}.` : 'Sua nota fiscal será emitida em instantes.'}</p>
        <button class="principal" data-acao="inicio">Concluir</button>
      </section>`,
  };

  function desenhar() {
    el.innerHTML = html`
      <div class="totem">
        <header><b>${config.nome}</b>${venda && ['compra', 'digitar'].includes(tela) && !venda.identificada
          ? html`<button data-acao="pedirCliente">Informar meu código</button>` : ''}</header>
        ${aviso ? html`<p class="aviso" role="alert">${aviso}</p>` : ''}
        ${restante ? html`<div class="aviso" role="alert">Ainda está aí? A compra será cancelada em ${restante} segundos.
          <button data-acao="continuar">Continuar comprando</button></div>` : ''}
        ${telas[tela]()}
        ${config.teste && ['inicio', 'compra'].includes(tela) ? html`
          <div class="prateleira"><p>Simulação: toque na etiqueta para passar o produto no leitor</p>
            <div>${prateleira.map((p) => html`<button class="etiqueta" data-acao="passar" data-codigo="${p.codigo_barras}">
              <span>${p.nome}</span><b>${dinheiro(p.preco_centavos)}</b>${p.maior_idade ? html`<i>18+</i>` : ''}</button>`)}</div></div>` : ''}
      </div>`;
  }

  function ir(nova, mensagem = '') {
    tela = nova;
    aviso = mensagem;
    digitado = '';
    desenhar();
  }

  function receber(nova) {
    venda = nova;
    if (venda.status === 'paga') { voltaEm = Date.now() + 15_000; return ir('pronto'); }
    if (venda.status === 'aguardando') {
      if (venda.pagamento?.conferir) { voltaEm = Date.now() + 30_000; return ir('conferir'); }
      if (tela !== 'pagamento') { pagandoDesde = Date.now(); ir('pagamento'); }
      return undefined;
    }
    if (venda.status === 'cancelada') return reiniciar();
    const falha = { recusado: 'Pagamento não aprovado. Tente outra forma.', expirado: 'O tempo para pagar acabou. Tente de novo.',
      erro: 'Não conseguimos falar com a operadora. Tente de novo.' }[venda.pagamento?.status];
    ir('compra', tela === 'pagamento' || venda.pagamento?.status === 'erro' ? falha : '');
  }

  function reiniciar() {
    venda = null;
    restante = 0;
    codigoEsperando = null;
    ir('inicio');
  }

  // Um produto de cada vez: leituras muito rápidas esperam a anterior terminar.
  let fila = Promise.resolve();
  function passar(codigo) {
    const vez = fila.then(() => adicionar(codigo));
    fila = vez.catch(() => {});
    return vez;
  }

  async function adicionar(codigo) {
    if (!['inicio', 'compra', 'digitar'].includes(tela)) return;
    venda ??= await api('POST', '/api/vendas');
    try {
      receber(await api('POST', `/api/vendas/${venda.id}/itens`, { codigo }));
    } catch (erro) {
      if (erro.codigo !== 'identificar') { ir('compra', erro.message); return; }
      codigoEsperando = codigo;
      ir('identificar');
    }
  }

  const rota = (fim = '') => `/api/vendas/${venda.id}${fim}`;
  ligar(el, {
    comecar: async () => { venda = await api('POST', '/api/vendas'); ir('compra'); },
    passar: (b) => passar(b.dataset.codigo),
    mudar: async (b) => receber(await api('PUT', rota(`/itens/${b.dataset.id}`), { quantidade: Number(b.dataset.q) })),
    digitar: () => ir('digitar'),
    pedirCliente: () => { codigoEsperando = null; ir('identificar'); },
    voltar: () => { codigoEsperando = null; ir('compra'); },
    tecla: (b) => { digitado = teclar(digitado, b.dataset.tecla, tela === 'digitar' ? 14 : 6); aviso = ''; desenhar(); },
    confirmarProduto: () => passar(digitado),
    async confirmarCliente() {
      const codigo = digitado;
      digitado = '';
      venda = await api('POST', rota('/identificar'), { codigo });
      const esperando = codigoEsperando;
      codigoEsperando = null;
      ir('compra');
      if (esperando) await passar(esperando);
    },
    pagar: async (b) => receber(await api('POST', rota('/pagamento'), { metodo: b.dataset.metodo })),
    simular: async (b) => receber(await api('POST', '/api/simulador/pagamento', { venda: venda.id, aprovar: Boolean(b.dataset.aprovar) })),
    async desistir() {
      receber(await api('DELETE', rota('/pagamento')));
      if (tela === 'pagamento') { aviso = 'Aperte cancelar na maquininha para voltar.'; desenhar(); }
    },
    cancelar: async () => receber(await api('DELETE', rota())),
    inicio: reiniciar,
    continuar: () => { restante = 0; desenhar(); },
  }, (erro) => { aviso = erro.message; desenhar(); });

  // O leitor de código de barras USB age como um teclado: digita os números e aperta Enter.
  let leitura = '';
  let ultimaTecla = 0;
  document.addEventListener('keydown', (e) => {
    if (!el.isConnected || el.hidden || e.target.closest?.('input, textarea, select')) return;
    if (Date.now() - ultimaTecla > 200) leitura = '';
    ultimaTecla = Date.now();
    if (/^\d$/.test(e.key)) leitura += e.key;
    else if (e.key === 'Enter' && leitura.length >= 3) {
      e.preventDefault();
      const codigo = leitura;
      leitura = '';
      ultimoToque = Date.now();
      restante = 0;
      passar(codigo).catch((erro) => { aviso = erro.message; desenhar(); });
    }
  });
  el.addEventListener('pointerdown', () => { ultimoToque = Date.now(); });

  setInterval(async () => {
    if (['pronto', 'conferir'].includes(tela) && Date.now() > voltaEm) return reiniciar();
    if (tela === 'pagamento' && !consultando) {
      consultando = true;
      const antes = venda.id;
      try {
        const nova = await api('GET', rota('/pagamento'));
        if (tela === 'pagamento' && venda?.id === antes) receber(nova);
      } catch { /* a próxima consulta tenta de novo */ } finally { consultando = false; }
      ultimoToque = Date.now();
      if (tela === 'pagamento' && Date.now() - pagandoDesde > PAGAMENTO_MAX_MS) { voltaEm = Date.now() + 30_000; ir('conferir'); }
      return;
    }
    if (!venda || !['compra', 'digitar', 'identificar'].includes(tela)) return;
    const falta = Math.ceil((PARADO_MS + AVISO_MS - (Date.now() - ultimoToque)) / 1000);
    if (falta <= 0) {
      const id = venda.id;
      reiniciar();
      await api('DELETE', `/api/vendas/${id}`).catch(() => {});
    } else if (falta <= AVISO_MS / 1000) { restante = falta; desenhar(); }
    else if (restante) { restante = 0; desenhar(); }
  }, 1000);

  return {
    async atualizar() {
      config = await api('GET', '/api/config');
      if (config.teste) prateleira = await api('GET', '/api/simulador/produtos');
      desenhar();
    },
  };
}
