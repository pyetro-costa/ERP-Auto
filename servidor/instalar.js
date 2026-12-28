import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { lerConfig, salvarConfig } from './config.js';
import { criarLeitor } from './idface.js';

const tela = createInterface({ input: process.stdin, output: process.stdout });
const config = lerConfig();

/** Enter mantém o que já estava; um traço apaga. */
async function perguntar(texto, campo, { segredo = false } = {}) {
  const atual = config[campo];
  const dica = atual ? ` [${segredo ? 'já preenchido' : atual}]` : '';
  const resposta = (await tela.question(`${texto}${dica}: `)).trim();
  if (resposta === '-') config[campo] = '';
  else if (resposta) config[campo] = resposta;
}

console.log('\nConfiguração do mini mercado');
console.log('Aperte Enter para manter ou pular. Digite - para apagar. As respostas ficam só neste computador.\n');
await perguntar('Nome da loja', 'nome_loja');
do {
  await perguntar('Senha da administração (8 letras ou mais)', 'senha_admin', { segredo: true });
} while (config.senha_admin.length < 8 && (console.log('A senha precisa de 8 letras ou mais.'), true));
await perguntar('Token de TESTES do Mercado Pago, para Pix e cartão (Enter para simular)', 'mercadopago_token', { segredo: true });
await perguntar('Token de TESTES do PagBank, só se quiser o Pix por ele (Enter para pular)', 'pagbank_token', { segredo: true });
if (config.pagbank_token && config.mercadopago_token) {
  do {
    await perguntar('Quem cobra o Pix, mercadopago ou pagbank', 'pix_por');
  } while (!['mercadopago', 'pagbank'].includes(config.pix_por) && (console.log('Digite mercadopago ou pagbank.'), true));
}
await perguntar('Endereço de rede do iDFace da entrada, como 192.168.0.129 (Enter para simular)', 'idface_entrada');
if (config.idface_entrada) {
  await perguntar('Endereço do iDFace da saída, se houver', 'idface_saida');
  await perguntar('Usuário do iDFace', 'idface_usuario');
  await perguntar('Senha do iDFace', 'idface_senha', { segredo: true });
}
tela.close();
config.idface_chave ||= randomBytes(16).toString('hex');
console.log(`\nConfiguração salva em ${salvarConfig(config)}`);

for (const [lado, endereco] of [['entrada', config.idface_entrada], ['saida', config.idface_entrada && config.idface_saida]]) {
  if (!endereco) continue;
  console.log(`\nLigando o leitor da ${lado === 'saida' ? 'saída' : 'entrada'} (${endereco})`);
  try {
    const leitor = criarLeitor({ endereco, usuario: config.idface_usuario, senha: config.idface_senha });
    const url = `http://${await leitor.enderecoLocal()}:${config.porta_leitor}/${config.idface_chave}/${lado}`;
    for (const passo of await leitor.configurar(url)) console.log(`${passo.ok ? 'certo ' : 'FALHOU'}  ${passo.nome}${passo.ok ? '' : `: ${passo.erro}`}`);
  } catch (erro) {
    console.log(`Não deu certo: ${erro.message} Confira o endereço e a senha e rode a instalação de novo.`);
  }
}
console.log('\nPronto. Para testar, abra o arquivo abrir.bat. Para o totem em tela cheia, abrir-totem.bat.');
