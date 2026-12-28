# ERP Auto

Sistema da Coroados To Go, um mini mercado sem atendente em container: porta com rosto ou código, totem de autoatendimento, estoque, vendas, visitas e câmeras.

**Em teste, ainda não serve para vender.** Nota fiscal e câmeras são simuladas. Pix e cartão usam o ambiente de testes do Mercado Pago (ou do PagBank, só para o Pix) e a porta usa o iDFace, quando configurados; sem isso, também são simulados.

## Como abrir

No Windows, siga [docs/instalar.md](docs/instalar.md). Em outros sistemas, com [Node.js](https://nodejs.org) 22.13 ou mais novo:

```sh
npm run exemplo    # loja com dados inventados, some ao fechar
npm run instalar   # configura senha, PagBank e iDFace
npm start          # abre a loja
npm test           # testes
```

Abra o endereço que aparece no terminal.

Senhas e tokens ficam na pasta de dados do computador (`servidor/config.js`), nunca no repositório.

## Como é feito

- `nucleo/`: regras da loja. Não depende de marca, de Node nem de navegador.
- `servidor/`: servidor, banco SQLite, PagBank (`pagbank.js`), Mercado Pago (`mercadopago.js`) e iDFace (`idface.js`).
- `web/`: telas da porta, do totem e da administração.
- `demo/`: a mesma loja rodando inteira no navegador, para mostrar.

As decisões e o que falta estão em [docs/escopo.md](docs/escopo.md).
