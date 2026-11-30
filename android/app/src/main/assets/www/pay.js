/* Contas (banco, carteira digital, vale), cartões de crédito, compras repetidas e transferências. Funções puras. */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var C = isNode ? require('./cards.js') : root.GastosCards;
  var P = isNode ? require('./parser.js') : root.GastosParser;

  var TWIN_WINDOW = 10 * 60 * 1000; // notificações da mesma compra / da mesma transferência chegam com poucos minutos

  function finalsOf(x) { return String((x && x.last4) || '').split(/[^\d]+/).filter(Boolean); }
  function hasFinal(x, l4) { return !!l4 && finalsOf(x).indexOf(l4) >= 0; }
  function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
  function byId(list, id) { return (list || []).filter(function (x) { return x.id === id; })[0] || null; }

  /** Forma de pagamento: 'account:<id>' (conta/vale) ou 'card:<id>' (cartão de crédito). */
  function setPay(tx, pay) {
    delete tx.card; delete tx.credit; delete tx.account;
    var m = String(pay || '').match(/^(card|account):(.+)$/);
    if (!m) return;
    if (m[1] === 'card') { tx.card = m[2]; tx.credit = true; } else tx.account = m[2];
  }

  /**
   * Acha a conta de um lançamento pelo app que avisou, pelo final do cartão ou pelo nome do banco/vale.
   * kind: 'voucher' (só vales) ou 'money' (banco/carteira).
   */
  function matchAccount(accounts, tx, kind) {
    var pool = (accounts || []).filter(function (a) { return kind === 'voucher' ? a.kind === 'voucher' : a.kind !== 'voucher'; });
    if (!pool.length) return null;
    var byPkg = pool.filter(function (a) { return a.pkg && a.pkg === tx.pkg; });
    if (byPkg.length === 1) return byPkg[0];
    var cand = byPkg.length ? byPkg : pool;
    if (tx.last4) { var f = cand.filter(function (a) { return hasFinal(a, tx.last4); }); if (f.length) return f[0]; }
    if (tx.balanceHint && cand.length > 1) {
      var lab = P.norm(tx.balanceHint.label);
      var bl = cand.filter(function (a) { return lab && P.norm(a.name).indexOf(lab) >= 0; });
      if (bl.length) return bl[0];
    }
    if (byPkg.length) return byPkg[0];
    var src = P.norm(tx.voucherApp || tx.bank || '');
    var byName = pool.filter(function (a) {
      var b = P.norm(a.bankName || ''), n = P.norm(a.name || '');
      return src && ((b && (b === src || src.indexOf(b) >= 0)) || n.indexOf(src) >= 0);
    });
    if (byName.length) return byName[0];
    // Sem banco/app conhecido no aviso: uma conta "genérica" (sem banco definido) serve de destino.
    // Com banco conhecido (ex.: Nubank) e nenhuma conta dele, NÃO joga na conta de outro banco.
    var generic = pool.filter(function (a) { return !a.bankName && !a.pkg; });
    if (!src) return pool.length === 1 ? pool[0] : (generic[0] || null);
    return generic.length === 1 && pool.length === 1 ? generic[0] : null;
  }

  /**
   * Decide de onde saiu/entrou o dinheiro de um lançamento que veio de notificação.
   * st = { cards, accounts, appRules, defaultAccount }
   */
  function resolvePayment(tx, st) {
    st = st || {};
    var rule = st.appRules && tx.pkg && st.appRules[tx.pkg];
    if (rule && /^(card|account):/.test(rule.pay || '')) { setPay(tx, rule.pay); return tx; }
    if (tx.voucherApp) {
      delete tx.credit; // "no CRÉDITO" do vale é a função da maquininha, não cartão de crédito
      var v = matchAccount(st.accounts, tx, 'voucher');
      if (v) tx.account = v.id;
      return tx;
    }
    if (tx.fromWallet && tx.last4) {
      var wa = (st.accounts || []).filter(function (a) { return hasFinal(a, tx.last4); })[0];
      if (wa) { tx.account = wa.id; return tx; }
      var wc = (st.cards || []).filter(function (c) { return hasFinal(c, tx.last4); })[0];
      if (wc) { tx.card = wc.id; tx.credit = true; }
      return tx;
    }
    if (tx.credit) {
      if (!tx.card) { var c = C.matchCard(st.cards || [], { last4: tx.last4, bank: tx.bank }); if (c) tx.card = c.id; }
      return tx;
    }
    var a = matchAccount(st.accounts, tx, 'money');
    // Conta padrão só quando o aviso não diz de qual banco é (o app cria a conta do banco novo)
    var known = P.bankFor(tx.pkg) || (tx.bank && P.BANKS.indexOf(tx.bank) >= 0);
    tx.account = a ? a.id : (!known && st.defaultAccount) || undefined;
    if (!tx.account) delete tx.account;
    return tx;
  }

  /**
   * A mesma compra já lançada por outra notificação (carteira digital + banco/vale) ou pelo extrato.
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
    var richer = existing.fromWallet && !tx.fromWallet; // banco/vale sabe de onde saiu o dinheiro de verdade
    if (richer) {
      ['card', 'credit', 'account', 'voucherApp', 'installments', 'last4', 'bank', 'pkg'].forEach(function (k) {
        if (tx[k] != null) existing[k] = tx[k];
      });
      if (!tx.card && !tx.credit) { delete existing.card; delete existing.credit; }
      if (tx.card || tx.credit) delete existing.account;
      if ((!existing.category || existing.category === 'Outros') && tx.category) existing.category = tx.category;
      delete existing.fromWallet;
    } else if (tx.fromWallet && !existing.card && !existing.account && (tx.card || tx.account)) {
      if (tx.card) { existing.card = tx.card; existing.credit = true; } else existing.account = tx.account;
    }
    if (tx.balanceHint) existing.balanceHint = tx.balanceHint;
    return existing;
  }

  /** Efeito de um lançamento no saldo de uma conta (positivo = entrou dinheiro). */
  function effectOn(t, accId) {
    if (t.card || t.credit) return 0; // crédito só mexe na conta quando a fatura é paga
    if (t.type === 'transfer') return (t.to === accId ? t.amount : 0) - (t.from === accId ? t.amount : 0);
    if (t.account !== accId) return 0;
    if (t.type === 'income') return t.amount;
    if (t.type === 'expense') return -t.amount;
    if (t.type === 'saving') return -(t.dir || 1) * t.amount; // guardar tira da conta, resgatar devolve
    return 0;
  }
  /** Saldo da conta: último saldo conhecido + o que entrou/saiu depois dele. */
  function accountBalance(acc, txs) {
    var base = acc.balance || { value: 0, date: -Infinity }, total = base.value || 0;
    var end = base.date === -Infinity ? -Infinity : base.date;
    (txs || []).forEach(function (t) { if (t.date > end) total += effectOn(t, acc.id); });
    return Math.round(total * 100) / 100;
  }

  /**
   * Transferência entre contas próprias: saiu de uma conta e entrou noutra (mesmo valor, poucos minutos),
   * ou Pix para o próprio nome. Retorna o lançamento par (ou true para Pix ao próprio nome), senão null.
   */
  function findTransferPair(tx, txs, ownerName) {
    if (tx.type !== 'income' && tx.type !== 'expense') return null;
    if (ownerName && tx.type === 'expense' && P.merchantKey(tx.desc).indexOf(P.merchantKey(ownerName)) === 0 && P.merchantKey(ownerName).length >= 5) return true;
    if (!tx.account) return null;
    var want = tx.type === 'income' ? 'expense' : 'income';
    for (var i = txs.length - 1; i >= 0; i--) {
      var t = txs[i];
      if (t === tx || t.type !== want || t.xfer || !t.account || t.account === tx.account || t.card || t.credit) continue;
      if (Math.abs(t.amount - tx.amount) >= 0.005 || Math.abs(t.date - tx.date) > TWIN_WINDOW) continue;
      return t;
    }
    return null;
  }

  var api = { resolvePayment: resolvePayment, matchAccount: matchAccount, findTwin: findTwin, mergeTwin: mergeTwin,
    accountBalance: accountBalance, effectOn: effectOn, findTransferPair: findTransferPair, setPay: setPay, finalsOf: finalsOf,
    byId: byId, TWIN_WINDOW: TWIN_WINDOW };
  if (isNode) module.exports = api;
  else root.GastosPay = api;
})(this);
