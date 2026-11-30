// Testes da leitura de comprovantes compartilhados: node tests/receipt.test.js
// Nomes e documentos fictícios.
const assert = require('assert');
const R = require('../android/app/src/main/assets/www/receipt.js');

let fail = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ', name); } catch (e) { fail++; console.log('FALHA', name, '\n      ', e.message); }
}
const NOW = new Date(2026, 10, 30, 12, 0).getTime();

test('Comprovante estilo Nubank (rótulo e valor em linhas separadas)', () => {
  const t = ['Comprovante de transferência', '29 NOV 2026 - 14:32:10', 'Valor', 'R$ 150,00', 'Tipo de transferência', 'Pix',
    'Destino', 'Nome', 'MARIA DAS DORES TESTE', 'CPF', '•••.123.456-••', 'Instituição', 'BANCO INTER S.A.',
    'Origem', 'Nome', 'Fulano Exemplo', 'Instituição', 'NU PAGAMENTOS - IP'].join('\n');
  const r = R.parseReceipt(t, '', NOW);
  assert.deepStrictEqual([r.ok, r.amount, r.type, r.desc, r.bank, r.pix], [true, 150, 'expense', 'Maria Das Dores Teste', 'Nubank', true]);
  const d = new Date(r.date);
  assert.deepStrictEqual([d.getDate(), d.getMonth(), d.getHours(), d.getMinutes()], [29, 10, 14, 32]);
});
test('Comprovante estilo Inter (rótulo e valor na mesma linha)', () => {
  const t = ['Pix enviado', 'R$ 1.234,56', 'Data do pagamento Sábado, 28/11/2026', 'Horário 09:05', 'Quem recebeu', 'Nome Padaria Pão Bom Ltda',
    'CPF/CNPJ 12.345.678/0001-90', 'Instituição Itaú Unibanco', 'Quem pagou', 'Nome Fulano Exemplo', 'Instituição Banco Inter'].join('\n');
  const r = R.parseReceipt(t, 'br.com.intermedium', NOW);
  assert.deepStrictEqual([r.amount, r.type, r.desc, r.bank], [1234.56, 'expense', 'Padaria Pão Bom Ltda', 'Inter']);
  assert.strictEqual(new Date(r.date).getDate(), 28);
});
test('Pix recebido vira entrada com o nome de quem pagou', () => {
  const t = ['Pix recebido', 'Valor: R$ 80,00', '30/11/2026 10:00', 'De', 'JOSE EXEMPLO', 'Para', 'Fulano Exemplo'].join('\n');
  const r = R.parseReceipt(t, '', NOW);
  assert.deepStrictEqual([r.type, r.amount, r.desc], ['income', 80, 'Jose Exemplo']);
});
test('Ignora tarifa e pega o valor principal', () => {
  const t = ['Comprovante', 'Valor da tarifa R$ 0,00', 'Valor R$ 45,90', 'Para Mercado Exemplo'].join('\n');
  assert.strictEqual(R.parseReceipt(t, '', NOW).amount, 45.9);
});
test('Sem valor: avisa em vez de inventar', () => {
  const r = R.parseReceipt('Comprovante de Pix\nDestino\nNome\nAlguém', '', NOW);
  assert.strictEqual(r.ok, false);
});

console.log(fail ? `\n${fail} falha(s)` : '\nTodos os testes passaram');
process.exit(fail ? 1 : 0);
