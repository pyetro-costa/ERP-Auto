# ERP Auto

Sistema de um mini mercado sem atendente, em container: porta com rosto ou código, totem de autoatendimento, estoque, vendas, visitas e câmeras.

**Primeira versão. Pagamento, nota fiscal, leitor facial, porta e câmeras são simulados. Ainda não serve para vender.**

## Como abrir

Precisa do [Node.js](https://nodejs.org) 22.13 ou mais novo. Não há mais nada para instalar.

```sh
npm run exemplo   # loja com dados inventados, some ao fechar
npm start         # loja vazia, grava em dados/loja.db
npm test          # testes
```

Abra http://localhost:3000. A senha da administração aparece no terminal.

| Variável | Para quê | Padrão |
| --- | --- | --- |
| `SENHA_ADMIN` | Senha da administração | uma nova a cada início |
| `NOME_LOJA` | Nome no totem e na porta | Mini Mercado |
| `PORTA`, `ENDERECO` | Onde o sistema atende | 3000, só neste computador |
| `FUSO` | Fuso que define o "hoje" das vendas | America/Sao_Paulo |

Senhas e chaves ficam em variáveis de ambiente, nunca no repositório.

## Como é feito

- `nucleo/`: regras da loja. Não depende de marca, de Node nem de navegador.
- `servidor/`: servidor e banco SQLite, no computador do próprio container.
- `web/`: telas da porta, do totem e da administração.
- `demo/`: a mesma loja rodando inteira no navegador, para mostrar.

As decisões e o que falta estão em [docs/escopo.md](docs/escopo.md).
