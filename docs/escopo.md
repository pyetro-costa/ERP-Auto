# Escopo da primeira versão

## Suposições (confirmar com o Pyetro)

- Uma loja só, e todo produto tem código de barras. Nada é vendido por peso.
- Só Pix e cartão, sem dinheiro.
- O dono cadastra os clientes. O autocadastro pelo celular fica para depois.
- O sistema roda no container e grava no próprio local. A queda da internet para o pagamento, mas não a porta nem o registro.

## Regras que já valem

- A saída sempre abre, mesmo para quem está bloqueado ou não foi reconhecido. A porta real também precisa de um botão físico que funcione sem o sistema.
- O rosto é opcional, só para maiores de 18 anos, com autorização e botão de apagar. O código de 6 números é a alternativa. O banco guarda só a referência do cadastro no leitor, nunca a foto.
- Produto 18+ só passa com cliente identificado e idade confirmada no cadastro.
- Com uma pessoa na loja, a compra é ligada a ela. Com mais de uma, só se ela digitar o código.
- O estoque baixa quando o pagamento é aprovado, uma vez só, mesmo que a operadora repita a resposta.
- Se a operadora não responde, a compra fica travada até o pagamento ser cancelado lá. Isso evita cobrar duas vezes.
- Sem SEFAZ, a venda é concluída e a nota fica na fila.
- Visita "sem compra" é um aviso para olhar a câmera, não uma acusação.

## Trocar os simulados pelos reais

Cada equipamento é um objeto com poucos métodos (modelo em `nucleo/simulados.js`):

| Peça | Métodos |
| --- | --- |
| Pagamento | `cobrar`, `consultar`, `cancelar`. O `id` serve de chave para não repetir a cobrança |
| Nota fiscal | `emitir`. Precisa aceitar repetição da mesma venda sem emitir duas notas |
| Leitor facial | `cadastrar`, `remover` |
| Porta | `abrir` |

O leitor avisa o sistema por `portaria.identificar`, e as câmeras por `cameras.registrar`.

## O que falta antes de vender

1. Ligar pagamento, leitor, porta e câmeras, com autenticação de cada aparelho.
2. NFC-e: certificado, dados fiscais de cada produto e regime da empresa, definidos com o contador.
3. Tirar as rotas `/api/simulador` do ar e criar usuários com senha própria.
4. Cópia de segurança automática fora do container e aviso no celular.
5. Devolução de venda pela administração.
6. Texto de autorização e prazo de guarda das imagens, revisados por advogado (LGPD).
