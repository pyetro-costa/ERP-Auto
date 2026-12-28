/** Mesmo contrato de servidor/banco.js, usando SQLite dentro do navegador (sql.js). */
export function abrirBancoNavegador(SQL) {
  const db = new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON');
  const todos = (sql, ...valores) => {
    const consulta = db.prepare(sql);
    try {
      consulta.bind(valores);
      const linhas = [];
      while (consulta.step()) linhas.push(consulta.getAsObject());
      return linhas;
    } finally {
      consulta.free();
    }
  };
  return {
    exec: (sql) => { db.exec(sql); },
    todos,
    um: (sql, ...valores) => todos(sql, ...valores)[0],
    rodar: (sql, ...valores) => { db.run(sql, valores); },
    transacao(acao) {
      db.exec('BEGIN');
      try {
        const resultado = acao();
        db.exec('COMMIT');
        return resultado;
      } catch (erro) {
        db.exec('ROLLBACK');
        throw erro;
      }
    },
  };
}
