# Ligar a Point Smart 2 ao totem

Faça primeiro a [instalação no Windows](instalar.md). Nesta fase o sistema só aceita token de testes, e nenhum cartão ou Pix é cobrado. Não use a maquininha do totem para vendas de verdade enquanto isso.

1. **Crie a aplicação.** Em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app), crie uma aplicação do tipo **Point**. Com o ambiente **Teste** selecionado, clique em **Ativar credenciais**. Depois abra **Credenciais** no menu e copie o **Access Token**.
2. **Crie a loja e o caixa** na conta do Mercado Pago, seguindo o [guia oficial](https://www.mercadopago.com.br/developers/pt/docs/mp-point/configure-terminal). Cada caixa aceita uma maquininha só.
3. **Ligue a maquininha.** Conecte-a ao Wi-Fi, leia o QR Code da tela dela com o aplicativo do Mercado Pago e escolha a loja e o caixa. O guia recomenda que ela fique ligada às credenciais de teste.
4. **Rode `instalar.bat`** e cole o token. O sistema confere se ele é mesmo de testes, mostra as maquininhas da conta e liga a que você escolher.
5. **Desligue e ligue a maquininha.** Em **Mais opções > Configurações > Modo de vinculação**, ela deve mostrar **Ponto de venda (PDV)**. Os nomes podem mudar um pouco.
6. **Teste.** Feche a janela "ERP Auto" e abra `abrir.bat`. No totem, passe um produto e escolha a forma de pagamento: o valor deve aparecer na maquininha. **Não passe cartão nem pague o Pix.** Use os botões **Aprovar pagamento** e **Recusar** do totem.

## Se algo der errado

- **Nenhuma maquininha ligada a esta conta:** ela está em outra conta ou sem loja e caixa. Refaça os passos 2 e 3.
- **Não consegui confirmar que o token é de testes:** você pode ter copiado o de produção, ou o ambiente de testes está ocupado. Confira e tente de novo em 15 minutos.
- **O valor não aparece:** confira o Wi-Fi e o modo PDV do passo 5.

## Para cobrar de verdade, depois

Faltam a nota fiscal real, uma chave Pix na conta, as credenciais de produção e a confirmação do Mercado Pago de que a maquininha pode ficar sem atendente.
