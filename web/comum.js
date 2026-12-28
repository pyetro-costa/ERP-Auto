import gerarQr from './qrcode.js';

class Seguro extends String {}

const escapar = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const inserir = (v) => {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(inserir).join('');
  return v instanceof Seguro ? v.toString() : escapar(v);
};

/** Monta HTML escapando tudo que vem de fora. Só outro `html` entra sem escapar. */
export const html = (partes, ...valores) =>
  new Seguro(partes.reduce((s, p, i) => s + p + (i < valores.length ? inserir(valores[i]) : ''), ''));

const real = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const dinheiro = (centavos) => real.format(centavos / 100);

/** "1.234,56" ou "12,5" viram centavos. Devolve NaN quando não dá para entender. */
export function centavos(texto) {
  const limpo = String(texto).replace(/[R$\s]/g, '');
  const ponto = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  return /^\d+(\.\d{1,2})?$/.test(ponto) ? Math.round(Number(ponto) * 100) : NaN;
}

const FUSO = 'America/Sao_Paulo';
export const hora = (iso, segundos = false) => iso
  ? new Date(iso).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', ...(segundos && { second: '2-digit' }) }) : '';
export const diaHora = (iso) => iso
  ? new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

export class ErroApi extends Error {
  constructor({ erro, codigo }, status) {
    super(erro);
    this.codigo = codigo;
    this.status = status;
  }
}

/** `enviar` fala com o servidor ou, na demonstração, direto com as regras da loja. */
export function criarApi(enviar) {
  return async (metodo, caminho, corpo) => {
    const resposta = await enviar(metodo, caminho, corpo);
    if (resposta.status >= 400) throw new ErroApi(resposta.corpo, resposta.status);
    return resposta.corpo;
  };
}

export const apiServidor = criarApi(async (metodo, caminho, corpo) => {
  let r;
  try {
    r = await fetch(caminho, {
      method: metodo,
      headers: metodo === 'GET' ? {} : { 'content-type': 'application/json' },
      body: metodo === 'GET' ? undefined : JSON.stringify(corpo ?? {}),
    });
  } catch {
    return { status: 503, corpo: { erro: 'Sem ligação com o sistema. Tente de novo.', codigo: 'rede' } };
  }
  return { status: r.status, corpo: await r.json() };
});

/** Liga os botões [data-acao] e formulários [data-envio] de uma tela às suas funções. */
export function ligar(el, acoes, aoErrar) {
  const rodar = async (nome, alvo, evento) => {
    if (alvo.dataset.ocupado) return;
    alvo.dataset.ocupado = '1';
    try {
      await acoes[nome]?.(alvo, evento);
    } catch (erro) {
      if (!(erro instanceof ErroApi)) console.error(erro);
      aoErrar(erro instanceof ErroApi ? erro : new ErroApi({ erro: 'Algo deu errado. Tente de novo.' }, 500));
    } finally {
      delete alvo.dataset.ocupado;
    }
  };
  el.addEventListener('click', (e) => {
    const alvo = e.target.closest('[data-acao]');
    if (alvo && el.contains(alvo)) rodar(alvo.dataset.acao, alvo, e);
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    rodar(e.target.dataset.envio, e.target, e);
  });
}

export function qrCode(texto) {
  const qr = gerarQr(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  let traco = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) traco += `M${x} ${y}h1v1h-1z`;
  return html`<svg class="qr" viewBox="-4 -4 ${n + 8} ${n + 8}" role="img" aria-label="QR Code do Pix" shape-rendering="crispEdges">
    <path d="M-4-4h${n + 8}v${n + 8}h-${n + 8}z" fill="#fff"/><path d="${traco}" fill="#000"/></svg>`;
}

export const teclado = (valor, tamanho, acao) => html`
  <div class="visor" aria-live="polite" aria-label="Código digitado">${valor.padEnd(tamanho, '·')}</div>
  <div class="teclas">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'limpar', '0', 'apagar'].map((t) => html`
    <button type="button" data-acao="${acao}" data-tecla="${t}" class="${t.length > 1 ? 'fraca' : ''}">${{ limpar: 'Limpar', apagar: 'Apagar' }[t] ?? t}</button>`)}
  </div>`;

export const teclar = (valor, tecla, tamanho) =>
  tecla === 'limpar' ? '' : tecla === 'apagar' ? valor.slice(0, -1) : (valor + tecla).slice(0, tamanho);
