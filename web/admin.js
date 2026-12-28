import { centavos, diaHora, dinheiro, hora, html, ligar } from './comum.js';

const ABAS = { hoje: 'Hoje', vendas: 'Vendas', visitas: 'Visitas', produtos: 'Produtos', clientes: 'Clientes', cameras: 'Câmeras' };
const SITUACAO = { com_compra: 'Com compra', sem_compra: 'Sem compra', conferir: 'Conferir', na_loja: 'Na loja' };
const METODO = { pix: 'Pix', debito: 'Débito', credito: 'Crédito' };

const reais = (c) => (c / 100).toFixed(2).replace('.', ',');
const campo = (rotulo, nome, valor = '', extras = '') => html`<label>${rotulo}<input id="f-${nome}" name="${nome}" value="${valor}" autocomplete="off" inputmode="${extras || 'text'}"></label>`;
const marcar = (rotulo, nome, ligado) => html`<label class="marcar"><input id="f-${nome}" type="checkbox" name="${nome}" ${ligado ? 'checked' : ''}>${rotulo}</label>`;
const tabela = (colunas, linhas, vazio) => linhas.length ? html`<table class="stack"><thead><tr>${colunas.map((c) => html`<th>${c}</th>`)}</tr></thead>
  <tbody>${linhas.map((l) => html`<tr>${l.map((c, i) => html`<td data-l="${colunas[i]}">${c}</td>`)}</tr>`)}</tbody></table>` : html`<p class="vazio">${vazio}</p>`;

