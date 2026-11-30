// Testes de forma de pagamento, compras repetidas e voucher: node tests/pay.test.js
const assert = require('assert');
const P = require('../android/app/src/main/assets/www/parser.js');
const Pay = require('../android/app/src/main/assets/www/pay.js');

let fail = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
}
const T0 = new Date(2026, 10, 29, 20, 49).getTime();
const st = {
  cards: [{ id: 'inter', bank: 'Inter', last4: '3322, 5511', closeDay: 12, dueDay: 18 }],
  vouchers: [{ id: 'caju', name: 'Caju Alimentação', last4: '7788', balance: { value: 64.34, date: T0 - 86400000 } }],
  appRules: {}
};
function notif(pkg, app, title, text, dt) {
  const r = P.parseNotification({ pkg, app, title, text, time: T0 + (dt || 0) }, { appRules: st.appRules });
  assert.ok(r.ok, r.reason);
  r.tx.pkg = pkg;
  return Pay.resolvePayment(r.tx, st);
}
const CAJU = ['br.com.caju.app', 'Caju', 'Pagamento aprovado', 'Compra de R$ 64,00 em Pastelaria Teste APROVADA no CRÉDITO, seu saldo em ALIMENTAÇÃO é R$ 0,34.'];
const WALLET = ['com.google.android.apps.walletnfcrel', 'Carteira', 'PASTELARIA TESTE', 'R$64.00 with Caju Crédito ••7788'];

test('Caju: compra paga com o voucher, não no cartão de crédito', () => {
  const t = notif(...CAJU);
  assert.deepStrictEqual([t.voucher, t.card, t.credit, t.desc], ['caju', undefined, undefined, 'Pastelaria Teste']);
});
test('Carteira digital: acha voucher ou cartão pelo final', () => {
  assert.strictEqual(notif(...WALLET).voucher, 'caju');
  const c = notif('com.google.android.apps.walletnfcrel', 'Carteira', '99 RIDE', 'R$9.00 with Inter Mastercard ••5511');
  assert.deepStrictEqual([c.card, c.credit], ['inter', true]);
});
test('Carteira + Caju da mesma compra = um lançamento só (em qualquer ordem)', () => {
  for (const order of [[WALLET, CAJU], [CAJU, WALLET]]) {
    const txs = [];
    order.forEach((n, i) => {
      const t = notif(...n, i * 20000);
      const twin = Pay.findTwin(t, txs);
      if (twin) Pay.mergeTwin(twin, t); else txs.push(t);
    });
    assert.strictEqual(txs.length, 1, 'uma compra só');
    assert.strictEqual(txs[0].voucher, 'caju');
    assert.ok(!txs[0].fromWallet || order[0] === CAJU, 'virou lançamento do banco/voucher');
  }
});
test('Carteira primeiro, banco (débito) depois: corrige para conta', () => {
  const txs = [];
  const w = notif('com.google.android.apps.walletnfcrel', 'Carteira', 'PADARIA', 'R$12.00 with Nubank ••9999');
  txs.push(w);
  const b = notif('com.nu.production', 'Nubank', 'Compra no débito', 'Compra no débito de R$ 12,00 em PADARIA aprovada.', 30000);
  const twin = Pay.findTwin(b, txs);
  assert.ok(twin); Pay.mergeTwin(twin, b);
  assert.ok(Pay.isAccount(txs[0]) && !txs[0].fromWallet);
});
test('Duas compras iguais do mesmo banco não se juntam', () => {
  const a = notif('com.nu.production', 'Nubank', 'Compra', 'Compra de R$ 9,00 APROVADA em 99 RIDE para o cartão com final 5511.');
  const b = notif('com.nu.production', 'Nubank', 'Compra', 'Compra de R$ 9,00 APROVADA em 99 RIDE para o cartão com final 5511.', 120000);
  assert.strictEqual(Pay.findTwin(b, [a]), null);
});
test('Saldo do voucher: saldo informado pelo Caju + recargas − compras', () => {
  const v = { id: 'caju', balance: { value: 0.34, date: T0 } };
  const txs = [
    { voucher: 'caju', type: 'expense', amount: 64, date: T0 },            // já está dentro do saldo informado
    { voucher: 'caju', type: 'income', amount: 600, date: T0 + 86400000 },  // recarga depois
    { voucher: 'caju', type: 'expense', amount: 25.5, date: T0 + 2 * 86400000 },
    { card: 'inter', type: 'expense', amount: 9, date: T0 + 2 * 86400000 }
  ];
  assert.strictEqual(Pay.voucherBalance(v, txs), 574.84);
});
test('Regra ensinada: app desconhecido vira voucher ou cartão', () => {
  st.appRules['br.com.pluxee.app'] = { type: 'expense', pay: 'voucher:caju' };
  const t = notif('br.com.pluxee.app', 'Pluxee', 'Compra', 'Você usou R$ 30,00 no MERCADO X');
  assert.deepStrictEqual([t.type, t.voucher, t.amount], ['expense', 'caju', 30]);
  st.appRules['com.loja.cartao'] = { type: 'expense', pay: 'card:inter' };
  const c = notif('com.loja.cartao', 'Loja', 'Aviso', 'Foi lançado R$ 50,00 na Loja Tal');
  assert.deepStrictEqual([c.card, c.credit], ['inter', true]);
});
test('Conta não é afetada por crédito nem voucher', () => {
  assert.ok(!Pay.isAccount({ voucher: 'caju' }) && !Pay.isAccount({ voucherApp: 'Caju' }) && !Pay.isAccount({ card: 'x' }) && Pay.isAccount({}));
});

console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
