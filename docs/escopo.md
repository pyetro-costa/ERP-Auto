# Escopo da primeira versão

## Confirmado pelo Pyetro

- Todo produto tem código de barras, sem venda por peso. Pagamento só por Pix e cartão, sem dinheiro.

## Suposições (falta confirmar)

- Uma loja só.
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
| Pagamento | `metodos`, `aviso`, `cobrar`, `consultar`, `cancelar` e, em testes, `simular`. Pode haver uma operadora para cada forma. O `id` identifica a cobrança e a `referencia` é a da operadora |
| Nota fiscal | `emitir`. Precisa aceitar repetição da mesma venda sem emitir duas notas |
| Leitor facial | `sincronizar` (nome e código), `cadastrar` (rosto), `remover` (rosto) |

O leitor avisa o sistema por `portaria.identificar`, e as câmeras por `cameras.registrar`.

## A confirmar com os aparelhos e serviços reais

Escrito a partir da documentação e testado só com servidores de mentira:

- **PagBank:** dados do comprador em venda anônima (hoje vai o comprador de exemplo da documentação), cancelamento de Pix em espera e como simular o pagamento no ambiente de testes.
- **iDFace Pro:** ação que abre a porta (`sec_box`, id 65793), nomes dos ajustes aceitos, cadastro remoto e aviso do botão de saída.
- **Mercado Pago:** Pix e cartão usam a Point pela API de Orders, só com token de testes, na maquininha virtual ou na real. O Pix aparece na tela da maquininha; o PagBank fica como alternativa, com o QR Code na tela do totem. O Pyetro já comprou a máquina. Falta ligá-la ao sistema, cadastrar uma chave Pix na conta e ter a confirmação de que pode ficar sem atendente. As maquininhas PagBank do Pyetro não servem: o PlugPag para Windows não aceita novas integrações, e a Smart 2 exige um aplicativo Android aprovado.

## O que falta antes de vender

1. Validar PagBank e iDFace reais, homologar no PagBank com conta de CNPJ, e ligar cartão e câmeras.
2. NFC-e: certificado, dados fiscais de cada produto e regime da empresa, definidos com o contador.
3. Tirar as rotas `/api/simulador` do ar e criar usuários com senha própria.
4. Cópia de segurança automática fora do container e aviso no celular.
5. Devolução de venda pela administração.
6. Texto de autorização e prazo de guarda das imagens, revisados por advogado (LGPD).
