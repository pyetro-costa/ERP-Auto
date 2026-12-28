// Valores em dinheiro são sempre centavos inteiros. Datas são texto ISO em UTC.
const ESQUEMA = `
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  telefone TEXT NOT NULL DEFAULT '',
  maior_idade INTEGER NOT NULL DEFAULT 0,
  codigo TEXT NOT NULL UNIQUE,
  -- Só a referência do cadastro no leitor. Foto e biometria não entram neste banco.
  facial_id TEXT UNIQUE,
  -- 1 quando o leitor da porta já conhece o código desta pessoa.
  no_leitor INTEGER NOT NULL DEFAULT 0,
  consentimento_em TEXT,
  bloqueado INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY,
  codigo_barras TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  preco_centavos INTEGER NOT NULL CHECK (preco_centavos > 0),
  custo_centavos INTEGER NOT NULL DEFAULT 0 CHECK (custo_centavos >= 0),
  estoque INTEGER NOT NULL DEFAULT 0,
  estoque_minimo INTEGER NOT NULL DEFAULT 0,
  maior_idade INTEGER NOT NULL DEFAULT 0,
  ncm TEXT NOT NULL DEFAULT '',
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS visitas (
  id INTEGER PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  entrada_em TEXT NOT NULL,
  saida_em TEXT,
  -- 0 quando o sistema encerrou a visita sem ter visto quem saiu.
  saida_registrada INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS uma_visita_aberta ON visitas(cliente_id) WHERE saida_em IS NULL;
CREATE TABLE IF NOT EXISTS acessos (
  id INTEGER PRIMARY KEY,
  momento TEXT NOT NULL,
  leitor TEXT NOT NULL CHECK (leitor IN ('entrada', 'saida')),
  metodo TEXT NOT NULL CHECK (metodo IN ('facial', 'codigo', 'botao')),
  cliente_id INTEGER REFERENCES clientes(id),
  visita_id INTEGER REFERENCES visitas(id),
  liberado INTEGER NOT NULL,
  motivo TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cameras (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE,
  online INTEGER NOT NULL DEFAULT 1,
  ultimo_sinal TEXT
);
CREATE TABLE IF NOT EXISTS camera_eventos (
  id INTEGER PRIMARY KEY,
  camera_id INTEGER NOT NULL REFERENCES cameras(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('movimento', 'online', 'offline')),
  momento TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS camera_eventos_momento ON camera_eventos(momento);
CREATE TABLE IF NOT EXISTS vendas (
  id TEXT PRIMARY KEY,
  numero INTEGER NOT NULL UNIQUE,
  visita_id INTEGER REFERENCES visitas(id),
  status TEXT NOT NULL CHECK (status IN ('aberta', 'aguardando', 'paga', 'cancelada')),
  criada_em TEXT NOT NULL,
  concluida_em TEXT
);
CREATE INDEX IF NOT EXISTS vendas_visita ON vendas(visita_id);
CREATE TABLE IF NOT EXISTS venda_itens (
  venda_id TEXT NOT NULL REFERENCES vendas(id),
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  nome TEXT NOT NULL,
  preco_centavos INTEGER NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  PRIMARY KEY (venda_id, produto_id)
);
CREATE TABLE IF NOT EXISTS estoque_movimentos (
  id INTEGER PRIMARY KEY,
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada', 'venda', 'perda', 'contagem')),
  quantidade INTEGER NOT NULL,
  venda_id TEXT REFERENCES vendas(id),
  motivo TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pagamentos (
  id TEXT PRIMARY KEY,
  venda_id TEXT NOT NULL REFERENCES vendas(id),
  metodo TEXT NOT NULL CHECK (metodo IN ('pix', 'debito', 'credito')),
  valor_centavos INTEGER NOT NULL,
  -- 'estornar': o dinheiro entrou depois de a venda ter sido cancelada.
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aprovado', 'recusado', 'cancelado', 'expirado', 'erro', 'estornar')),
  copia_cola TEXT,
  -- Identificação da cobrança na operadora, para consultar mesmo depois de reiniciar.
  referencia TEXT,
  -- 1 quando só a maquininha sabe o resultado e o dono precisa olhar.
  conferir INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS um_pagamento_pendente ON pagamentos(venda_id) WHERE status = 'pendente';
CREATE TABLE IF NOT EXISTS notas (
  venda_id TEXT PRIMARY KEY REFERENCES vendas(id),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'autorizada')),
  chave TEXT,
  tentativas INTEGER NOT NULL DEFAULT 0,
  erro TEXT
);
`;

const COLUNAS_NOVAS = [
  ['clientes', 'no_leitor', 'INTEGER NOT NULL DEFAULT 0'],
  ['pagamentos', 'referencia', 'TEXT'],
  ['pagamentos', 'conferir', 'INTEGER NOT NULL DEFAULT 0'],
];

/** Cria as tabelas e completa bancos feitos por versões anteriores. */
export function prepararBanco(banco) {
  banco.exec(ESQUEMA);
  for (const [tabela, coluna, tipo] of COLUNAS_NOVAS) {
    if (!banco.todos(`PRAGMA table_info(${tabela})`).some((c) => c.name === coluna)) {
      banco.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
    }
  }
}
