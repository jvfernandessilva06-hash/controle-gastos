// Testes de cartão de crédito: node tests/cards.test.js
const assert = require('assert');
const C = require('../android/app/src/main/assets/www/cards.js');
const P = require('../android/app/src/main/assets/www/parser.js');
const I = require('../android/app/src/main/assets/www/importer.js');

let fail = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
}
const d = (y, m, day, h = 12) => new Date(y, m - 1, day, h).getTime();
const card = { id: 'c1', name: 'Nubank', bank: 'Nubank', last4: '1234', limit: 5000, closeDay: 3, dueDay: 10, paid: {} };

test('Compra antes do fechamento cai na fatura do mês', () => {
  assert.strictEqual(C.invoiceKeyFor(card, d(2026, 12, 2)), '2026-12');
});
test('Compra no dia do fechamento ou depois vai para a próxima', () => {
  assert.strictEqual(C.invoiceKeyFor(card, d(2026, 12, 3)), '2027-01');
  assert.strictEqual(C.invoiceKeyFor(card, d(2026, 12, 28)), '2027-01');
});
test('Vencimento no mesmo mês ou no seguinte', () => {
  assert.strictEqual(C.dueDate(card, '2026-12').toDateString(), new Date(2026, 11, 10).toDateString());
  const c2 = Object.assign({}, card, { closeDay: 25, dueDay: 5 });
  assert.strictEqual(C.dueDate(c2, '2026-12').toDateString(), new Date(2027, 0, 5).toDateString());
});
test('Dia 31 em mês curto', () => {
  const c3 = Object.assign({}, card, { closeDay: 31, dueDay: 31 });
  assert.strictEqual(C.closeDate(c3, '2027-02').getDate(), 28);
});
test('Parcelas divididas em faturas seguidas, centavos fecham', () => {
  const p = C.parcels({ amount: 100, installments: 3, date: d(2026, 12, 5) }, card);
  assert.deepStrictEqual(p.map(x => [x.key, x.amount]), [['2027-01', 33.33], ['2027-02', 33.33], ['2027-03', 33.34]]);
});
test('Faturas, estorno abate e limite usado', () => {
  const now = d(2026, 12, 20);
  const txs = [
    { card: 'c1', type: 'expense', amount: 200, date: d(2026, 11, 20) },               // fatura 2026-12 (fechada, vence 10/12 -> paga por padrão)
    { card: 'c1', type: 'expense', amount: 300, installments: 3, date: d(2026, 12, 5) }, // 2027-01..03
    { card: 'c1', type: 'expense', amount: 50, date: d(2026, 12, 15) },                // 2027-01
    { card: 'c1', type: 'income', amount: 20, date: d(2026, 12, 16) },                 // estorno 2027-01
    { card: 'outro', type: 'expense', amount: 999, date: d(2026, 12, 15) }
  ];
  const inv = C.invoices(card, txs);
  assert.strictEqual(inv['2026-12'].total, 200);
  assert.strictEqual(inv['2027-01'].total, 130);
  assert.strictEqual(inv['2027-03'].total, 100);
  assert.strictEqual(C.status(card, '2026-12', now), 'paid');
  assert.strictEqual(C.status(card, '2027-01', now), 'open');
  assert.deepStrictEqual(C.usage(card, txs, now), { used: 330, available: 4670 });
  const unpaid = Object.assign({}, card, { paid: { '2026-12': false } });
  assert.strictEqual(C.status(unpaid, '2026-12', now), 'late');
  assert.strictEqual(C.usage(unpaid, txs, now).used, 530);
});
test('Fatura fechada ainda não vencida conta no limite', () => {
  assert.strictEqual(C.status(card, '2026-12', d(2026, 12, 6)), 'closed');
});
test('Escolher cartão pelo final ou pelo banco', () => {
  const cards = [card, { id: 'c2', bank: 'Inter', last4: '9999' }];
  assert.strictEqual(C.matchCard(cards, { last4: '9999', bank: 'Nubank' }).id, 'c2');
  assert.strictEqual(C.matchCard(cards, { bank: 'Nubank' }).id, 'c1');
  assert.strictEqual(C.matchCard(cards, { bank: 'Itaú' }), null);
  const multi = [{ id: 'i', bank: 'Inter', last4: '3322, 5511' }, { id: 'x', bank: 'Inter', last4: '5555' }];
  assert.strictEqual(C.matchCard(multi, { last4: '5511', bank: 'Inter' }).id, 'i');
});

test('Recorrentes: assinatura mensal sim, corridas de valor variado não', () => {
  const k = s => s.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const c = Object.assign({}, card, { id: 'r' });
  const txs = [
    { card: 'r', type: 'expense', amount: 110, desc: 'Claude.ai Subscription', category: 'Assinaturas', date: d(2026, 9, 20) },
    { card: 'r', type: 'expense', amount: 110, desc: 'CLAUDE.AI SUBSCRIPTION', category: 'Assinaturas', date: d(2026, 10, 20) },
    { card: 'r', type: 'expense', amount: 112.5, desc: 'Claude.ai Subscription', category: 'Assinaturas', date: d(2026, 11, 20) },
    { card: 'r', type: 'expense', amount: 55.9, desc: 'Academia Fit', category: 'Outros', date: d(2026, 10, 5) },
    { card: 'r', type: 'expense', amount: 55.9, desc: 'Academia Fit', category: 'Outros', date: d(2026, 11, 5) },
    { card: 'r', type: 'expense', amount: 6, desc: '99 Moto', category: 'Transporte', date: d(2026, 10, 6) },
    { card: 'r', type: 'expense', amount: 31, desc: '99 Moto', category: 'Transporte', date: d(2026, 11, 7) },
    { card: 'r', type: 'expense', amount: 600, installments: 3, desc: 'Loja', category: 'Compras', date: d(2026, 10, 1) }
  ];
  const r = C.recurring(c, txs, k, d(2026, 11, 25));
  assert.deepStrictEqual(r.map(x => [x.label.toLowerCase(), x.months]), [['claude.ai subscription', 3], ['academia fit', 2]]);
  assert.strictEqual(r[0].avg, 110.83);
  assert.strictEqual(r[0].inCurrent, true);
});

