// Testes do resumo do mês e das análises: node tests/summary.test.js
const assert = require('assert');
const S = require('../android/app/src/main/assets/www/summary.js');

let fail = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
}
const d = (m, day, h = 12) => new Date(2026, m - 1, day, h).getTime();
const tx = (m, day, type, amount, desc, category, extra) => Object.assign({ type, amount, desc, category, date: d(m, day) }, extra || {});

const txs = [
  // outubro
  tx(10, 5, 'expense', 400, 'Mercado Bom Preço', 'Mercado'),
  tx(10, 10, 'expense', 39.9, 'Netflix', 'Assinaturas'),
  tx(10, 12, 'expense', 120, 'Energia', 'Contas'),
  tx(10, 6, 'income', 3000, 'Salário', 'Salário'),
  // novembro
  tx(11, 6, 'income', 3200, 'Salário', 'Salário'),
  tx(11, 3, 'expense', 312.5, 'Mercado Bom Preço', 'Mercado'),
  tx(11, 14, 'expense', 200, 'Mercado Bom Preço', 'Mercado'),
  tx(11, 14, 'expense', 60, 'Padaria', 'Alimentação'),
  tx(11, 10, 'expense', 39.9, 'Netflix', 'Assinaturas'),
  tx(11, 12, 'expense', 125, 'Energia', 'Contas'),
  tx(11, 20, 'expense', 30, 'iFood', 'Alimentação'),
  tx(11, 21, 'expense', 25, 'iFood', 'Alimentação'),
  tx(11, 15, 'saving', 200, 'Reserva', 'Reserva de emergência'),
  // não contam nos totais
  tx(11, 7, 'expense', 401.43, 'Pagamento da fatura', 'Pix/Transferência', { billPay: { card: 'c1' } }),
  tx(11, 8, 'expense', 500, 'Fulano', 'Pix/Transferência', { xfer: true }),
  tx(11, 9, 'expense', 80, 'Algo', 'Outros', { excluded: true }),
];

test('Totais do mês ignoram pagamento de fatura, transferência e excluídos', () => {
  const s = S.monthSummary(txs, new Date(2026, 10, 1), d(12, 1));
  assert.deepStrictEqual([s.inc, s.out, s.left, s.saved], [3200, 792.4, 2407.6, 200]);
  assert.strictEqual(s.savedPct, 6.25);
});
test('Maior compra, dia que mais gastou, categoria e lugar', () => {
  const s = S.monthSummary(txs, new Date(2026, 10, 1), d(12, 1));
  assert.strictEqual(s.biggest.amount, 312.5);
  assert.strictEqual(new Date(s.topDay.date).getDate(), 3);
  assert.deepStrictEqual([s.cats[0].name, s.cats[0].pct], ['Mercado', 64.68]);
  assert.strictEqual(s.places[0].label, 'Mercado Bom Preço');
  assert.strictEqual(s.placesByCount[0].n, 2);
});
test('Comparação com o mês anterior e o que mais subiu', () => {
  const s = S.monthSummary(txs, new Date(2026, 10, 1), d(12, 1));
  assert.strictEqual(s.prev.out, 559.9);
  assert.strictEqual(s.prev.diffPct, 41.53);
  assert.strictEqual(s.up[0].name, 'Alimentação');
  assert.strictEqual(s.up[0].diff, 115);
});
test('Mês em andamento: média por dia e projeção', () => {
  const s = S.monthSummary(txs, new Date(2026, 10, 1), d(11, 15));
  assert.strictEqual(s.running, true);
  assert.strictEqual(s.elapsed, 15);
  assert.strictEqual(s.projection, Math.round(s.out / 15 * 30 * 100) / 100);
});
test('Frases do resumo', () => {
  const f = S.sentences(S.monthSummary(txs, new Date(2026, 10, 1), d(12, 1)));
  assert.match(f[0], /^Em novembro você ganhou \*\*R\$ 3\.200,00\*\* e gastou \*\*R\$ 792,40\*\*, sobrando \*\*R\$ 2\.407,60\*\*\.$/);
  assert.ok(f.some((x) => /maior compra foi \*\*Mercado Bom Preço\*\*/.test(x)));
  assert.ok(f.some((x) => /41,5% a mais/.test(x)));
  assert.deepStrictEqual(S.sentences(S.monthSummary([], new Date(2026, 10, 1))), ['Nada lançado em novembro.']);
});
test('Gastos fixos: repetidos com valor parecido ou conta/assinatura', () => {
  const f = S.fixedCosts(txs, new Date(2026, 10, 1)).map((x) => x.label);
  assert.ok(f.includes('Netflix') && f.includes('Energia'));
  assert.ok(!f.includes('Padaria'));
});
test('Relatório de um lugar', () => {
  const key = S.merchantKeyOf({ desc: 'Mercado Bom Preço', category: 'Mercado' });
  const r = S.placeReport(txs, key, new Date(2026, 10, 1));
  assert.deepStrictEqual([r.total, r.n, r.avg], [912.5, 3, 304.17]);
  assert.strictEqual(r.months.length, 12);
  assert.strictEqual(r.months[11].v, 512.5);
});

console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
