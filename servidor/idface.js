import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { connect } from 'node:net';
import { ErroEquipamento } from '../nucleo/util.js';
import { lerCorpo } from './http.js';

const ID_SERVIDOR = 9001;
const ERROS_ROSTO = {
  FACE_EXISTS: 'Este rosto já está cadastrado para outra pessoa.',
};

/** Conversa com um leitor Control iD. https://www.controlid.com.br/docs/access-api-en */
export function criarLeitor({ endereco, usuario, senha }) {
  const base = /^https?:\/\//.test(endereco) ? endereco.replace(/\/$/, '') : `http://${endereco}`;
  let sessao = null;

  async function enviar(rota, { corpo, consulta = {}, binario, esperaMs = 5000 } = {}) {
    const url = new URL(`${base}/${rota}.fcgi`);
    for (const [k, v] of Object.entries({ ...consulta, ...(sessao && { session: sessao }) })) url.searchParams.set(k, v);
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'content-type': binario ? 'application/octet-stream' : 'application/json' },
        body: binario ?? JSON.stringify(corpo ?? {}),
        signal: AbortSignal.timeout(esperaMs),
      });
    } catch {
      throw new ErroEquipamento('O leitor da porta não respondeu.');
    }
  }

  async function entrar() {
    sessao = null;
    const resposta = await enviar('login', { corpo: { login: usuario, password: senha } });
    sessao = (await resposta.json().catch(() => ({}))).session ?? null;
    if (!sessao) throw new ErroEquipamento('O leitor da porta recusou o usuário ou a senha.');
  }

  async function chamar(rota, opcoes) {
    if (!sessao) await entrar();
    let resposta = await enviar(rota, opcoes);
    if (resposta.status === 401) {
      await entrar();
      resposta = await enviar(rota, opcoes);
    }
    const texto = await resposta.text();
    let dados = {};
    try { dados = texto ? JSON.parse(texto) : {}; } catch { /* algumas rotas respondem sem JSON */ }
    if (!resposta.ok) throw new ErroEquipamento(`O leitor recusou "${rota}" (${resposta.status}). ${dados.error ?? ''}`.trim());
    return dados;
  }

  const gravar = (object, values) => chamar('create_or_modify_objects', { corpo: { object, values } });
  const apagar = (object, filtro) => chamar('destroy_objects', { corpo: { object, where: { [object]: filtro } } });

  return {
    async sincronizar({ id, nome, codigo }) {
      await gravar('users', [{ id, registration: String(id), name: nome }]);
      await apagar('pins', { user_id: id });
      await chamar('create_objects', { corpo: { object: 'pins', values: [{ user_id: id, value: codigo }] } });
    },

    /** O leitor tira a foto. Ela passa pela memória só para ser copiada ao segundo leitor, se houver. */
    async capturarRosto({ id }) {
      const r = await chamar('remote_enroll', {
        corpo: { type: 'face', user_id: id, save: true, sync: true, auto: true, countdown: 5, message: 'Olhe para o leitor' },
        esperaMs: 60_000,
      });
      if (!r.success) throw new ErroEquipamento(ERROS_ROSTO[r.error] ?? 'O leitor não conseguiu ler o rosto. Tente de novo.');
      return r.user_image ?? null;
    },

    async copiarRosto({ id }, imagem) {
      const r = await chamar('user_set_image', {
        binario: Buffer.from(imagem, 'base64'),
        consulta: { user_id: id, match: 0, timestamp: Math.floor(Date.now() / 1000) },
        esperaMs: 15_000,
      });
      if (r.success === false) throw new ErroEquipamento('O leitor de saída não aceitou o rosto.');
    },

    apagarRosto: ({ id }) => chamar('user_destroy_image', { corpo: { user_id: id } }),

    /** Endereço deste computador na rede do leitor. */
    enderecoLocal: () => new Promise((ok, falha) => {
      const { hostname, port, protocol } = new URL(base);
      const s = connect({ host: hostname, port: Number(port) || (protocol === 'https:' ? 443 : 80), timeout: 5000 });
      s.once('connect', () => { ok(s.localAddress.replace(/^::ffff:/, '')); s.destroy(); });
      for (const evento of ['error', 'timeout']) s.once(evento, () => { falha(new ErroEquipamento('O leitor da porta não respondeu.')); s.destroy(); });
    }),

    /** Aponta o leitor para este sistema. Devolve o que deu certo e o que não deu. */
    async configurar(urlDoSistema) {
      const ajustes = [
        ['Não guardar a foto depois do cadastro', { general: { keep_user_image: '0' } }],
        ['Reconhecer o rosto no próprio leitor', { general: { local_identification: '1' } }],
        ['Aceitar o código de 6 números', { identifier: { pin_identification_enabled: '1' } }],
        ['Não repetir a abertura para quem fica parado', { face_id: { max_identified_duration: '0' } }],
        ['Usar este sistema', { online_client: { server_id: String(ID_SERVIDOR), extract_template: '0', max_request_attempts: '3' } }],
        // Sem o sistema não há como comprar nem registrar, então a entrada fica fechada. A saída é pelo botão.
        ['Não liberar a entrada com o sistema fora do ar', { online_client: { contingency_enabled: '0', request_timeout: '4000' } }],
        ['Ligar o modo online', { general: { online: '1' } }],
      ];
      await gravar('devices', [{ id: ID_SERVIDOR, name: 'ERP Auto', ip: urlDoSistema, public_key: '' }]);
      const resultado = [];
      for (const [nome, corpo] of ajustes) {
        try {
          await chamar('set_configuration', { corpo });
          resultado.push({ nome, ok: true });
        } catch (erro) {
          resultado.push({ nome, ok: false, erro: erro.message });
        }
      }
      return resultado;
    },
  };
}

