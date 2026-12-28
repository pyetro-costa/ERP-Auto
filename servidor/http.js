import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { criarTrava } from '../nucleo/util.js';

const WEB = new URL('../web/', import.meta.url);
const PAGINAS = { '/': 'inicio.html', '/totem': 'totem.html', '/porta': 'porta.html', '/admin': 'admin.html' };
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const SESSAO_MS = 12 * 3600_000;

const igual = (a, b) => {
  const [x, y] = [a, b].map((t) => createHash('sha256').update(String(t)).digest());
  return timingSafeEqual(x, y);
};

/** Devolve o texto recebido, ou null quando passa do limite. */
export async function lerCorpo(pedido) {
  let tamanho = 0;
  const partes = [];
  for await (const parte of pedido) {
    tamanho += parte.length;
    if (tamanho > 100_000) return null;
    partes.push(parte);
  }
  return Buffer.concat(partes).toString('utf8');
}

function lerJson(texto) {
  if (texto === null) return null;
  if (!texto) return {};
  try {
    const corpo = JSON.parse(texto);
    return corpo && typeof corpo === 'object' ? corpo : null;
  } catch {
    return null;
  }
}

export function criarServidor({ tratar, senhaAdmin }) {
  const sessoes = new Map();
  const trava = criarTrava(() => new Date());

  const responder = (res, status, corpo, extras = {}) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extras });
    res.end(JSON.stringify(corpo));
  };

  async function arquivo(res, caminho) {
    const nome = PAGINAS[caminho] ?? caminho.slice(1);
    if (!/^[\w-]+\.(html|js|css)$/.test(nome)) return responder(res, 404, { erro: 'Página não encontrada.' });
    try {
      const conteudo = await readFile(new URL(nome, WEB));
      res.writeHead(200, {
        'content-type': TIPOS[extname(nome)], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      });
      res.end(conteudo);
    } catch {
      responder(res, 404, { erro: 'Página não encontrada.' });
    }
  }

  return createServer(async (req, res) => {
    try {
      const caminho = new URL(req.url, 'http://local').pathname;
      if (!caminho.startsWith('/api/')) {
        return req.method === 'GET' ? await arquivo(res, caminho) : responder(res, 405, { erro: 'Método não aceito.' });
      }
      // Um site qualquer aberto no mesmo computador não consegue mandar este cabeçalho para cá.
      if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) {
        return responder(res, 415, { erro: 'Envie os dados em JSON.' });
      }
      const corpo = lerJson(await lerCorpo(req));
      if (corpo === null) return responder(res, 400, { erro: 'Dados inválidos.' });

      if (caminho === '/api/login' && req.method === 'POST') {
        if (trava.travada('login')) return responder(res, 429, { erro: 'Muitas tentativas. Espere um minuto.' });
        if (!igual(corpo.senha ?? '', senhaAdmin)) {
          trava.errou('login');
          return responder(res, 401, { erro: 'Senha incorreta.' });
        }
        trava.acertou('login');
        const ficha = randomBytes(32).toString('hex');
        sessoes.set(ficha, Date.now() + SESSAO_MS);
        return responder(res, 200, {}, { 'set-cookie': `erpauto_sessao=${ficha}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSAO_MS / 1000}` });
      }
      const ficha = /(?:^|;\s*)erpauto_sessao=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];
      const admin = (sessoes.get(ficha) ?? 0) > Date.now();
      if (!admin) sessoes.delete(ficha);
      const resposta = await tratar({ metodo: req.method, caminho, corpo, admin });
      responder(res, resposta.status, resposta.corpo);
    } catch (erro) {
      console.error(erro);
      if (!res.headersSent) responder(res, 500, { erro: 'Erro no sistema. Tente de novo.' });
      else res.end();
    }
  });
}
