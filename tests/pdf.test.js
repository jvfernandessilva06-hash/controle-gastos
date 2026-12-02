// Testes da leitura de fatura em PDF: node tests/pdf.test.js
// Dados fictícios (finais 7788 e 5511). A fatura real nunca entra no repositório.
const assert = require('assert');
const zlib = require('zlib');
const T = require('../android/app/src/main/assets/www/pdftext.js');
const I = require('../android/app/src/main/assets/www/importer.js');

let fail = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const inflate = (b) => Promise.resolve(new Uint8Array(zlib.inflateSync(Buffer.from(b))));

/** Monta um PDF mínimo: uma página, fonte Helvetica, conteúdo comprimido (FlateDecode) dentro de um object stream. */
function makePdf(lines) {
  const content = lines.map(([x, y, s]) => `BT /F1 9 Tf ${x} ${y} Td (${s.replace(/[()\\]/g, (c) => '\\' + c)}) Tj ET`).join('\n');
  const z = zlib.deflateSync(Buffer.from(content, 'latin1'));
  const objStm = '3 0 << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>';
  const head = '3 0 ';
  const parts = [
    '%PDF-1.7\n',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  const obj3 = objStm.slice(head.length);
  const stm = zlib.deflateSync(Buffer.from(head + obj3, 'latin1'));
  const bufs = parts.map((p) => Buffer.from(p, 'latin1'));
  bufs.push(Buffer.from(`6 0 obj\n<< /Type /ObjStm /N 1 /First ${head.length} /Filter /FlateDecode /Length ${stm.length} >>\nstream\n`, 'latin1'), stm, Buffer.from('\nendstream\nendobj\n', 'latin1'));
  bufs.push(Buffer.from(`5 0 obj\n<< /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, 'latin1'), z, Buffer.from('\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF', 'latin1'));
  return new Uint8Array(Buffer.concat(bufs));
}

const FATURA = [
  [220, 606, 'FULANO DE TAL'],
  [256, 597, '0000****5511'], [328, 597, '18/11/2026'], [387, 597, 'R$ 60,00'],
  [30, 467, 'Despesas do mês'], [388, 467, 'R$ 210,00'],
  [30, 432, 'Valor antecipado'], [386, 432, 'R$ 150,00'],
  [30, 413, 'Fatura atual'], [390, 413, 'R$ 60,00'],
  [24, 380, 'CARTÃO 0000****5511'],
  [24, 360, '19 de out. 2026'], [77, 360, 'PAGAMENTO ON LINE'], [300, 360, '-'], [394, 360, '+ R$ 25,00'],
  [24, 340, '07 de nov. 2026'], [77, 340, 'PAGAMENTO ON LINE'], [300, 340, '-'], [394, 340, '+ R$ 150,00'],
  [24, 320, 'Total CARTÃO 0000****5511'], [400, 320, 'R$ 0,00'],
  [24, 300, 'CARTÃO 0000****7788'],
  [24, 280, '30 de out. 2026'], [77, 280, 'DL*99 RIDE'], [300, 280, '-'], [400, 280, 'R$ 9,60'],
  [24, 260, '02 de nov. 2026'], [77, 260, 'MERCADO BOM PRECO'], [300, 260, '-'], [398, 260, 'R$ 120,40'],
  [24, 240, '05 de nov. 2026'], [77, 240, 'LOJA EXEMPLO PARCELA 2/3'], [300, 240, '-'], [398, 240, 'R$ 80,00'],
  [24, 220, 'Total CARTÃO 0000****7788'], [397, 220, 'R$ 210,00'],
];

test('Extrai o texto do PDF com a posição e junta em linhas', async () => {
  const items = await T.extract(makePdf(FATURA), inflate);
  const lines = T.lines(items).map((l) => l.text);
  assert.ok(lines.includes('30 de out. 2026 DL*99 RIDE - R$ 9,60'), lines.join('\n'));
  assert.ok(lines.includes('Despesas do mês R$ 210,00'));
});

test('Fatura: compras, pagamentos, resumo, vencimento e finais', async () => {
  const p = I.parseInvoiceLines(T.lines(await T.extract(makePdf(FATURA), inflate)));
  assert.deepStrictEqual(p.rows.map((r) => [r.desc, r.amount, r.last4]), [
    ['DL*99 RIDE', 9.6, '7788'], ['MERCADO BOM PRECO', 120.4, '7788'], ['LOJA EXEMPLO PARCELA 2/3', 80, '7788']]);
  assert.deepStrictEqual(p.payments.map((x) => x.amount), [25, 150]);
  assert.deepStrictEqual(p.summary, { expenses: 210, advanced: 150, current: 60 });
  assert.deepStrictEqual(p.finals, ['5511', '7788']);
  assert.strictEqual(new Date(p.due).toDateString(), new Date(2026, 10, 18).toDateString());
  assert.strictEqual(new Date(p.rows[0].date).toDateString(), new Date(2026, 9, 30).toDateString());
});

test('Confere a soma com o resumo e separa a antecipação do pagamento da fatura anterior', async () => {
  const p = I.parseInvoiceLines(T.lines(await T.extract(makePdf(FATURA), inflate)));
  assert.deepStrictEqual(I.checkInvoice(p), { sum: 210, advanced: 150, expected: 210, ok: true });
  assert.deepStrictEqual(I.advanceFlags(p.payments, p.summary.advanced), [false, true]);
});

test('Compras viram lançamentos de crédito; parcela é reconhecida; pagamento não vira gasto', async () => {
  const p = I.parseInvoiceLines(T.lines(await T.extract(makePdf(FATURA), inflate)));
  const t = I.toTransactions(p).transactions;
  assert.strictEqual(t.length, 3);
  assert.ok(t.every((x) => x.type === 'expense' && x.credit));
  assert.deepStrictEqual(t[2].parcel, { k: 2, n: 3 });
});

test('Estorno ("+ R$") numa linha de compra abate da fatura', () => {
  const p = I.parseInvoiceLines([{ text: 'CARTÃO 0000****7788' }, { text: '03 de nov. 2026 ESTORNO LOJA - + R$ 15,00' }]);
  assert.strictEqual(p.rows[0].amount, -15);
  assert.strictEqual(I.toTransactions(p).transactions[0].type, 'income');
});

/** PDF com fonte Type3 (FontMatrix 1/2048) e cada letra desenhada separada, como o relatório "Faturas" do app do Inter. */
function makeType3Pdf(lines) {
  const fm = 1 / 2048, size = 9, gw = (c) => (c === ' ' ? 400 : 700);
  const content = lines.map(([x0, y, s]) => {
    let x = x0;
    return [...s].map((c) => { const op = `BT /F1 ${size} Tf ${x.toFixed(3)} ${y} Td (${c.replace(/[()\\]/g, (k) => '\\' + k)}) Tj ET`; x += gw(c) * fm * size; return op; }).join('\n');
  }).join('\n');
  const widths = []; for (let c = 32; c <= 255; c++) widths.push(gw(String.fromCharCode(c)));
  const z = zlib.deflateSync(Buffer.from(content, 'latin1'));
  const bufs = [
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    `4 0 obj\n<< /Type /Font /Subtype /Type3 /FontMatrix [${fm} 0 0 -${fm} 0 0] /FirstChar 32 /LastChar 255 /Widths [${widths.join(' ')}] /CharProcs << >> /Encoding << /Type /Encoding >> >>\nendobj\n`,
    `5 0 obj\n<< /Filter /FlateDecode /Length ${z.length} >>\nstream\n`,
  ].map((p) => Buffer.from(p, 'latin1'));
  bufs.push(z, Buffer.from('\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n%%EOF', 'latin1'));
  return new Uint8Array(Buffer.concat(bufs));
}

test('Fonte Type3 com letras soltas (relatório do app do Inter): palavras e espaços certos', async () => {
  const lines = T.lines(await T.extract(makeType3Pdf(FATURA), inflate)).map((l) => l.text);
  assert.ok(lines.includes('30 de out. 2026 DL*99 RIDE - R$ 9,60'), lines.join('\n'));
  const p = I.parseInvoiceLines(T.lines(await T.extract(makeType3Pdf(FATURA), inflate)));
  assert.strictEqual(p.rows.length, 3);
  assert.deepStrictEqual(p.finals, ['5511', '7788']);
});

test('Relatório "Faturas" do app do Inter: total na linha de baixo, crédito com ícone, cada compra separada', () => {
  const p = I.parseInvoiceLines([
    'FULANO DE TAL PERÍODO VALOR TOTAL',
    'Resumo da fatura 0000****5511 10/11/2026 a 01/12/2026 R$ 130,40',
    'Despesa total Lançamentos', 'R$ 130,40 3',
    'CARTÃO 0000****5511', 'Data Movimentação Beneficiário Valor',
    '17 de nov. 2026 PAGAMENTO ON LINE -  R$ 50,00',
    'Total CARTÃO 0000****5511 R$ 0,00',
    'CARTÃO 0000****7788', 'Data Movimentação Beneficiário Valor',
    '10 de nov. 2026 DL*99RIDE - R$ 9,70',
    '11 de nov. 2026 MERCADO BOM PRECO - R$ 110,00',
    '12 de nov. 2026 IOF INTERNACIONAL - R$ 10,70',
    'Total CARTÃO 0000****7788 R$ 130,40',
  ].map((text) => ({ text })));
  assert.strictEqual(p.rows.length, 3);
  assert.deepStrictEqual(p.payments.map((x) => [x.desc, x.amount]), [['PAGAMENTO ON LINE', 50]]);
  assert.strictEqual(p.summary.expenses, 130.4);
  assert.strictEqual(I.checkInvoice(p).ok, true);
  const t = I.toTransactions(p).transactions;
  assert.strictEqual(t.length, 3);
  assert.strictEqual(t.find((x) => /99/.test(x.desc)).category, 'Transporte');
  assert.strictEqual(t.find((x) => /iof/i.test(x.desc)).category, 'Contas');
});

test('Sem "Valor antecipado" impresso, não supõe que o pagamento é antecipação (a data decide)', () => {
  assert.deepStrictEqual(I.advanceFlags([{ amount: 50 }, { amount: 20 }], undefined), [null, null]);
  assert.deepStrictEqual(I.advanceFlags([{ amount: 50 }], null), [null]);
});

test('Sem resumo impresso, a soma dos "Total CARTÃO" confere a fatura', () => {
  const p = I.parseInvoiceLines(['CARTÃO 0000****7788', '10 de nov. 2026 DL*99RIDE - R$ 9,70', 'Total CARTÃO 0000****7788 R$ 9,70'].map((text) => ({ text })));
  assert.strictEqual(p.summary.expenses, 9.7);
});

test('PDF sem compras dá erro claro', () => {
  assert.throws(() => I.parseInvoiceLines([{ text: 'Olá! Sua fatura chegou' }]), /Não achei compras/);
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
  }
  console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
  process.exit(fail ? 1 : 0);
})();
