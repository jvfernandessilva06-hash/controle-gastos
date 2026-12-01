# Controle de Gastos

App Android pessoal de controle de gastos. A tela é web (HTML/JS) dentro de um WebView, e um serviço em Java lê as notificações dos bancos e cria os lançamentos sozinho. Os dados ficam só no celular.

## Onde está cada coisa
- `android/app/src/main/assets/www/`: a tela do app. `app.js` é o principal; `parser.js` lê as notificações, `importer.js` importa extratos (OFX, CSV e fatura em PDF), `pdftext.js` tira o texto de PDF sem biblioteca, `receipt.js` lê comprovantes de Pix, `cards.js` cuida dos cartões e faturas, `pay.js` dos pagamentos, `summary.js` faz o resumo do mês e as análises dos Relatórios.
- `MELHORIAS.md`: a lista de melhorias que o usuário está juntando.
- `android/app/src/main/java/br/com/controlegastos/`: a parte nativa (leitor de notificações, armazenamento, atalho "Lançar gasto").
- `site/`: o site, que só serve para baixar o APK.
- `tests/`: testes em Node, sem dependências.

## Rodar e testar
- Testes: `node tests/<nome>.test.js`, um por arquivo (o CI roda todos).
- Ver a tela no navegador: preview `app-ui` (porta 5173). O site é o preview `site` (porta 5174).
- O APK só é compilado no GitHub Actions; aqui não tem Android SDK.

## Publicação
- Cada push na `main` roda os testes, gera o APK assinado (versão `1.0.<número do build>`) e publica o site no GitHub Pages.
- **A versão não está escrita em nenhum arquivo:** é o número do último build. Para saber a versão atual, rode `gh run list --limit 1` (e `git log --oneline -5` para ver o que mudou). Nunca diga a versão de memória.
- Só faça push quando o usuário pedir.

## Regras que nunca podem ser esquecidas
- **O repositório é público.** Nunca commite extratos, saldos, nomes ou finais reais de cartão. Os testes usam os finais fictícios 7788, 5511 e 3322. Protótipos com dados reais ficam em `variantes/` (ignorada pelo git) ou fora do repositório. Confira o `git status` antes de cada commit.
- Chave de assinatura (`*.jks`, `chave-assinatura/`) nunca vai para o git.
- Notificação que não é transação (aviso, propaganda, saldo) não pode virar lançamento.
- Transferência entre contas próprias fica fora dos totais de gasto e de receita.
- Pagamento (ou antecipação) da fatura do cartão (`billPay`) sai do saldo da conta, mas nunca conta como gasto: as compras do cartão já contaram.
- Fatura real em PDF só para teste local em `variantes/`; os testes usam faturas fictícias.
- A conta escolhida no topo filtra o app inteiro.
- Ao mudar o formato dos dados salvos, faça migração automática: o usuário não pode perder dados ao atualizar.
- O usuário junta melhorias e pede tudo de uma vez. Anote cada uma e só implemente quando ele mandar.
