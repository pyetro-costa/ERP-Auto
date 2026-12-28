export class ErroNegocio extends Error {
  constructor(mensagem, { status = 400, codigo = 'invalido' } = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

export function inteiro(valor, campo, { min = 0, max = 100_000_000 } = {}) {
  if (!Number.isInteger(valor) || valor < min || valor > max) {
    throw new ErroNegocio(`${campo}: informe um número inteiro a partir de ${min}.`);
  }
  return valor;
}

export function texto(valor, campo, { max = 120, obrigatorio = true } = {}) {
  const limpo = String(valor ?? '').trim();
  if (obrigatorio && !limpo) throw new ErroNegocio(`${campo}: preencha este campo.`);
  if (limpo.length > max) throw new ErroNegocio(`${campo}: use até ${max} letras.`);
  return limpo;
}

/** Falha de um equipamento ou serviço de fora, com texto que pode ser mostrado na tela. */
export class ErroEquipamento extends ErroNegocio {
  constructor(mensagem) {
    super(mensagem, { status: 502, codigo: 'equipamento' });
  }
}

/** Trava uma origem por um minuto depois de cinco erros, para ninguém adivinhar códigos. */
export function criarTrava(agora, { limite = 5, janelaMs = 60_000 } = {}) {
  const falhas = new Map();
  const recentes = (origem) =>
    (falhas.get(origem) ?? []).filter((t) => agora().getTime() - t < janelaMs);
  return {
    travada: (origem) => recentes(origem).length >= limite,
    errou: (origem) => falhas.set(origem, [...recentes(origem), agora().getTime()]),
    acertou: (origem) => falhas.delete(origem),
  };
}

export function diaLocal(data, fuso) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: fuso, dateStyle: 'short' }).format(new Date(data));
}
