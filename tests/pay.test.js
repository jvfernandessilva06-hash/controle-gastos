// Testes de contas, cartões, compras repetidas e transferências: node tests/pay.test.js
const assert = require('assert');
const P = require('../android/app/src/main/assets/www/parser.js');
const Pay = require('../android/app/src/main/assets/www/pay.js');

let fail = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
}
const T0 = new Date(2026, 10, 29, 20, 49).getTime();
const st = {
  cards: [{ id: 'cInter', bank: 'Inter', last4: '3322, 5511', closeDay: 12, dueDay: 18, account: 'inter' }],
  accounts: [
    { id: 'inter', name: 'Inter', kind: 'bank', bankName: 'Inter', group: 'personal', balance: { value: 100, date: T0 - 86400000 } },
    { id: 'nu', name: 'Nubank Empresa', kind: 'bank', bankName: 'Nubank', group: 'business' },
    { id: 'ifood', name: 'iFood', kind: 'wallet', pkg: 'br.com.brainweb.ifood', group: 'personal' },
    { id: 'caju', name: 'Caju Alimentação', kind: 'voucher', last4: '7788', balance: { value: 64.34, date: T0 - 86400000 } }
  ],
  appRules: {},
  defaultAccount: 'inter'
};
function notif(pkg, app, title, text, dt) {
  const r = P.parseNotification({ pkg, app, title, text, time: T0 + (dt || 0) }, { appRules: st.appRules });
  assert.ok(r.ok, r.reason);
  r.tx.pkg = pkg;
  return Pay.resolvePayment(r.tx, st);
}
const CAJU = ['br.com.caju.app', 'Caju', 'Pagamento aprovado', 'Compra de R$ 64,00 em Pastelaria Teste APROVADA no CRÉDITO, seu saldo em ALIMENTAÇÃO é R$ 0,34.'];
const WALLET = ['com.google.android.apps.walletnfcrel', 'Carteira', 'PASTELARIA TESTE', 'R$64.00 with Caju Crédito ••7788'];