/** Peça "facial" da loja, com um leitor na entrada e, se houver, outro na saída. */
export function criarFacial({ entrada, saida }) {
  const leitores = [entrada, saida].filter(Boolean);
  return {
    async sincronizar(cliente) {
      for (const leitor of leitores) await leitor.sincronizar(cliente);
    },
    async cadastrar(cliente) {
      const imagem = await entrada.capturarRosto(cliente);
      if (saida) {
        if (!imagem) throw new ErroEquipamento('O leitor não devolveu a imagem para copiar à saída.');
        await saida.copiarRosto(cliente, imagem);
      }
      return `idface-${cliente.id}`;
    },
    async remover(cliente) {
      for (const leitor of leitores) await leitor.apagarRosto(cliente);
    },
  };
}

/**
 * Recebe os avisos dos leitores. Fica em uma porta de rede separada, para o totem e a administração
 * não ficarem abertos na rede. O endereço leva uma chave secreta: /<chave>/<entrada|saida>/<evento>.fcgi
 * https://controlid.com.br/docs/access-api-en/operating-modes/online-identification-events
 */
export function criarServidorLeitor({ portaria, chave }) {
  const esperada = Buffer.from(chave);
  const chaveCerta = (recebida) => {
    const b = Buffer.from(recebida ?? '');
    return b.length === esperada.length && timingSafeEqual(b, esperada);
  };

  function decidir(leitor, dados) {
    const pin = dados.pin_value ?? dados.pin;
    const id = Number(dados.user_id) || 0;
    return portaria.identificar(pin
      ? { leitor, metodo: 'codigo', chave: pin }
      : { leitor, metodo: 'facial', chave: id ? `idface-${id}` : '' });
  }

  return createServer(async (req, res) => {
    const responder = (status, corpo) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(corpo ? JSON.stringify(corpo) : '');
    };
    try {
      const [, recebida, leitor, arquivo] = new URL(req.url, 'http://local').pathname.split('/');
      if (!chaveCerta(recebida) || !['entrada', 'saida'].includes(leitor)) return responder(404);
      const bruto = await lerCorpo(req);
      if (bruto === null) return responder(400);

      if (arquivo === 'session_is_valid.fcgi') return responder(200, { session_is_valid: true });
      if (arquivo === 'device_is_alive.fcgi') return responder(200);
      if (arquivo === 'new_rex_log.fcgi') {
        const { rex_log: log } = JSON.parse(bruto || '{}');
        if (Number(log?.event) === 11) portaria.identificar({ leitor: 'saida', metodo: 'botao' });
        return responder(200);
      }
      if (['new_user_identified.fcgi', 'new_pin.fcgi'].includes(arquivo)) {
        const dados = Object.fromEntries(new URLSearchParams(bruto));
        const r = decidir(leitor, dados);
        return responder(200, {
          result: {
            event: r.liberado ? 7 : 6,
            user_id: Number(dados.user_id) || 0,
            user_name: r.nome ?? '',
            user_image: false,
            portal_id: Number(dados.portal_id) || 1,
            message: r.motivo,
            actions: r.liberado ? [{ action: 'sec_box', parameters: 'id=65793, reason=1' }] : [],
          },
        });
      }
      return responder(404);
    } catch (erro) {
      console.error('Falha ao responder ao leitor:', erro);
      if (!res.headersSent) responder(500);
    }
  });
}
