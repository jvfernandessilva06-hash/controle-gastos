/* Cartões de crédito: faturas, parcelas e limite. Funções puras (testáveis no Node). */
(function (root) {
  'use strict';

  // Fatura identificada pelo mês em que FECHA: "2026-12"
  function key(y, m) { var d = new Date(y, m, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function parseKey(k) { var p = k.split('-'); return { y: +p[0], m: +p[1] - 1 }; }
  function addMonths(k, n) { var p = parseKey(k); return key(p.y, p.m + n); }
  function clampDay(y, m, d) { return Math.min(d, new Date(y, m + 1, 0).getDate()); }

  /** Data de fechamento da fatura (início do dia). */
  function closeDate(card, k) {
    var p = parseKey(k);
    return new Date(p.y, p.m, clampDay(p.y, p.m, card.closeDay || 1));
  }
  /** Data de vencimento: no mesmo mês se o vencimento vem depois do fechamento, senão no mês seguinte. */
  function dueDate(card, k) {
    var p = parseKey(k);
    var m = (card.dueDay || 10) > (card.closeDay || 1) ? p.m : p.m + 1;
    var y = p.y + Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return new Date(y, m, clampDay(y, m, card.dueDay || 10));
  }
  /** Em qual fatura cai uma compra feita em `ts`. Compras no dia do fechamento já vão para a próxima. */
  function invoiceKeyFor(card, ts) {
    var d = new Date(ts);
    var k = key(d.getFullYear(), d.getMonth());
    return d.getTime() >= closeDate(card, k).getTime() ? addMonths(k, 1) : k;
  }

  /** Divide um lançamento em parcelas: [{ key, amount, k, n }] */
  function parcels(tx, card) {
    var n = Math.max(1, Math.min(48, parseInt(tx.installments, 10) || 1));
    var first = tx.invoiceKey || invoiceKeyFor(card, tx.date);
    var cents = Math.round(tx.amount * 100), base = Math.floor(cents / n), out = [];
    for (var i = 0; i < n; i++) {
      var c = i === n - 1 ? cents - base * (n - 1) : base;
      out.push({ key: addMonths(first, i), amount: c / 100, k: i + 1, n: n });
    }
    return out;
  }

  /**
   * Para qual fatura vai um pagamento feito em `ts`: a fatura fechada que ainda não venceu
   * ou, depois do vencimento dela, a fatura aberta (pagamento antecipado).
   */
  function payKeyFor(card, ts) {
    var k = invoiceKeyFor(card, ts), prev = addMonths(k, -1), due = dueDate(card, prev);
    due.setHours(23, 59, 59, 999);
    return ts <= due.getTime() ? prev : k;
  }
  function newInv(k) { return { key: k, total: 0, paid: 0, rest: 0, items: [], payments: [] }; }

  /**
   * Agrupa os lançamentos do cartão por fatura. Estornos (entradas) abatem da fatura.
   * Pagamentos de fatura (lançamentos com `billPay: { card, key }`) somam em `paid`; `rest` = quanto falta pagar.
   */
  function invoices(card, txs) {
    var map = {};
    txs.forEach(function (t) {
      if (t.billPay && t.billPay.card === card.id) {
        var pk = t.billPay.key || payKeyFor(card, t.date);
        var pi = map[pk] || (map[pk] = newInv(pk));
        pi.paid = Math.round((pi.paid + t.amount) * 100) / 100;
        pi.payments.push(t);
        return;
      }
      if (t.card !== card.id) return;
      parcels(t, card).forEach(function (p) {
        var inv = map[p.key] || (map[p.key] = newInv(p.key));
        var v = t.type === 'income' ? -p.amount : p.amount;
        inv.total = Math.round((inv.total + v) * 100) / 100;
        inv.items.push({ tx: t, amount: v, k: p.k, n: p.n });
      });
    });
    Object.keys(map).forEach(function (k) { var i = map[k]; i.rest = Math.max(0, Math.round((i.total - i.paid) * 100) / 100); });
    return map;
  }

  /** Situação da fatura: 'open' (aberta), 'closed' (fechada, a pagar), 'late' (vencida), 'paid' (paga). */
  function status(card, k, now, inv) {
    now = now || Date.now();
    var paid = card.paid && Object.prototype.hasOwnProperty.call(card.paid, k) ? card.paid[k] : null;
    if (now < closeDate(card, k).getTime()) return 'open';
    if (paid === true) return 'paid';
    if (inv && inv.total > 0 && inv.rest <= 0) return 'paid'; // pagamentos registrados cobrem a fatura
    var due = dueDate(card, k); due.setHours(23, 59, 59);
    if (now > due.getTime()) return paid === false ? 'late' : 'paid'; // por padrão, fatura vencida conta como paga
    return 'closed';
  }

  /** Limite usado = tudo que ainda não foi pago (faturas aberta, fechada e parcelas futuras). */
  function usage(card, txs, now) {
    var inv = invoices(card, txs), used = 0;
    // O que já foi pago (inclusive antecipado) libera o limite na hora
    Object.keys(inv).forEach(function (k) { if (status(card, k, now, inv[k]) !== 'paid') used += inv[k].total - inv[k].paid; });
    used = Math.max(0, Math.round(used * 100) / 100);
    return { used: used, available: Math.round(((card.limit || 0) - used) * 100) / 100 };
  }

  /** Fatura atual (a que está aberta hoje). */
  function currentKey(card, now) { return invoiceKeyFor(card, now || Date.now()); }

  /**
   * Escolhe o cartão de uma compra no crédito.
   * hint = { last4, bank }
   */
  function matchCard(cards, hint) {
    if (!cards || !cards.length || !hint) return null;
    if (hint.last4) {
      // Um cartão pode ter vários finais (físico e virtual): "3322, 5511"
      var byLast = cards.filter(function (c) { return c.last4 && String(c.last4).split(/[^\d]+/).indexOf(hint.last4) >= 0; });
      if (byLast.length) return byLast[0];
    }
    if (hint.bank) {
      var byBank = cards.filter(function (c) { return c.bank === hint.bank; });
      if (byBank.length === 1 || (byBank.length && !hint.last4)) return byBank[0];
    }
    return null;
  }

  /**
   * Gastos recorrentes no cartão (assinaturas e afins): o mesmo estabelecimento aparecendo em 2 ou mais
   * das últimas `months` faturas com valor parecido (variação de até 30%), ou da categoria Assinaturas.
   * keyFn(desc) normaliza o nome do estabelecimento.
   */
  function recurring(card, txs, keyFn, now, months) {
    months = months || 6;
    var cur = currentKey(card, now), keys = {};
    for (var i = 0; i < months; i++) keys[addMonths(cur, -i)] = true;
    var inv = invoices(card, txs), by = {};
    Object.keys(inv).forEach(function (k) {
      if (!keys[k]) return;
      inv[k].items.forEach(function (it) {
        if (it.amount <= 0 || it.n > 1 || it.tx.parcel) return; // parcelas não são recorrência
        var mk = keyFn(it.tx.desc || '');
        if (!mk) return;
        var o = by[mk] || (by[mk] = { label: it.tx.desc, category: it.tx.category, perKey: {}, count: {} });
        o.perKey[k] = (o.perKey[k] || 0) + it.amount;
        o.count[k] = (o.count[k] || 0) + 1;
        o.category = it.tx.category;
      });
    });
    var out = [];
    Object.keys(by).forEach(function (mk) {
      var o = by[mk], vals = Object.keys(o.perKey).map(function (k) { return o.perKey[k]; });
      var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      // Assinatura é cobrada 1 ou 2 vezes por fatura; corrida, mercado etc. aparecem várias vezes
      var many = Object.keys(o.count).some(function (k) { return o.count[k] > 2; });
      var similar = !many && vals.length >= 2 && max / min <= 1.3;
      if (!similar && !(o.category === 'Assinaturas' && vals.length >= 1)) return;
      var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      out.push({ key: mk, label: o.label, category: o.category, avg: Math.round(avg * 100) / 100, months: vals.length,
        inCurrent: !!o.perKey[cur], last: Object.keys(o.perKey).sort().pop() });
    });
    return out.sort(function (a, b) { return b.avg - a.avg; });
  }

  var api = { recurring: recurring, key: key, addMonths: addMonths, closeDate: closeDate, dueDate: dueDate, invoiceKeyFor: invoiceKeyFor, payKeyFor: payKeyFor, parcels: parcels,
    invoices: invoices, status: status, usage: usage, currentKey: currentKey, matchCard: matchCard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GastosCards = api;
})(this);
