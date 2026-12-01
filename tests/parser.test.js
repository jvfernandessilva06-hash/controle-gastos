// Testes do reconhecimento de notificações: node tests/parser.test.js
const assert = require('assert');
const P = require('../android/app/src/main/assets/www/parser.js');

const cases = [
  // [pacote, título, texto, tipo esperado|null, valor, descrição, categoria]
  ['com.nu.production', 'Compra aprovada', 'Compra de R$ 25,90 APROVADA em PADARIA PAO QUENTE para o cartão com final 1234.', 'expense', 25.9, 'Padaria Pao Quente', 'Alimentação'],
  ['com.nu.production', 'Transferência recebida', 'Você recebeu uma transferência de R$ 150,00 de Maria Silva.', 'income', 150, 'Maria Silva', 'Pix/Transferência'],
  ['com.nu.production', 'Pix enviado', 'Você enviou um Pix de R$ 50,00 para João Pereira.', 'expense', 50, 'João Pereira', 'Pix/Transferência'],
  ['com.nu.production', 'Fatura fechada', 'Sua fatura fechou no valor de R$ 1.234,56. Vence dia 10.', null],
  ['br.com.intermedium', 'Compra no crédito', 'Compra de R$ 89,90 aprovada no cartão final 5678 em IFOOD *RESTAURANTE.', 'expense', 89.9, 'Ifood Restaurante', 'Alimentação'],
  ['com.c6bank.app', 'C6 Bank', 'Compra aprovada de R$ 12,50 em UBER *TRIP no cartão final 9999.', 'expense', 12.5, 'Uber Trip', 'Transporte'],
  ['com.picpay', 'PicPay', 'Você pagou R$ 30,00 para Carlos Souza.', 'expense', 30, 'Carlos Souza', 'Pix/Transferência'],
  ['com.itau', 'Itaú', 'Compra aprovada no seu cartão final 4321 de R$ 210,35 em POSTO SHELL. Limite disponível R$ 3.000,00', 'expense', 210.35, 'Posto Shell', 'Combustível'],
  ['com.bradesco', 'Bradesco', 'Compra recusada R$ 500,00 em LOJA X', null],
  ['br.com.bb.android', 'BB', 'Pix recebido: R$ 1.200,00 de EMPRESA LTDA', 'income', 1200, 'Empresa Ltda', 'Pix/Transferência'],
  ['br.com.gabba.Caixa', 'CAIXA', 'Saque de R$ 100,00 realizado', 'expense', 100, 'Saque', 'Outros'],
  ['com.nu.production', 'Nubank', 'Seu limite disponível agora é de R$ 2.000,00', null],
  ['com.whatsapp', 'Fulano', 'me passa os R$ 20 do lanche', null],
  ['br.com.intermedium', 'Pix agendado', 'Seu Pix de R$ 80,00 está agendado para amanhã', null],
  ['com.nu.production', 'Compra aprovada', 'Compra de R$ 39,90 APROVADA em NETFLIX.COM para o cartão com final 1234.', 'expense', 39.9, 'Netflix', 'Assinaturas'],
  ['com.nu.production', 'Estorno', 'Estorno de R$ 25,90 de AMAZON recebido.', 'income', 25.9, 'Amazon', 'Estorno'],
  ['com.mercadopago.wallet', 'Mercado Pago', 'Pagamento de R$ 45 aprovado em DROGASIL', 'expense', 45, 'Drogasil', 'Saúde'],
  ['br.com.intermedium', 'Meu Porquinho', 'Você guardou R$ 200,00 no Meu Porquinho.', 'saving', 200, 'Meu Porquinho', 'Reserva de emergência'],
  ['br.com.intermedium', 'Resgate', 'Resgate de R$ 50,00 do Meu Porquinho realizado.', 'saving', 50, 'Meu Porquinho', 'Reserva de emergência'],
  ['br.com.intermedium', 'Compra aprovada', 'Compra no crédito de R$ 9,80 aprovada em 99 MOTO no cartão final 5511.', 'expense', 9.8, '99 Moto', 'Transporte'],
  ['br.com.intermedium', 'Compra aprovada', 'Compra de R$ 12,40 aprovada em DL*99 TECNOLOGIA no cartão final 3322.', 'expense', 12.4, 'Dl 99 Tecnologia', 'Transporte'],
  ['br.com.intermedium', 'Compra no crédito', 'Olá, Joao. Você acaba de comprar R$ 11,00 em DL*99 RIDE. A compra foi no crédito nacional, com o cartão final 4269.', 'expense', 11, 'Dl 99 Ride', 'Transporte'],
  // Propaganda do banco não é gasto ("pré-aprovado" não é "compra aprovada")
  ['br.com.intermedium', 'Samsung em oferta!', 'Você tem R$ 4.500,00 pré-aprovados no Crediário Digital para garantir seu produto com condições especiais.', null],
  ['br.com.intermedium', 'R$ 4.500,00 na conta', 'Seu crédito extra continua pré-aprovado no Inter. Aproveite!', null],
  ['br.com.intermedium', 'Inter Shop', 'Você tem R$ 4.500,00 para comprar no Inter Shop', null],
  ['com.nu.production', 'Empréstimo disponível', 'Você tem até R$ 10.000,00 disponíveis para empréstimo. Simule agora.', null],
  ['br.com.intermedium', 'Cashback', 'Você recebeu R$ 5,00 de cashback da compra na Amazon.', 'income', 5, 'cashback da compra na Amazon', 'Estorno'],
];

let fail = 0;
for (const [pkg, title, text, type, amount, desc, cat] of cases) {
  const r = P.parseNotification({ pkg, app: pkg, title, text, time: 0 });
  try {
    if (type === null) {
      assert.strictEqual(r.ok, false, 'deveria ser ignorada');
    } else {
      assert.ok(r.ok, 'deveria ser registrada: ' + r.reason);
      assert.strictEqual(r.tx.type, type);
      assert.strictEqual(r.tx.amount, amount);
      assert.strictEqual(r.tx.desc, desc);
      assert.strictEqual(r.tx.category, cat);
    }
    console.log('ok   ', text);
  } catch (e) {
    fail++;
    console.log('FALHA', text, '\n      ', e.message);
  }
}
assert.strictEqual(P.parseBRL('1.234,56'), 1234.56);
assert.strictEqual(P.parseBRL('25'), 25);
console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
