# Instalar no Windows

Serve para o computador de testes e para o totem. O sistema ainda está em teste: não use para vender.

1. Instale o Node.js: em https://nodejs.org, baixe a versão **LTS** e avance até o fim.
2. Baixe o [sistema em ZIP](https://github.com/pyetro-costa/ERP-Auto/archive/refs/heads/claude/project-thread-fyttj9.zip), clique nele com o botão direito e escolha **Extrair tudo**.
3. Na pasta extraída, abra **instalar.bat**. Ele pergunta o nome da loja, uma senha para a administração, o token de testes do Mercado Pago (Pix e cartão), o do PagBank, se quiser o Pix por ele, e o endereço do iDFace. Aperte Enter no que ainda não tiver: essa parte fica simulada.
4. Abra **abrir.bat**. O navegador mostra a porta, o totem e a administração.

Se o Windows avisar que protegeu o computador, clique em **Mais informações** e **Executar assim mesmo**. Se perguntar sobre a rede para o Node.js, permita em **redes privadas**: o iDFace precisa disso.

Para usar a maquininha do Mercado Pago, siga depois [docs/maquininha.md](maquininha.md).

## Totem em tela cheia

Abra **abrir-totem.bat**. Para sair, aperte `Alt+F4`. Para abrir sozinho ao ligar, aperte `Windows+R`, digite `shell:startup`, dê Enter e coloque ali um atalho para o arquivo.

O leitor de código de barras precisa estar no modo teclado USB, com Enter no fim de cada leitura.

## Onde ficam os dados

Vendas, senhas e tokens ficam em `%LOCALAPPDATA%\ERP-Auto`, fora da pasta do sistema. Para atualizar, feche a janela "ERP Auto", extraia o ZIP novo e abra por ele. Para cópia de segurança, feche o sistema e copie essa pasta. Não mande essa pasta para ninguém nem para o GitHub.

## iDFace

O leitor e o computador precisam estar na mesma rede, os dois com endereço fixo. Se o endereço do computador mudar, rode **instalar.bat** de novo. Troque a senha de fábrica do leitor antes de ligá-lo.

O instalador mostra "certo" ou "FALHOU" para cada ajuste. Se **"Não guardar a foto depois do cadastro"** falhar, não cadastre rostos ainda.
