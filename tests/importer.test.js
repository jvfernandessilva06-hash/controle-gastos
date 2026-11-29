// Testes da importação de extratos: node tests/importer.test.js
const assert = require('assert');
const I = require('../android/app/src/main/assets/www/importer.js');
const P = require('../android/app/src/main/assets/www/parser.js');

let fail = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
}
function run(text, file, opts) { return I.toTransactions(I.parseFile(text, file), opts); }

test('OFX de conta em Windows-1252 (acentos)', () => {
  const ofx = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105000000[-3:BRT]<TRNAMT>-45.90<FITID>A1<MEMO>Compra no débito - PADARIA SÃO JOSÉ
</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261105<TRNAMT>3200.00<FITID>A2<MEMO>Pix recebido - EMPRESA EXEMPLO LTDA
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261110<TRNAMT>-1500,00<FITID>A3<MEMO>Pagamento de fatura
</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261112<TRNAMT>-89.90<FITID>A4<MEMO>Compra no débito - POSTO IPIRANGA
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const bytes = Buffer.from(ofx, 'latin1');
  const text = I.decode(bytes);
  assert.ok(text.includes('SÃO JOSÉ'), 'acentos decodificados');
  const r = run(text, 'extrato.ofx');
  assert.strictEqual(r.skipped, 1, 'pagamento de fatura ignorado');
  assert.strictEqual(r.transactions.length, 3);
  const [pad, sal, posto] = r.transactions;
  assert.deepStrictEqual([pad.type, pad.amount, pad.desc, pad.category], ['expense', 45.9, 'Padaria São José', 'Alimentação']);
  assert.deepStrictEqual([sal.type, sal.amount, sal.desc], ['income', 3200, 'Empresa Exemplo Ltda']);
  assert.deepStrictEqual([posto.type, posto.category], ['expense', 'Combustível']);
  assert.strictEqual(new Date(pad.date).getDate(), 5);
  assert.strictEqual(pad.importId, 'ofx:A1');
});

test('CSV da fatura Nubank (compras positivas)', () => {
  const csv = `date,title,amount
2026-11-03,Ifood *Restaurante,52.30
2026-11-04,Uber *Trip,18.40
2026-11-05,Netflix.Com,39.90
2026-11-10,Pagamento recebido,-1200.00
2026-11-11,Estorno Amazon,-25.90`;
  const r = run(csv, 'Nubank_2026-11.csv');
  assert.strictEqual(r.skipped, 1);
  const t = r.transactions;
  assert.strictEqual(t.length, 4);
  assert.deepStrictEqual(t.slice(0, 3).map(x => [x.type, x.category]), [['expense', 'Alimentação'], ['expense', 'Transporte'], ['expense', 'Assinaturas']]);
  assert.strictEqual(t[0].desc, 'Ifood Restaurante');
  assert.deepStrictEqual([t[3].type, t[3].amount], ['income', 25.9]);
});

test('CSV da conta Nubank (gastos negativos)', () => {
  const csv = `Data,Valor,Identificador,Descrição
01/11/2026,-60.00,id1,Transferência enviada pelo Pix - ANA SOUZA - •••.123.456-•• - BANCO X
02/11/2026,2500.00,id2,Transferência recebida pelo Pix - EMPRESA ABC - 12.345.678/0001-90
03/11/2026,-412.77,id3,Compra no débito - SUPERMERCADO BOM PRECO
04/11/2026,-300.00,id4,Aplicação RDB`;
  const r = run(csv, 'NU_conta.csv');
  assert.strictEqual(r.skipped, 1, 'aplicação ignorada');
  const t = r.transactions;
  assert.deepStrictEqual(t.map(x => [x.type, x.desc, x.category]), [
    ['expense', 'Ana Souza', 'Pix/Transferência'],
    ['income', 'Empresa Abc', 'Pix/Transferência'],
    ['expense', 'Supermercado Bom Preco', 'Mercado']
  ]);
});

test('CSV do Inter com linhas antes do cabeçalho e ;', () => {
  const csv = `Extrato Conta Corrente
Conta ;12345
Período ;01/11/2026 a 30/11/2026

Data Lançamento;Histórico;Descrição;Valor;Saldo
05/11/2026;Compra no debito;DROGASIL 123;-47,50;1.000,00
06/11/2026;Pix recebido;"FULANO DE TAL";1.250,00;2.250,00
07/11/2026;Pagamento efetuado;ENEL DISTRIBUICAO;-180,35;2.069,65`;
  const t = run(csv, 'inter.csv').transactions;
  assert.deepStrictEqual(t.map(x => [x.type, x.amount, x.desc, x.category]), [
    ['expense', 47.5, 'Drogasil', 'Saúde'],
    ['income', 1250, 'Fulano De Tal', 'Pix/Transferência'],
    ['expense', 180.35, 'Enel Distribuicao', 'Contas']
  ]);
});

test('Inverter sinais', () => {
  const csv = `Data;Valor;Descrição\n01/11/2026;-50,00;Loja X\n02/11/2026;-30,00;Loja Y`;
  assert.strictEqual(run(csv, 'x.csv').transactions[0].type, 'expense');
  assert.strictEqual(run(csv, 'x.csv', { invert: true }).transactions[0].type, 'income');
});

test('Regra aprendida vale para estabelecimento com números diferentes', () => {
  const rules = { ['expense:' + P.merchantKey('Uber *Trip 1234')]: 'Lazer' };
  assert.strictEqual(P.guessCategory('UBER TRIP 9876', '', 'expense', rules), 'Lazer');
  assert.strictEqual(P.guessCategory('UBER TRIP 9876', '', 'expense', {}), 'Transporte');
});

test('Arquivo sem colunas reconhecíveis dá erro claro', () => {
  assert.throws(() => I.parseFile('a,b\n1,2', 'x.csv'), /colunas/);
});

console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
