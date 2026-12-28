import { DatabaseSync } from 'node:sqlite';

export function abrirBanco(caminho) {
  const db = new DatabaseSync(caminho);
  // synchronous FULL: venda paga continua gravada mesmo se faltar energia no container.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const preparadas = new Map();
  const preparar = (sql) => {
    if (!preparadas.has(sql)) preparadas.set(sql, db.prepare(sql));
    return preparadas.get(sql);
  };
  return {
    exec: (sql) => db.exec(sql),
    um: (sql, ...valores) => preparar(sql).get(...valores),
    todos: (sql, ...valores) => preparar(sql).all(...valores),
    rodar: (sql, ...valores) => { preparar(sql).run(...valores); },
    transacao(acao) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const resultado = acao();
        db.exec('COMMIT');
        return resultado;
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }
    },
    fechar: () => db.close(),
  };
}
