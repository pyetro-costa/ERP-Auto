import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NOME_LOJA } from '../nucleo/index.js';

// No Windows os dados ficam fora da pasta do programa: dá para trocar a versão sem perder vendas nem senhas.
export const PASTA_DADOS = process.env.PASTA_DADOS
  ?? (process.platform === 'win32' ? join(process.env.LOCALAPPDATA ?? homedir(), 'ERP-Auto') : 'dados');

const arquivo = join(PASTA_DADOS, 'config.json');

const PADRAO = {
  nome_loja: NOME_LOJA,
  senha_admin: '',
  pagbank_token: '',
  mercadopago_token: '',
  // Vazio usa a maquininha virtual de testes. O instalador preenche depois de conferir o token.
  mercadopago_terminal: '',
  // Com os dois tokens, quem cobra o Pix: mercadopago (na maquininha) ou pagbank (na tela do totem).
  pix_por: 'mercadopago',
  // Leitores Control iD. Endereço vazio mantém a porta simulada.
  idface_entrada: '',
  idface_saida: '',
  idface_usuario: 'admin',
  idface_senha: '',
  idface_chave: '',
  porta_http: 3000,
  porta_leitor: 3001,
};

export function lerConfig() {
  let salva = {};
  try {
    salva = JSON.parse(readFileSync(arquivo, 'utf8'));
  } catch (erro) {
    if (erro.code !== 'ENOENT') throw new Error(`Não consegui ler ${arquivo}: ${erro.message}`);
  }
  const doAmbiente = Object.fromEntries(Object.keys(PADRAO)
    .filter((k) => process.env[k.toUpperCase()] !== undefined)
    .map((k) => [k, typeof PADRAO[k] === 'number' ? Number(process.env[k.toUpperCase()]) : process.env[k.toUpperCase()]]));
  return { ...PADRAO, ...salva, ...doAmbiente };
}

export function salvarConfig(config) {
  mkdirSync(PASTA_DADOS, { recursive: true });
  writeFileSync(arquivo, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return arquivo;
}
