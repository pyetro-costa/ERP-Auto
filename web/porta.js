import { html, ligar, teclado, teclar } from './comum.js';

const CENA = (aberta, nome) => html`
<svg class="cena" viewBox="0 0 760 400" role="img" aria-label="${aberta ? 'Container com a porta aberta' : 'Container com a porta fechada'}">
  <defs>
    <linearGradient id="luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6cf"/><stop offset="1" stop-color="#f6d98a"/></linearGradient>
    <pattern id="onda" width="22" height="10" patternUnits="userSpaceOnUse"><path d="M0 0h11v10H0z" fill="#000" opacity=".09"/></pattern>
    <clipPath id="vao"><path d="M498 112h134v226H498z"/></clipPath>
  </defs>
  <path d="M0 338h760v62H0z" fill="var(--chao)"/>
  <path d="M30 338h700l22 20H56z" fill="#000" opacity=".18"/>
  <path d="M40 62h680v276H40z" fill="#c9281c"/><path d="M40 62h680v276H40z" fill="url(#onda)"/>
  <path d="M40 62h680v14H40zM40 326h680v12H40z" fill="#8f170e"/>
  <path d="M84 134h364v156H84z" fill="#5d0f09"/><path d="M92 142h348v140H92z" fill="url(#luz)"/>
  ${[0, 1, 2].map((l) => html`<path d="M92 ${186 + l * 46}h348v5H92z" fill="#8a6a35"/>${Array.from({ length: 13 }, (_, i) => {
    const cor = ['#c9281c', '#1d6fa5', '#fff', '#e98a15', '#2b2a27'][(i * 3 + l * 2) % 5];
    const a = 20 + ((i * 7 + l * 5) % 4) * 5;
    return i % 4 === 2
      ? html`<path d="M${104 + i * 26} ${186 + l * 46}v-${a - 6}q0-4 4-6v-5h6v5q4 2 4 6v${a - 6}z" fill="${cor}"/>`
      : html`<rect x="${103 + i * 26}" y="${186 + l * 46 - a}" width="18" height="${a}" rx="2" fill="${cor}"/>`;
  })}`)}
  <path d="M92 142h90l-70 140H92z" fill="#fff" opacity=".22"/>
  <path d="M84 90h364v34H84z" fill="#ffd21f"/>
  <text x="266" y="115" text-anchor="middle" font-size="25" font-weight="800" fill="#1c1a16">${nome}</text>
  <path d="M490 104h150v234H490z" fill="#5d0f09"/><path d="M498 112h134v226H498z" fill="url(#luz)"/>
  <g clip-path="url(#vao)"><path d="M524 150h82v6h-82zM524 206h82v6h-82zM524 262h82v6h-82z" fill="#8a6a35"/>
  <path d="M530 124h14v26h-14zM550 130h18v20h-18zM576 120h12v30h-12zM532 182h20v24h-20zM562 176h14v30h-14zM584 186h16v20h-16zM530 236h16v26h-16zM556 240h24v22h-24z" fill="#1d6fa5"/>
  <g class="folha ${aberta ? 'aberta' : ''}"><path d="M498 112h134v226H498z" fill="#cfd8dc"/><path d="M510 124h110v202H510z" fill="#9fc3d1"/>
  <path d="M510 124h54l-54 110z" fill="#fff" opacity=".4"/><path d="M606 210h7v46h-7z" fill="#2b2a27"/></g></g>
  <rect x="656" y="186" width="36" height="58" rx="6" fill="#1c1a16"/><circle cx="674" cy="204" r="8" fill="#9fc3d1"/>
  <rect x="663" y="224" width="22" height="9" rx="2" fill="${aberta ? '#4fd07a' : '#ffd21f'}"/>
</svg>`;

export function montarPorta(el, api) {
  let dados = { clientes: [], na_loja: [] };
  let simulada = true;
  let nome = '';
  let resultado = null;
  let digitado = '';
  let fechar;

  function desenhar() {
    if (!simulada) {
      el.innerHTML = html`<div class="porta">${CENA(false, nome)}<p class="p-resultado">O leitor da porta está ligado ao sistema. As entradas aparecem na administração.</p></div>`;
      return;
    }
    const dentro = new Set(dados.na_loja);
    const fora = dados.clientes.filter((c) => !dentro.has(c.id));
    el.innerHTML = html`
      <div class="porta">
        <div class="p-cena">${CENA(resultado?.liberado, nome)}
          <p class="p-resultado ${resultado ? (resultado.liberado ? 'ok' : 'nao') : ''}" role="status">
            ${resultado ? html`<b>${resultado.motivo}</b>${resultado.nome ? `. ${resultado.leitor === 'entrada' ? 'Boas compras' : 'Até logo'}, ${resultado.nome.split(' ')[0]}!` : ''}`
              : 'Porta fechada. Aproxime o rosto ou digite o código.'}</p></div>
        <div class="p-lados">
          <section><h2>Entrar pelo rosto</h2><p>Simulação: escolha quem chegou na frente do leitor.</p>
            <div class="p-pessoas">${fora.filter((c) => c.facial_id).map((c) => html`
              <button data-acao="passar" data-leitor="entrada" data-metodo="facial" data-chave="${c.facial_id}">${c.nome}${c.bloqueado ? ' (bloqueado)' : ''}</button>`)}
              <button data-acao="passar" data-leitor="entrada" data-metodo="facial" data-chave="desconhecido">Pessoa sem cadastro</button></div></section>
          <section><h2>Entrar com o código</h2>
            ${fora.some((c) => !c.facial_id) ? html`<p>Para testar: ${fora.filter((c) => !c.facial_id).map((c) => `${c.nome}, ${c.codigo}`).join('; ')}.</p>` : ''}
            ${teclado(digitado, 6, 'tecla')}</section>
          <section><h2>Na loja agora: ${dentro.size}</h2>
            <div class="p-pessoas">${dados.clientes.filter((c) => dentro.has(c.id)).map((c) => html`
              <button data-acao="passar" data-leitor="saida" data-metodo="${c.facial_id ? 'facial' : 'codigo'}" data-chave="${c.facial_id ?? c.codigo}">${c.nome} sai</button>`)}
              <button data-acao="passar" data-leitor="saida" data-metodo="botao">Apertar o botão de saída</button></div>
            <p>A saída sempre abre. Pelo botão, o sistema só sabe quem saiu se havia uma pessoa.</p></section>
        </div>
      </div>`;
  }

  async function atualizar() {
    ({ nome, porta_simulada: simulada } = await api('GET', '/api/config'));
    if (simulada) dados = await api('GET', '/api/simulador/porta');
    desenhar();
  }

  async function passar(corpo) {
    resultado = { ...await api('POST', '/api/simulador/porta', corpo), leitor: corpo.leitor };
    digitado = '';
    await atualizar();
    clearTimeout(fechar);
    fechar = setTimeout(() => { resultado = null; desenhar(); }, 5000);
  }

  ligar(el, {
    passar: ({ dataset: { leitor, metodo, chave } }) => passar({ leitor, metodo, chave }),
    async tecla(b) {
      digitado = teclar(digitado, b.dataset.tecla, 6);
      if (digitado.length === 6) await passar({ leitor: 'entrada', metodo: 'codigo', chave: digitado });
      else desenhar();
    },
  }, (erro) => { resultado = { liberado: false, motivo: erro.message }; desenhar(); });

  return { atualizar };
}
