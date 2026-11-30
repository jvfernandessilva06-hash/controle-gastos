// Avisos de banco que NÃO são transação (propaganda, resumo, cobrança, valor futuro...) e transações reais parecidas: node tests/avisos.test.js
// Textos fictícios.
const P = require('../android/app/src/main/assets/www/parser.js');
const NU = 'com.nu.production', IN = 'br.com.intermedium', PP = 'com.picpay', MP = 'com.mercadopago.wallet', C6 = 'com.c6bank.app', IT = 'com.itau', BB = 'br.com.bb.android', CX = 'br.gov.caixa.tem';
// [pkg, título, texto, esperado: null (ignorar) ou 'expense'/'income'/'saving']
const cases = [
  // ---- NÃO são transações ----
  [NU, 'Empréstimo', 'Você tem até R$ 15.000,00 disponíveis para empréstimo com taxas a partir de 1,9% a.m.', null],
  [IN, 'Antecipe seu FGTS', 'Antecipe até R$ 3.200,00 do seu FGTS agora mesmo.', null],
  [NU, 'Seu limite aumentou!', 'Seu limite do cartão agora é de R$ 5.000,00.', null],
  [IN, 'Limite', 'Você recebeu um aumento de limite! Agora você tem R$ 6.000,00 de limite.', null],
  [NU, 'Resumo do mês', 'Em novembro você gastou R$ 2.345,67 no cartão de crédito.', null],
  [IN, 'Seus gastos', 'Seus gastos da semana somaram R$ 312,40.', null],
  [PP, 'Cobrança Pix', 'Maria Teste te enviou uma cobrança de R$ 50,00.', null],
  [NU, 'Pedido de Pix', 'João Teste pediu um Pix de R$ 30,00 para você.', null],
  [NU, 'Pix em análise', 'Seu Pix de R$ 200,00 está em análise e será concluído em breve.', null],
  [IN, 'Pix não concluído', 'Seu Pix de R$ 80,00 não foi concluído. O valor voltou para sua conta.', null],
  [IN, 'Salário', 'Seu salário de R$ 2.500,00 cai amanhã! Já pode se programar.', null],
  [IT, 'Itaú', 'Seu salário de R$ 3.100,00 será creditado no dia 5.', null],
  [NU, 'Cashback disponível', 'Você tem R$ 12,50 de cashback disponível para resgatar.', null],
  [NU, 'Indique e ganhe', 'Ganhe R$ 20,00 para cada amigo que você indicar!', null],
  [IN, 'Black Friday', 'Até R$ 500,00 de desconto em eletrônicos no Inter Shop.', null],
  [MP, 'Mercado Pago', 'Seu dinheiro pode render mais! Invista a partir de R$ 1,00.', null],
  [C6, 'C6 Bank', 'Fatura de R$ 1.234,00 vence em 3 dias.', null],
  [NU, 'Boleto', 'Você tem um novo boleto de R$ 89,90 da CLARO para pagar (DDA).', null],
  [NU, 'Parcele sua fatura', 'Parcele sua fatura de R$ 2.000,00 em até 12x.', null],
  [BB, 'BB', 'Compra de R$ 150,00 aguardando sua confirmação no app.', null],
  [IN, 'Seguro', 'Proteja seu celular por R$ 9,90/mês. Contrate já!', null],
  [NU, 'Meta', 'Faltam R$ 300,00 para você bater sua meta de dezembro.', null],
  [IN, 'Consórcio', 'Cartas de crédito de até R$ 100.000,00 no consórcio Inter.', null],
  [CX, 'Caixa Tem', 'O Bolsa Família de R$ 600,00 estará disponível dia 18.', null],
  [NU, 'Economia', 'Você economizou R$ 35,00 com cashback este mês.', null],
  // ---- SÃO transações (não podem deixar de entrar) ----
  [NU, 'Compra aprovada', 'Compra de R$ 49,90 APROVADA em LOJAS OFERTA para o cartão com final 1234.', 'expense'],
  [IN, 'Pix recebido', 'Você recebeu um Pix de R$ 120,00 de Maria Teste.', 'income'],
  [NU, 'Pix enviado', 'Você enviou um Pix de R$ 75,00 para João Teste.', 'expense'],
  [IN, 'Empréstimo', 'Parcela do empréstimo de R$ 320,00 debitada da sua conta.', 'expense'],
  [IT, 'Itaú', 'Salário de R$ 3.100,00 creditado na sua conta.', 'income'],
  [NU, 'Cashback', 'Você recebeu R$ 5,00 de cashback.', 'income'],
  [PP, 'PicPay', 'Você pagou R$ 18,00 para Padaria Teste.', 'expense'],
  [NU, 'Pagamento', 'Pagamento de boleto de R$ 89,90 realizado com sucesso.', 'expense'],
  [IN, 'Débito automático', 'Débito automático de R$ 120,00 da CLARO realizado.', 'expense'],
  [MP, 'Mercado Pago', 'Você recebeu R$ 40,00 de Ana Teste.', 'income'],
  [C6, 'C6 Bank', 'Compra aprovada de R$ 22,00 em UBER no cartão final 9999.', 'expense'],
  [NU, 'Transferência', 'Transferência de R$ 300,00 recebida de Empresa Teste.', 'income'],
];
let bad = 0;
for (const [pkg, title, text, want] of cases) {
  const r = P.parseNotification({ pkg, app: pkg, title, text, time: Date.now() }, {});
  const got = r.ok ? r.tx.type : null;
  if (got !== want) { bad++; console.log('ERRADO', JSON.stringify(title + ' | ' + text), '=> esperado', want, 'veio', got, r.ok ? '' : '(' + r.reason + ')'); }
}
console.log(bad ? `\n${bad} falha(s)` : `\nTodos os testes passaram (${cases.length} avisos)`);
process.exit(bad ? 1 : 0);