test('Cada banco vai para a sua conta (pelo app que avisou)', () => {
  assert.strictEqual(notif('br.com.intermedium', 'Inter', 'Pix enviado', 'Você enviou um Pix de R$ 50,00 para João.').account, 'inter');
  assert.strictEqual(notif('com.nu.production', 'Nubank', 'Compra no débito', 'Compra no débito de R$ 12,00 em PADARIA aprovada.').account, 'nu');
});
test('Caju vai para a conta do vale, não para o crédito', () => {
  const t = notif(...CAJU);
  assert.deepStrictEqual([t.account, t.card, t.credit, t.desc], ['caju', undefined, undefined, 'Pastelaria Teste']);
});
test('Crédito vai para o cartão (e não mexe no saldo da conta)', () => {
  const t = notif('br.com.intermedium', 'Inter', 'Compra', 'Compra de R$ 9,00 aprovada em DL*99 RIDE no cartão final 5511.');
  assert.deepStrictEqual([t.card, t.credit, t.account], ['cInter', true, undefined]);
  assert.strictEqual(Pay.effectOn(t, 'inter'), 0);
});
test('Carteira digital: acha conta ou cartão pelo final', () => {
  assert.strictEqual(notif(...WALLET).account, 'caju');
  const c = notif('com.google.android.apps.walletnfcrel', 'Carteira', '99 RIDE', 'R$9.00 with Inter Mastercard ••5511');
  assert.deepStrictEqual([c.card, c.credit], ['cInter', true]);
});
test('Carteira + Caju da mesma compra = um lançamento só (em qualquer ordem)', () => {
  for (const order of [[WALLET, CAJU], [CAJU, WALLET]]) {
    const txs = [];
    order.forEach((n, i) => {
      const t = notif(...n, i * 20000);
      const twin = Pay.findTwin(t, txs);
      if (twin) Pay.mergeTwin(twin, t); else txs.push(t);
    });
    assert.strictEqual(txs.length, 1);
    assert.strictEqual(txs[0].account, 'caju');
  }
});
test('Carteira primeiro, banco (débito) depois: fica na conta do banco', () => {
  const txs = [notif('com.google.android.apps.walletnfcrel', 'Carteira', 'PADARIA', 'R$12.00 with Nubank ••9999')];
  const b = notif('com.nu.production', 'Nubank', 'Compra no débito', 'Compra no débito de R$ 12,00 em PADARIA aprovada.', 30000);
  Pay.mergeTwin(Pay.findTwin(b, txs), b);
  assert.deepStrictEqual([txs.length, txs[0].account, !!txs[0].fromWallet], [1, 'nu', false]);
});
test('Duas compras iguais do mesmo banco não se juntam', () => {
  const a = notif('br.com.intermedium', 'Inter', 'Compra', 'Compra de R$ 9,00 aprovada em 99 RIDE no cartão final 5511.');
  const b = notif('br.com.intermedium', 'Inter', 'Compra', 'Compra de R$ 9,00 aprovada em 99 RIDE no cartão final 5511.', 120000);
  assert.strictEqual(Pay.findTwin(b, [a]), null);
});
test('Saldo de cada conta: base + entradas − saídas (vale, banco, reserva, transferência)', () => {
  const txs = [
    { account: 'caju', type: 'expense', amount: 64, date: T0 },
    { account: 'caju', type: 'income', amount: 600, date: T0 + 1000 },
    { account: 'inter', type: 'expense', amount: 30, date: T0 },
    { account: 'inter', type: 'saving', dir: 1, amount: 20, date: T0 },
    { card: 'cInter', credit: true, type: 'expense', amount: 999, date: T0 },
    { type: 'transfer', from: 'inter', to: 'nu', amount: 10, date: T0 }
  ];
  assert.strictEqual(Pay.accountBalance(st.accounts[3], txs), 600.34);
  assert.strictEqual(Pay.accountBalance(st.accounts[0], txs), 40);
  assert.strictEqual(Pay.accountBalance(st.accounts[1], txs), 10);
});
test('Transferência entre contas próprias: saiu de uma, entrou na outra', () => {
  const out = notif('br.com.intermedium', 'Inter', 'Pix enviado', 'Você enviou um Pix de R$ 500,00 para Jose Carlos Lima.');
  const inn = notif('com.nu.production', 'Nubank', 'Pix recebido', 'Você recebeu um Pix de R$ 500,00 de Jose Carlos Lima.', 40000);
  assert.strictEqual(Pay.findTransferPair(inn, [out]), out);
  assert.strictEqual(Pay.findTransferPair(out, [], 'José Carlos Lima'), true, 'Pix para o próprio nome');
  const other = notif('br.com.intermedium', 'Inter', 'Pix enviado', 'Você enviou um Pix de R$ 500,00 para Maria.');
  assert.strictEqual(Pay.findTransferPair(other, [], 'José Carlos Lima'), null);
});
test('Banco sem conta cadastrada não cai na conta de outro banco', () => {
  const only = { cards: [], accounts: [{ id: 'inter', name: 'Inter', kind: 'bank', bankName: 'Inter' }], appRules: {}, defaultAccount: 'inter' };
  const r = P.parseNotification({ pkg: 'com.nu.production', app: 'Nubank', title: 'Compra no débito', text: 'Compra no débito de R$ 12,00 em PADARIA aprovada.', time: T0 }, {});
  r.tx.pkg = 'com.nu.production';
  assert.strictEqual(Pay.resolvePayment(r.tx, only).account, undefined);
  // conta "genérica" (sem banco definido) continua recebendo, como antes
  const gen = { cards: [], accounts: [{ id: 'g', name: 'Minha conta', kind: 'bank', bankName: '' }], appRules: {}, defaultAccount: 'g' };
  const r2 = P.parseNotification({ pkg: 'com.nu.production', app: 'Nubank', title: 'Compra no débito', text: 'Compra no débito de R$ 12,00 em PADARIA aprovada.', time: T0 }, {});
  r2.tx.pkg = 'com.nu.production';
  assert.strictEqual(Pay.resolvePayment(r2.tx, gen).account, 'g');
});
test('Regra ensinada manda o app desconhecido para a conta certa', () => {
  st.appRules['br.com.pluxee.app'] = { type: 'expense', pay: 'account:caju' };
  const t = notif('br.com.pluxee.app', 'Pluxee', 'Compra', 'Você usou R$ 30,00 no MERCADO X');
  assert.deepStrictEqual([t.type, t.account, t.amount], ['expense', 'caju', 30]);
});

console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
