import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { escolherPorta, sistemaNoAr } from '../servidor/rede.js';
import { abrirBanco } from '../servidor/banco.js';
import { criarServidor } from '../servidor/http.js';
import { criarLoja } from '../nucleo/index.js';
import { criarRotas } from '../nucleo/rotas.js';
import { criarSimulados } from '../nucleo/simulados.js';

let servidor;
let base;
before(async () => {
  const simulados = criarSimulados();
  const loja = criarLoja({ banco: abrirBanco(':memory:'), equipamentos: simulados });
  servidor = criarServidor({ tratar: criarRotas(loja, simulados), senhaAdmin: 'segredo' });
  await new Promise((pronto) => servidor.listen(0, '127.0.0.1', pronto));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

const json = { 'content-type': 'application/json' };
const entrar = (senha) => fetch(`${base}/api/login`, { method: 'POST', headers: json, body: JSON.stringify({ senha }) });

test('administração só abre com a senha', async () => {
  assert.equal((await fetch(`${base}/api/admin/clientes`)).status, 401);
  assert.equal((await entrar('errada')).status, 401);
  const cookie = (await entrar('segredo')).headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await fetch(`${base}/api/admin/clientes`, { headers: { cookie: cookie.split(';')[0] } })).status, 200);
});

test('páginas abrem e arquivos fora da pasta web não', async () => {
  for (const pagina of ['/', '/totem', '/porta', '/admin', '/estilo.css']) assert.equal((await fetch(base + pagina)).status, 200, pagina);
  for (const pagina of ['/package.json', '/..%2fpackage.json', '/nada.html']) assert.equal((await fetch(base + pagina)).status, 404, pagina);
});

test('não confunde outro programa com este sistema e desvia da porta ocupada', async () => {
  const outro = createServer((req, res) => res.end('{}'));
  await new Promise((ok) => outro.listen(0, '0.0.0.0', ok));
  const { port } = outro.address();
  assert.equal(await sistemaNoAr(port), false);
  assert.equal(await sistemaNoAr(servidor.address().port), true);
  assert.ok(await escolherPorta(port) > port);
  outro.close();
  outro.closeAllConnections();
});

test('dados ruins recebem resposta clara', async () => {
  assert.equal((await fetch(`${base}/api/vendas`, { method: 'POST', body: 'x' })).status, 415);
  assert.equal((await fetch(`${base}/api/vendas`, { method: 'POST', headers: json, body: '{' })).status, 400);
  assert.equal((await fetch(`${base}/api/vendas/nao-existe`)).status, 404);
});
