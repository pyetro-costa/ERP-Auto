const ORDEM = ['pix', 'debito', 'credito'];

/** Junta operadoras: cada forma de pagamento fica com a primeira da lista que a aceita. */
export function juntarPagamentos(operadoras) {
  const lista = [].concat(operadoras);
  const de = (metodo) => lista.find((o) => o.metodos.includes(metodo));
  const metodos = ORDEM.filter(de);
  return {
    metodos,
    cobrar: (pg) => de(pg.metodo).cobrar(pg),
    consultar: (pg) => de(pg.metodo).consultar(pg),
    cancelar: (pg) => de(pg.metodo).cancelar(pg),
    simular: (pg, aprovar) => de(pg.metodo).simular?.(pg, aprovar),
    descricao: () => metodos.map((metodo) => ({ metodo, aviso: de(metodo).aviso ?? '', simulavel: Boolean(de(metodo).simular) })),
  };
}