test('Corrida repetida várias vezes na fatura não é assinatura, mesmo com total parecido todo mês', () => {
  const c = { id: 'r', closeDay: 12, dueDay: 18 };
  const k = (s) => s.toLowerCase();
  const txs = [];
  [9, 10, 11].forEach((m) => [3, 5, 7, 9].forEach((day) => txs.push({ card: 'r', type: 'expense', amount: 9.5, desc: '99 Ride', category: 'Transporte', date: d(2026, m, day) })));
  assert.deepStrictEqual(C.recurring(c, txs, k, d(2026, 11, 25)), []);
});

function notif(pkg, text) { return P.parseNotification({ pkg, app: pkg, title: '', text, time: 0 }); }
test('Notificação de crédito com final do cartão', () => {
  const r = notif('com.nu.production', 'Compra de R$ 25,90 APROVADA em PADARIA para o cartão com final 1234.');
  assert.strictEqual(r.tx.credit, true); assert.strictEqual(r.tx.last4, '1234');
});
test('Débito e Pix não são cartão de crédito', () => {
  assert.ok(!notif('br.com.intermedium', 'Compra no débito de R$ 10,00 em LOJA aprovada.').tx.credit);
  assert.ok(!notif('com.nu.production', 'Você enviou um Pix de R$ 50,00 para João.').tx.credit);
});
test('Compra parcelada: valor total e número de parcelas', () => {
  const a = notif('com.nu.production', 'Compra parcelada de R$ 300,00 em 3x APROVADA em MAGAZINE LUIZA para o cartão com final 1234.');
  assert.deepStrictEqual([a.tx.amount, a.tx.installments, a.tx.desc], [300, 3, 'Magazine Luiza']);
  const b = notif('com.itau', 'Compra aprovada em 10x de R$ 150,00 no cartão final 4321 em LOJA DE MOVEIS.');
  assert.deepStrictEqual([b.tx.amount, b.tx.installments], [1500, 10]);
});
test('Fatura importada marca crédito e reconhece parcela', () => {
  const csv = 'date,title,amount\n2026-11-03,Magazine Luiza - Parcela 2/3,100.00\n2026-11-04,Uber *Trip,18.40';
  const t = I.toTransactions(I.parseFile(csv, 'nubank.csv')).transactions;
  assert.deepStrictEqual([t[0].credit, t[0].parcel, t[0].desc], [true, { k: 2, n: 3 }, 'Magazine Luiza']);
  assert.strictEqual(t[1].parcel, undefined);
});

// Cartão que fecha dia 12 e vence dia 18, com pagamento antecipado durante o mês
const inter = { id: 'ci', name: 'Crédito', bank: 'Inter', last4: '7788', limit: 900, closeDay: 12, dueDay: 18, paid: {} };
const buy = (day, m, v) => ({ card: 'ci', credit: true, type: 'expense', amount: v, date: d(2026, m, day) });
const pay = (day, m, v, key) => ({ type: 'expense', amount: v, date: d(2026, m, day), account: 'a1', billPay: Object.assign({ card: 'ci' }, key ? { key } : {}) });

test('Pagamento antes do vencimento vai para a fatura fechada; depois, para a aberta (antecipação)', () => {
  assert.strictEqual(C.payKeyFor(inter, d(2026, 11, 15)), '2026-11'); // fechou 12/11, vence 18/11
  assert.strictEqual(C.payKeyFor(inter, d(2026, 11, 7)), '2026-11');  // aberta (fecha 12/11), anterior já venceu
  assert.strictEqual(C.payKeyFor(inter, d(2026, 11, 25)), '2026-12');
});
test('Antecipação desconta da fatura e libera o limite na hora', () => {
  const txs = [buy(20, 10, 300), buy(5, 11, 292.13), pay(7, 11, 101.40), pay(7, 11, 401.43)];
  const inv = C.invoices(inter, txs)['2026-11'];
  assert.deepStrictEqual([inv.total, inv.paid, inv.rest], [592.13, 502.83, 89.30]);
  assert.strictEqual(C.usage(inter, txs, d(2026, 11, 8)).used, 89.3);
  assert.strictEqual(C.status(inter, '2026-11', d(2026, 11, 8), inv), 'open');
  assert.strictEqual(C.status(inter, '2026-11', d(2026, 11, 14), inv), 'closed'); // ainda falta R$ 89,30
});
test('Fatura paga pelos pagamentos registrados', () => {
  const txs = [buy(20, 10, 100), pay(15, 11, 100)];
  const inv = C.invoices(inter, txs)['2026-11'];
  assert.strictEqual(C.status(inter, '2026-11', d(2026, 11, 15, 13), inv), 'paid');
  assert.strictEqual(C.usage(inter, txs, d(2026, 11, 15, 13)).used, 0);
});
test('Pagamento não vira compra do cartão', () => {
  const inv = C.invoices(inter, [pay(15, 11, 50, '2026-11')])['2026-11'];
  assert.deepStrictEqual([inv.items.length, inv.total, inv.paid], [0, 0, 50]);
});

console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