export function montarAdmin(el, api) {
  let aba = 'hoje';
  let dados = {};
  let aviso = '';
  let formulario = null;
  let pedido = 0;
  let loja = '';

  const carregar = {
    hoje: async () => ({ resumo: await api('GET', '/api/admin/resumo'), sefaz: await api('GET', '/api/simulador/sefaz') }),
    vendas: async () => ({ vendas: await api('GET', '/api/admin/vendas') }),
    visitas: async () => ({ visitas: await api('GET', '/api/admin/visitas') }),
    produtos: async () => ({ produtos: await api('GET', '/api/admin/produtos') }),
    clientes: async () => ({ clientes: await api('GET', '/api/admin/clientes') }),
    cameras: async () => ({ cameras: await api('GET', '/api/admin/cameras') }),
  };

  const telas = {
    hoje({ resumo: r, sefaz }) {
      const alertas = [
        r.a_conferir && [`Pagamentos para conferir na maquininha: ${r.a_conferir}`, 'vendas'],
        r.estornos && [`Pagamentos para devolver: ${r.estornos}. O dinheiro entrou depois de a compra ser cancelada`, 'vendas'],
        r.notas_pendentes && [`Notas fiscais na fila para emitir: ${r.notas_pendentes}`, 'vendas'],
        r.cameras_fora.length && [`Câmera fora do ar: ${r.cameras_fora.join(', ')}`, 'cameras'],
        r.visitas_a_ver && [`Visitas sem compra ou para conferir: ${r.visitas_a_ver}`, 'visitas'],
        ...r.estoque_baixo.map((p) => [`${p.nome}: restam ${p.estoque}, o mínimo é ${p.estoque_minimo}`, 'produtos']),
      ].filter(Boolean);
      const maior = Math.max(1, ...r.mais_vendidos.map((p) => p.valor_centavos));
      return html`
        <div class="a-total"><p>Vendido hoje</p><output>${dinheiro(r.faturamento_centavos)}</output>
          <p>${r.vendas} ${r.vendas === 1 ? 'compra' : 'compras'}, média de ${dinheiro(r.ticket_centavos)}. Na loja agora: ${r.na_loja.map((v) => v.nome).join(', ') || 'ninguém'}.</p></div>
        <div class="a-duas">
          <section><h2>Precisa de atenção</h2>${alertas.length ? html`<ul class="alertas">${alertas.map(([t, a]) => html`
            <li><button data-acao="aba" data-aba="${a}">${t}</button></li>`)}</ul>` : html`<p class="vazio">Tudo em ordem.</p>`}</section>
          <section><h2>Mais vendidos hoje</h2>${r.mais_vendidos.length ? html`<ul class="barras">${r.mais_vendidos.map((p) => html`
            <li><span>${p.nome}<b>${p.quantidade} un., ${dinheiro(p.valor_centavos)}</b></span><i style="width:${Math.round((p.valor_centavos / maior) * 100)}%"></i></li>`)}</ul>` : html`<p class="vazio">Nenhuma venda ainda hoje.</p>`}</section>
        </div>
        <div class="simular"><p>Simulação: a SEFAZ, que autoriza as notas, está ${sefaz.fora ? 'fora do ar' : 'funcionando'}</p>
          <button data-acao="sefaz" data-fora="${sefaz.fora ? '' : '1'}">${sefaz.fora ? 'Voltar a SEFAZ' : 'Derrubar a SEFAZ'}</button></div>`;
    },
    vendas: ({ vendas }) => tabela(['Compra', 'Horário', 'Cliente', 'Produtos', 'Pagamento', 'Nota', 'Total'], vendas.map((v) => [
      v.numero, diaHora(v.concluida_em ?? v.criada_em), v.cliente ?? 'Não identificado',
      v.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', '),
      v.pagamento === 'estornar' ? 'Devolver ao cliente' : v.status === 'paga' ? METODO[v.metodo] : v.conferir ? html`Veja na maquininha. Foi aprovado?
        <button data-acao="conferir" data-id="${v.id}" data-aprovado="1">Sim</button> <button data-acao="conferir" data-id="${v.id}">Não</button>` : v.status === 'aguardando' ? 'Aguardando' : 'Em andamento',
      { autorizada: 'Emitida', pendente: 'Na fila' }[v.nota] ?? '', dinheiro(v.total_centavos)]), 'Nenhuma venda ainda.'),
    visitas: ({ visitas, visita }) => html`
      ${visita ? html`<section class="a-visita"><h2>${visita.nome}, ${diaHora(visita.entrada_em)}: ${SITUACAO[visita.situacao].toLowerCase()}</h2>
        ${visita.outras_pessoas ? html`<p>Havia mais gente na loja. O movimento das câmeras pode ser de outra pessoa.</p>` : ''}
        <ol>${visita.eventos.map((e) => html`<li class="${e.tipo}"><time>${hora(e.momento, true)}</time>${e.texto}${e.valor_centavos ? `, ${dinheiro(e.valor_centavos)}` : ''}</li>`)}</ol>
        <button class="secundario" data-acao="fecharVisita">Fechar</button></section>` : ''}
      ${tabela(['Cliente', 'Entrada', 'Saída', 'Situação', 'Detalhes'], visitas.map((v) => [v.nome, diaHora(v.entrada_em),
        v.saida_em ? (v.saida_registrada ? hora(v.saida_em) : 'Não registrada') : 'Na loja',
        html`<span class="marca ${v.situacao}">${SITUACAO[v.situacao]}</span>`,
        html`<button data-acao="verVisita" data-id="${v.id}">Ver passo a passo</button>`]), 'Ninguém entrou ainda.')}`,
    produtos: ({ produtos }) => html`<button class="principal" data-acao="abrir" data-tipo="produto">Novo produto</button>
      ${tabela(['Produto', 'Código', 'Preço', 'Margem', 'Estoque', 'Ações'], produtos.map((p) => [
        html`${p.nome}${p.maior_idade ? html` <span class="marca">18+</span>` : ''}${p.ativo ? '' : html` <span class="marca">Fora de venda</span>`}`,
        p.codigo_barras, dinheiro(p.preco_centavos), p.custo_centavos ? `${Math.round((1 - p.custo_centavos / p.preco_centavos) * 100)}%` : '',
        html`<span class="${p.ativo && p.estoque <= p.estoque_minimo ? 'marca conferir' : ''}">${p.estoque}</span>`,
        html`<button data-acao="abrir" data-tipo="estoque" data-id="${p.id}">Estoque</button> <button data-acao="abrir" data-tipo="produto" data-id="${p.id}">Editar</button>`]), 'Cadastre o primeiro produto.')}`,
    clientes: ({ clientes }) => html`<button class="principal" data-acao="abrir" data-tipo="cliente">Novo cliente</button>
      ${tabela(['Nome', 'Código', 'Rosto', 'Maior de 18', 'Ações'], clientes.map((c) => [
        html`${c.nome}${c.bloqueado ? html` <span class="marca conferir">Bloqueado</span>` : ''}`, c.codigo,
        c.facial_id ? `Autorizado em ${diaHora(c.consentimento_em)}` : 'Não usa', c.maior_idade ? 'Confirmado' : 'Não',
        html`<button data-acao="bloquear" data-id="${c.id}" data-valor="${c.bloqueado ? '' : '1'}">${c.bloqueado ? 'Desbloquear' : 'Bloquear'}</button>
          ${c.facial_id ? html`<button data-acao="apagarRosto" data-id="${c.id}">Apagar rosto</button>` : c.maior_idade ? html`<button data-acao="abrir" data-tipo="rosto" data-id="${c.id}">Cadastrar rosto</button>` : ''}`]), 'Cadastre o primeiro cliente.')}`,
    cameras: ({ cameras }) => html`<ul class="cameras">${cameras.map((c) => html`
      <li class="${c.online ? '' : 'fora'}"><b>${c.nome}</b><span>${c.online ? 'Funcionando' : 'Fora do ar'}</span>
        <small>${c.ultimo_movimento ? `Último movimento: ${diaHora(c.ultimo_movimento)}` : 'Sem movimento registrado'}</small>
        <button data-acao="camera" data-id="${c.id}" data-tipo="${c.online ? 'offline' : 'online'}">${c.online ? 'Simular queda' : 'Simular retorno'}</button></li>`)}</ul>
      <p>As imagens ficam no gravador das câmeras. O sistema guarda o horário de cada movimento para você achar o trecho certo.</p>`,
  };

  const formularios = {
    produto(p = {}) {
      return html`<h2>${p.id ? `Editar ${p.nome}` : 'Novo produto'}</h2>${campo('Nome', 'nome', p.nome)}${campo('Código de barras', 'codigo_barras', p.codigo_barras, 'numeric')}
        ${campo('Preço de venda (R$)', 'preco', p.id ? reais(p.preco_centavos) : '', 'decimal')}${campo('Custo (R$)', 'custo', p.id ? reais(p.custo_centavos) : '', 'decimal')}
        ${campo('Estoque mínimo', 'estoque_minimo', p.estoque_minimo ?? 0, 'numeric')}${campo('NCM (peça ao contador)', 'ncm', p.ncm, 'numeric')}
        ${marcar('Só para maiores de 18 anos', 'maior_idade', p.maior_idade)}${marcar('À venda', 'ativo', p.ativo ?? true)}`;
    },
    estoque: (p) => html`<h2>${p.nome}: ${p.estoque} no estoque</h2>
      <label>O que aconteceu<select id="f-tipo" name="tipo"><option value="entrada">Chegou mercadoria</option><option value="perda">Perda, vencimento ou furto</option><option value="contagem">Contei a prateleira</option></select></label>
      ${campo('Quantidade', 'quantidade', '', 'numeric')}${campo('Observação', 'motivo')}`,
    cliente: () => html`<h2>Novo cliente</h2>${campo('Nome', 'nome')}${campo('Telefone', 'telefone', '', 'tel')}
      ${marcar('Conferi o documento: é maior de 18 anos', 'maior_idade')}${marcar('Quer entrar pelo rosto', 'usar_facial')}
      ${marcar('A pessoa autorizou o uso do rosto para abrir a porta e sabe que pode apagar quando quiser', 'consentimento')}
      <p>O sistema cria um código de 6 números que também abre a porta. Para usar o rosto, a pessoa precisa estar na frente do leitor ao salvar.</p>`,
    rosto: (c) => html`<h2>Cadastrar o rosto de ${c.nome}</h2>
      ${marcar('A pessoa autorizou o uso do rosto para abrir a porta e sabe que pode apagar quando quiser', 'consentimento')}
      <p>Ao salvar, peça para a pessoa olhar para o leitor da porta. A tela espera até um minuto.</p>`,
  };

  function desenhar() {
    el.innerHTML = html`<div class="admin"><b class="a-loja">${loja}</b><nav aria-label="Administração">${Object.entries(ABAS).map(([k, n]) => html`
        <button data-acao="aba" data-aba="${k}" ${k === aba ? 'aria-current="page"' : ''}>${n}</button>`)}</nav>
      ${aviso ? html`<p class="aviso" role="alert">${aviso}</p>` : ''}
      ${formulario ? html`<form data-envio="salvar" novalidate>${formularios[formulario.tipo](formulario.item)}
        <div class="linha"><button type="button" class="secundario" data-acao="fechar">Cancelar</button><button class="principal">Salvar</button></div></form>`
        : telas[aba](dados)}</div>`;
  }

  async function atualizar() {
    const meu = ++pedido;
    loja ||= (await api('GET', '/api/config')).nome;
    const visita = aba === 'visitas' ? dados.visita : undefined;
    const novos = await carregar[aba]();
    if (meu !== pedido) return;
    dados = { ...novos, visita: visita && await api('GET', `/api/admin/visitas/${visita.id}`) };
    if (!formulario) desenhar();
  }

  const falhar = (erro) => {
    if (erro.codigo === 'login') return entrar();
    aviso = erro.message;
    // Mantém o que a pessoa já digitou no formulário aberto.
    const form = el.querySelector('form');
    if (!form) return desenhar();
    form.querySelector('.aviso')?.remove();
    form.insertAdjacentHTML('afterbegin', html`<p class="aviso" role="alert">${aviso}</p>`);
    aviso = '';
  };

  function entrar() {
    formulario = { tipo: 'login' };
    el.innerHTML = html`<div class="admin"><form data-envio="login"><h2>Administração ${loja}</h2>
      <label>Senha<input id="f-senha" type="password" name="senha" autocomplete="current-password"></label><button class="principal">Entrar</button></form></div>`;
  }

  const refazer = async () => { aviso = ''; formulario = null; await atualizar(); };
  ligar(el, {
    async login(form) { await api('POST', '/api/login', { senha: form.elements.senha.value }); await refazer(); },
    async aba(b) { aba = b.dataset.aba; dados = {}; await refazer(); },
    abrir(b) {
      formulario = { tipo: b.dataset.tipo, item: (dados.produtos ?? dados.clientes)?.find((p) => p.id === Number(b.dataset.id)) };
      aviso = '';
      desenhar();
      el.querySelector('form input, form select').focus();
    },
    fechar: refazer,
    async salvar(form) {
      const f = form.elements;
      const { tipo, item } = formulario;
      if (tipo === 'cliente') {
        const novo = await api('POST', '/api/admin/clientes', { nome: f.nome.value, telefone: f.telefone.value,
          maior_idade: f.maior_idade.checked, usar_facial: f.usar_facial.checked, consentimento: f.consentimento.checked });
        if (novo.aviso) { await refazer(); aviso = novo.aviso; return desenhar(); }
      } else if (tipo === 'rosto') {
        await api('POST', `/api/admin/clientes/${item.id}/facial`, { consentimento: f.consentimento.checked });
      } else if (tipo === 'estoque') {
        await api('POST', `/api/admin/produtos/${item.id}/estoque`, { tipo: f.tipo.value, quantidade: f.quantidade.value.trim() === '' ? null : Number(f.quantidade.value), motivo: f.motivo.value });
      } else {
        await api(item ? 'PUT' : 'POST', `/api/admin/produtos${item ? `/${item.id}` : ''}`, { nome: f.nome.value, codigo_barras: f.codigo_barras.value,
          preco_centavos: centavos(f.preco.value), custo_centavos: centavos(f.custo.value || '0'), estoque_minimo: Number(f.estoque_minimo.value),
          ncm: f.ncm.value, maior_idade: f.maior_idade.checked, ativo: f.ativo.checked });
      }
      await refazer();
    },
    async verVisita(b) { dados.visita = await api('GET', `/api/admin/visitas/${b.dataset.id}`); desenhar(); el.scrollIntoView({ block: 'start' }); },
    fecharVisita() { dados.visita = undefined; desenhar(); },
    async conferir(b) { await api('POST', `/api/admin/vendas/${b.dataset.id}/conferir`, { aprovado: Boolean(b.dataset.aprovado) }); await refazer(); },
    async bloquear(b) { await api('PUT', `/api/admin/clientes/${b.dataset.id}`, { bloqueado: Boolean(b.dataset.valor) }); await refazer(); },
    async apagarRosto(b) { await api('DELETE', `/api/admin/clientes/${b.dataset.id}/facial`); await refazer(); },
    async camera(b) { await api('POST', '/api/simulador/camera', { id: Number(b.dataset.id), tipo: b.dataset.tipo }); await refazer(); },
    async sefaz(b) { await api('POST', '/api/simulador/sefaz', { fora: Boolean(b.dataset.fora) }); await refazer(); },
  }, falhar);

  setInterval(() => {
    // Não redesenha enquanto alguém navega pelo teclado ou preenche um formulário.
    if (el.hidden || formulario || el.contains(document.activeElement)) return;
    atualizar().catch(falhar);
  }, 5000);

  return { atualizar: () => atualizar().catch(falhar) };
}
