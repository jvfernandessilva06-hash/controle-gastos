# Melhorias para depois

Ideias e pendências do app. Ao aplicar uma, apague daqui no mesmo commit.

## Pendências

### 1. Levar pro `main` a correção do registro automático
A correção está no branch `ccr-dc9ee71d-ckmh5m` (commit "Registro automático volta sozinho quando o Android solta o serviço").

- **Problema:** depois de atualizar o app, o Android às vezes desconecta o leitor de notificações sem desligar a permissão, e nada mais é registrado. Em 01/12 isso foi resolvido na mão, desligando e religando o acesso às notificações.
- **O que muda:** o serviço sabe se está conectado e pede para religar se cair. Ao abrir o app com a permissão ligada e o serviço desconectado, o app força o Android a religar. Se uma notificação der erro, as outras da fila não somem mais.
- **Falta:** a parte Java não foi compilada. Fazer o merge no `main` (o build roda lá), instalar o APK e conferir se as compras continuam entrando sozinhas.

### 2. Trocar de mês sozinho na virada da meia-noite
- **Problema:** o mês mostrado no Início (`cursor`, em `app.js`) só é escolhido quando o app abre do zero. Se o app estava aberto antes da meia-noite do dia 1º, ele continua no mês anterior. Quando reinicia, o mês novo aparece vazio e parece que os lançamentos sumiram.
- **Ideia:** no `onNativeEvent('resume')`, se o mês do `cursor` era o mês atual da última vez e o mês mudou, avançar o `cursor` para o mês novo. Se o usuário estava olhando um mês antigo de propósito, não mexer.
- **Extra:** no começo do mês, mostrar algo como "Novo mês! Ver resumo de novembro →" em vez de só "Nada lançado neste mês."

## Ideias novas

### 3. Resumo do mês que passou
Uma tela (ou card no Início no começo do mês) que explica o mês anterior em linguagem simples, por exemplo:

> Em novembro você ganhou **R$ 3.200,00** e gastou **R$ 2.247,66**, sobrando **R$ 952,34**.
> O dia que você mais gastou foi **sexta, 14/11 (R$ 312,50)**, com destaque para o Supermercado Bom Preço.
> A categoria que mais pesou foi **Pix/Transferência (30,7%)**, seguida de Alimentação (27,8%).
> O lugar onde você mais gastou foi **iFood**, com 9 compras e R$ 380,00 no total.
> Em comparação com outubro, você gastou **12% a menos**.

O que mostrar:
- **Ganhos x gastos:** total de entradas, total de saídas e quanto sobrou (ou faltou). Quanto foi guardado na reserva.
- **Dia que mais gastou:** data, valor e os lançamentos daquele dia.
- **Categorias:** as 3 que mais pesaram, com percentual.
- **Locais:** os estabelecimentos onde mais gastou, por valor e por número de compras.
- **Comparação com o mês anterior:** gastou mais ou menos, e quais categorias subiram ou caíram.
- **Cartão:** valor da fatura do mês e parcelas que continuam no mês seguinte.
- **Curiosidades (opcional):** maior compra, quantos dias sem gastar, gasto médio por dia, assinaturas recorrentes.

Onde encaixar no código:
- Reaproveitar `counted()` (o que conta nos totais), `savedIn()` (reserva) e as contas que `renderReports()`/`renderDaily()` já fazem para categorias e dias.
- Respeitar a conta escolhida no topo (`inScope`), como o resto do app.
- Pode ser uma aba em Relatórios ("Resumo do mês") e um card no Início nos primeiros dias do mês, ligado à melhoria 2.
- Notificação opcional no dia 1º: "Seu resumo de novembro está pronto".
- Fazer o texto ser gerado por funções puras (recebem a lista de lançamentos e devolvem o resumo) para dar para testar em `tests/`.
