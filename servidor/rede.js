import { createServer } from 'node:net';

/** Diz se quem responde neste endereço é este sistema, e não outro programa do computador. */
export async function sistemaNoAr(porta) {
  try {
    const resposta = await fetch(`http://127.0.0.1:${porta}/api/config`, { signal: AbortSignal.timeout(2000) });
    return (await resposta.json()).sistema === 'erp-auto';
  } catch {
    return false;
  }
}

const livre = (porta, endereco) => new Promise((ok) => {
  const teste = createServer();
  teste.once('error', () => ok(false));
  teste.listen({ port: porta, host: endereco, exclusive: true }, () => teste.close(() => ok(true)));
});

/** Fica com a porta desejada ou com a próxima que nenhum outro programa usa. */
export async function escolherPorta(desejada) {
  for (let porta = desejada; porta < desejada + 100; porta++) {
    // No Windows, um programa em todos os endereços e outro só no local podem dividir a mesma porta.
    if (await livre(porta, '0.0.0.0') && await livre(porta, '127.0.0.1')) return porta;
  }
  throw new Error(`Não achei porta de rede livre a partir de ${desejada}.`);
}
