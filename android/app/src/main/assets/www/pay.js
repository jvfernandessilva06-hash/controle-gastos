/* Forma de pagamento (conta, cartão de crédito, voucher), compras repetidas e saldo do voucher. Funções puras. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var C = isNode ? require('./cards.js') : root.GastosCards;
  var P = isNode ? require('./parser.js') : root.GastosParser;

  var TWIN_WINDOW = 10 * 60 * 1000; // notificações da mesma compra chegam com poucos minutos de diferença

  function finalsOf(x) { return String((x && x.last4) || '').split(/[^\d]+/).filter(Boolean); }
  function hasFinal(x, l4) { return !!l4 && finalsOf(x).indexOf(l4) >= 0; }
  function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }

  function setPay(tx, pay) {
    delete tx.card; delete tx.credit; delete tx.voucher;
    if (!pay || pay === 'account') return;
    var m = String(pay).match(/^(card|voucher):(.+)$/);
    if (!m) return;
    if (m[1] === 'card') { tx.card = m[2]; tx.credit = true; } else tx.voucher = m[2];
  }

  /** Acha o voucher de uma compra que veio do app de um vale (Caju, Pluxee...). */
  function matchVoucher(vouchers, tx) {
    if (!vouchers || !vouchers.length) return null;
    var byPkg = vouchers.filter(function (v) { return v.pkg && v.pkg === tx.pkg; });
    var pool = byPkg.length ? byPkg : vouchers;
    if (tx.last4) { var f = pool.filter(function (v) { return hasFinal(v, tx.last4); }); if (f.length) return f[0]; }
    if (tx.balanceHint && pool.length > 1) {
      var lab = P.norm(tx.balanceHint.label);
      var bl = pool.filter(function (v) { return lab && P.norm(v.name).indexOf(lab) >= 0; });
      if (bl.length) return bl[0];
    }
    if (byPkg.length) return byPkg[0];
    var app = P.norm(tx.voucherApp || '');
    var byName = vouchers.filter(function (v) { return app && P.norm(v.name).indexOf(app) >= 0; });
    if (byName.length) return byName[0];
    return vouchers.length === 1 ? vouchers[0] : null;
  }

  /**
   * Decide a forma de pagamento de um lançamento que veio de notificação.
   * st = { cards, vouchers, appRules }
   */
  function resolvePayment(tx, st) {
    st = st || {};
    var rule = st.appRules && tx.pkg && st.appRules[tx.pkg];
    if (rule && rule.pay) {
      if (/^voucher:/.test(rule.pay)) { delete tx.credit; tx.voucher = rule.pay.slice(8); return tx; }
      if (/^card:/.test(rule.pay)) { tx.card = rule.pay.slice(5); tx.credit = true; return tx; }
      if (rule.pay === 'account') { delete tx.credit; return tx; }
    }
    if (tx.voucherApp) {
      delete tx.credit; // "no CRÉDITO" do vale é a função da maquininha, não cartão de crédito
      var v = matchVoucher(st.vouchers, tx);
      if (v) tx.voucher = v.id;
      return tx;
    }
    if (tx.fromWallet && tx.last4) {
      var wv = (st.vouchers || []).filter(function (x) { return hasFinal(x, tx.last4); })[0];
      if (wv) { tx.voucher = wv.id; return tx; }
      var wc = (st.cards || []).filter(function (x) { return hasFinal(x, tx.last4); })[0];
      if (wc) { tx.card = wc.id; tx.credit = true; }
      return tx;
    }
    if (tx.credit && !tx.card) {
      var c = C.matchCard(st.cards || [], { last4: tx.last4, bank: tx.bank });
      if (c) tx.card = c.id;
    }
    return tx;
  }

  /**
   * A mesma compra já lançada por outra notificação (carteira digital + banco/voucher) ou pelo extrato.
   * Notificações repetidas do MESMO app não contam (o serviço já descarta repostagens).
   */
  function findTwin(tx, txs) {
    for (var i = txs.length - 1; i >= 0; i--) {
      var t = txs[i];
      if (t === tx || t.type !== tx.type || Math.abs(t.amount - tx.amount) >= 0.005) continue;
      if (t.source === 'import') { if (sameDay(t.date, tx.date)) return t; continue; }
      if (t.source !== 'auto' && !t.fromNotif) continue;
      if (Math.abs(t.date - tx.date) > TWIN_WINDOW) continue;
      if (t.pkg && tx.pkg && t.pkg === tx.pkg && !t.fromWallet === !tx.fromWallet) continue;
      return t;
    }
    return null;
  }

  /** Completa o lançamento existente com o que a outra notificação da mesma compra sabe a mais. */
  function mergeTwin(existing, tx) {
    var richer = existing.fromWallet && !tx.fromWallet; // banco/voucher sabe a forma de pagamento de verdade
    if (richer) {
      ['card', 'credit', 'voucher', 'voucherApp', 'installments', 'last4', 'bank', 'pkg'].forEach(function (k) {
        if (tx[k] != null) existing[k] = tx[k];
      });
      if (!tx.card && !tx.credit && !tx.voucher && !tx.voucherApp) { delete existing.card; delete existing.credit; delete existing.voucher; }
      if (tx.voucherApp) delete existing.credit;
      if ((!existing.category || existing.category === 'Outros') && tx.category) existing.category = tx.category;
      delete existing.fromWallet;
    } else if (tx.fromWallet && !existing.card && !existing.voucher && !existing.voucherApp && (tx.card || tx.voucher)) {
      if (tx.card) { existing.card = tx.card; existing.credit = true; } else existing.voucher = tx.voucher;
    }
    if (tx.balanceHint) existing.balanceHint = tx.balanceHint;
    return existing;
  }

  /** Saldo do voucher: último saldo conhecido + recargas − compras depois dele. */
  function voucherBalance(v, txs) {
    var base = v.balance || { value: 0, date: -Infinity }, total = base.value || 0;
    (txs || []).forEach(function (t) {
      if (t.voucher !== v.id || t.excluded || t.date <= base.date) return;
      if (t.type === 'income') total += t.amount; else if (t.type === 'expense') total -= t.amount;
    });
    return Math.round(total * 100) / 100;
  }

  /** Paga pela conta do banco? (crédito e voucher não mexem no saldo da conta) */
  function isAccount(t) { return !t.card && !t.credit && !t.voucher && !t.voucherApp; }

  var api = { resolvePayment: resolvePayment, matchVoucher: matchVoucher, findTwin: findTwin, mergeTwin: mergeTwin,
    voucherBalance: voucherBalance, isAccount: isAccount, setPay: setPay, finalsOf: finalsOf, TWIN_WINDOW: TWIN_WINDOW };
  if (isNode) module.exports = api;
  else root.GastosPay = api;
})(this);
