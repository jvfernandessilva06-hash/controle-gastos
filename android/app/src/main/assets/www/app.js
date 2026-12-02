(function () {
  'use strict';
  var P = window.GastosParser, I = window.GastosImporter, C = window.GastosCards, IC = window.GastosIcons, Pay = window.GastosPay, RC = window.GastosReceipt, SM = window.GastosSummary;
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var EASE = 'cubic-bezier(.22,1,.36,1)', EASE_SHEET = 'cubic-bezier(.32,.72,0,1)';
  function anim(el, frames, opts) {
    if (REDUCED || !el || !el.animate) { var fake = { finished: Promise.resolve() }; Object.defineProperty(fake, 'onfinish', { set: function (f) { f(); } }); return fake; }
    return el.animate(frames, opts);
  }
  /** Executa fn quando a animação termina, ou após ms (garantia caso o sistema pause as animações). */
  function whenDone(a, ms, fn) {
    var done = false;
    function f() { if (done) return; done = true; fn(); }
    a.onfinish = f; setTimeout(f, ms);
  }

  /* ================= Ponte com o Android (ou modo navegador) ================= */
  var native = typeof window.Android !== 'undefined';
  var bridge = native ? window.Android : {
    loadData: function () { return localStorage.getItem('cg-data'); },
    saveData: function (s) { localStorage.setItem('cg-data', s); return true; },
    takePending: function () { return '[]'; },
    takeIntent: function () { return ''; },
    isListenerEnabled: function () { return false; },
    openListenerSettings: function () { toast('Disponível só no app Android'); },
    openAppSettings: function () { toast('Disponível só no app Android'); },
    openBatterySettings: function () { toast('Disponível só no app Android'); },
    appVersion: function () { return 'navegador'; },
    shareFile: function (name, content, mime) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([content], { type: mime }));
      a.download = name; a.click();
      return true;
    }
  };

  /* ================= Categorias padrão ================= */
  var DEFAULT_CATS = [
    ['expense', 'Alimentação', '#F97316', 'utensils'], ['expense', 'Mercado', '#22C55E', 'cart'], ['expense', 'Transporte', '#3B82F6', 'car'],
    ['expense', 'Combustível', '#EAB308', 'fuel'], ['expense', 'Casa', '#0EA5E9', 'home'], ['expense', 'Contas', '#F59E0B', 'receipt'],
    ['expense', 'Saúde', '#14B8A6', 'cross'], ['expense', 'Assinaturas', '#8B5CF6', 'tv'], ['expense', 'Compras', '#EC4899', 'bag'],
    ['expense', 'Lazer', '#6366F1', 'gamepad'], ['expense', 'Educação', '#4F46E5', 'cap'], ['expense', 'Cuidados pessoais', '#F43F5E', 'person'],
    ['expense', 'Pets', '#B45309', 'paw'], ['expense', 'Viagem', '#06B6D4', 'plane'], ['expense', 'Pix/Transferência', '#8C8178', 'transfer'],
    ['expense', 'Outros', '#6E655D', 'dots'],
    ['income', 'Salário', '#22C55E', 'briefcase'], ['income', 'Pix/Transferência', '#14B8A6', 'transfer'], ['income', 'Estorno', '#38BDF8', 'refund'],
    ['income', 'Rendimentos', '#A855F7', 'chart'], ['income', 'Benefício', '#F2A93B', 'gift'], ['income', 'Outros', '#6E655D', 'dots'],
    ['saving', 'Reserva de emergência', '#4FB89A', 'umbrella']
  ];
  var PALETTE = ['#EC4899', '#8B5CF6', '#4F46E5', '#BE185D', '#F43F5E', '#FB7185', '#22C55E', '#F97316', '#EAB308', '#F59E0B',
    '#14B8A6', '#06B6D4', '#0EA5E9', '#3B82F6', '#6366F1', '#A855F7', '#B45309', '#64748B', '#6B7280'];

  /* ================= Estado ================= */
  function emptyState() { return { version: 3, transactions: [], ignored: [], rules: {}, ruleLabels: {}, acceptedApps: [], budget: 0, imports: [], cards: [], categories: null }; }
  var state = emptyState();
  try { var raw = bridge.loadData(); if (raw) state = Object.assign(state, JSON.parse(raw)); } catch (e) { /* vazio */ }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function migrate() {
    ['ruleLabels', 'rules'].forEach(function (k) { if (!state[k]) state[k] = {}; });
    ['imports', 'cards', 'vouchers', 'ignored', 'acceptedApps', 'transactions', 'gaps'].forEach(function (k) { if (!state[k]) state[k] = []; });
    if (!state.accounts) migrateToAccounts();
    if (!state.scope) state.scope = 'all';
    if (!state.appRules) state.appRules = {};
    if (state.notifySaved == null) state.notifySaved = true;
    // Avisos que não eram transação (propaganda, resumo do mês, cobrança, salário que ainda vai cair, limite novo...)
    // e entraram como lançamento antes da correção
    if (!state.promoClean1) {
      var nTx = state.transactions.length;
      var notTx = function (text, pkg) {
        if (P.isPromo(text)) return true;
        var r = P.parseNotification({ pkg: pkg || 'com.nu.production', app: '', title: '', text: text, time: 0 }, {});
        return !r.ok && !!r.notTx;
      };
      state.transactions = state.transactions.filter(function (t) { return !(t.source === 'auto' && t.raw && notTx(t.raw, t.pkg)); });
      state.ignored = state.ignored.filter(function (x) { return !P.isPromo((x.title || '') + '. ' + (x.text || '')); });
      state.promoRemoved = nTx - state.transactions.length;
      state.promoClean1 = true;
    }
    if (!state.categories || !state.categories.length) state.categories = DEFAULT_CATS.map(function (c) { return { id: uid(), type: c[0], name: c[1], color: c[2], icon: c[3], key: c[1] }; });
    // "key" guarda o nome original que o reconhecimento automático usa, mesmo se a categoria for renomeada
    state.categories.forEach(function (c) {
      if (!c.key && DEFAULT_CATS.some(function (d) { return d[0] === c.type && d[1] === c.name; })) c.key = c.name;
      // Cinzas antigos viram os tons quentes do tema (só se o usuário não trocou a cor)
      var warm = { '#64748B': '#8C8178', '#6B7280': '#6E655D' };
      if (c.key && warm[c.color]) c.color = warm[c.color];
    });
    // Quem já usava o app ganha a categoria de reserva
    DEFAULT_CATS.forEach(function (d) {
      var exists = state.categories.some(function (c) { return c.type === d[0] && (c.key === d[1] || c.name === d[1]); });
      if (!exists && (d[0] === 'saving' ? !state.categories.some(function (c) { return c.type === 'saving'; }) : d[1] === 'Benefício')) {
        state.categories.push({ id: uid(), type: d[0], name: d[1], color: d[2], icon: d[3], key: d[1] });
      }
    });
    state.transactions.forEach(function (t) {
      if (!catOf(t.category, t.type, true)) state.categories.push({ id: uid(), type: t.type, name: t.category, color: '#6E655D', icon: 'dots' });
    });
  }
  function endOfDay(ts) { var d = new Date(ts); d.setHours(23, 59, 59, 999); return d.getTime(); }
  /** Antes havia um saldo único + vouchers; agora cada lugar com dinheiro é uma conta. */
  function migrateToAccounts() {
    state.accounts = [];
    var had = state.transactions.length || state.balance || (state.vouchers || []).length;
    var main = null;
    if (had) {
      var bankName = (state.cards[0] && state.cards[0].bank) || '';
      if (bankName === 'Outro') bankName = '';
      main = { id: uid(), name: bankName || 'Minha conta', kind: 'bank', bankName: bankName, group: 'personal', color: '#F2A93B', pkg: '', last4: '',
        balance: state.balance ? { value: state.balance.value, date: endOfDay(state.balance.date) } : null };
      state.accounts.push(main);
      state.defaultAccount = main.id;
    }
    (state.vouchers || []).forEach(function (v) {
      state.accounts.push({ id: v.id, name: v.name, kind: 'voucher', bankName: '', group: 'personal', color: '#4FB89A', pkg: v.pkg || '', last4: v.last4 || '',
        balance: v.balance || null, rechargeDay: v.rechargeDay || 0 });
    });
    state.transactions.forEach(function (t) {
      if (t.voucher) { t.account = t.voucher; delete t.voucher; }
      else if (main && !t.card && !t.credit && !t.voucherApp && !t.account) t.account = main.id;
    });
    state.cards.forEach(function (c) { if (!c.account && main) c.account = main.id; });
    Object.keys(state.appRules || {}).forEach(function (k) {
      var p = state.appRules[k].pay || '';
      if (/^voucher:/.test(p)) state.appRules[k].pay = 'account:' + p.slice(8);
      else if (!/^(card|account):/.test(p)) state.appRules[k].pay = main ? 'account:' + main.id : '';
    });
    delete state.balance;
    state.vouchers = [];
  }
  function catOf(name, type, strict) {
    var c = state.categories.find(function (x) { return x.type === type && x.name === name; });
    if (c || strict) return c;
    return fallbackCat(type) || { name: 'Outros', color: '#6E655D', icon: 'dots' };
  }
  /** Categoria "coringa" de um tipo: Outros, ou a primeira (a reserva não tem Outros). */
  function fallbackCat(type) {
    return state.categories.find(function (x) { return x.type === type && x.name === 'Outros'; }) ||
      state.categories.find(function (x) { return x.type === type; });
  }
  function resolveCat(name, type) {
    if (catOf(name, type, true)) return name;
    var byKey = state.categories.find(function (c) { return c.type === type && c.key === name; });
    if (byKey) return byKey.name;
    var f = fallbackCat(type);
    return f ? f.name : 'Outros';
  }
  function catsOf(type) { return state.categories.filter(function (c) { return c.type === type; }); }
  migrate();
  if (!native && !state.transactions.length && !localStorage.getItem('cg-demo6')) seedDemo();

  function save() { bridge.saveData(JSON.stringify(state)); }
  function cardById(id) { return state.cards.find(function (c) { return c.id === id; }); }
  function accById(id) { return state.accounts.find(function (a) { return a.id === id; }); }
  function moneyAccounts() { return state.accounts.filter(function (a) { return a.kind !== 'voucher'; }); }
  var KIND_ICON = { bank: 'bank', wallet: 'phone', voucher: 'utensils' };
  /** Pessoal ou Empresa: pela conta do lançamento (ou pela conta que paga a fatura do cartão). */
  function groupOf(t) {
    var a = t.account ? accById(t.account) : null;
    if (!a && t.card) { var c = cardById(t.card); a = c && c.account ? accById(c.account) : null; }
    if (!a && t.type === 'transfer') a = accById(t.from) || accById(t.to);
    return a ? a.group || 'personal' : 'personal';
  }
  /** O lançamento aparece com a conta (ou grupo) escolhido no topo? */
  function inScope(t) { var a = homeAcc(); if (a) return inAcc(t, a.id); return state.scope === 'all' || groupOf(t) === state.scope; }
  function scopedTx() { return state.transactions.filter(inScope); }
  function hasBusiness() { return state.accounts.some(function (a) { return a.group === 'business'; }); }
  /** Crédito, vale ou dinheiro em conta. */
  function kindOf(t) {
    if (t.card || t.credit) return 'credit';
    var a = t.account && accById(t.account);
    if ((a && a.kind === 'voucher') || t.voucherApp) return 'voucher';
    return 'money';
  }
  /** Chave da forma de pagamento: 'account:<id>', 'card:<id>' (ou 'credit'/'vale'/'none' sem cadastro). */
  function payKey(t) {
    if (t.card) return 'card:' + t.card;
    if (t.account) return 'account:' + t.account;
    if (t.voucherApp) return 'vale';
    return t.credit ? 'credit' : 'none';
  }
  function payLabel(t, short) {
    var v = t.account && accById(t.account), c = t.card && cardById(t.card);
    if (v) return (short || v.kind === 'voucher' ? '' : 'Conta ') + v.name;
    if (c) return (short && /cart[aã]o/i.test(c.name) ? '' : 'Cartão ') + c.name + (t.installments > 1 ? ' em ' + t.installments + 'x' : '') + (t.parcel ? ' · parcela ' + t.parcel.k + '/' + t.parcel.n : '');
    if (t.voucherApp) return 'Vale ' + t.voucherApp;
    if (t.credit) return 'Crédito';
    return short ? '' : 'Conta não definida';
  }
  /** Opções de forma de pagamento para selects (lançamento, filtros, regras). */
  function payOptions(selected, first) {
    function opt(k, label) { return '<option value="' + k + '"' + (k === selected ? ' selected' : '') + '>' + esc(label) + '</option>'; }
    return (first || '') +
      moneyAccounts().map(function (a) { return opt('account:' + a.id, 'Conta ' + a.name + (a.kind === 'wallet' ? ' (carteira)' : '')); }).join('') +
      state.accounts.filter(function (a) { return a.kind === 'voucher'; }).map(function (a) { return opt('account:' + a.id, 'Vale ' + a.name); }).join('') +
      state.cards.map(function (c) { return opt('card:' + c.id, 'Cartão de crédito ' + c.name); }).join('');
  }
  function linkCard(tx) {
    if (!tx.credit || tx.card) return;
    var c = C.matchCard(state.cards, { last4: tx.last4, bank: tx.bank });
    if (c) tx.card = c.id;
  }

  var ORDER = ['home', 'list', 'cards', 'reports', 'settings'];
  var view = 'home';
  var cursor = new Date(); cursor.setDate(1);
  var filters = { type: 'all', cat: '', merchant: '', pay: '', q: '' };

  /* ================= Utilidades ================= */
  var fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function money(v) { return fmt.format(v || 0); }
  function moneyShort(v) { return v >= 1000 ? 'R$ ' + (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.', ',') + ' mil' : 'R$ ' + Math.round(v); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sameMonth(ts, d) { var x = new Date(ts); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth(); }
  function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
  function monthTx() { return state.transactions.filter(function (t) { return sameMonth(t.date, cursor) && inScope(t); }); }
  /** Só o que conta nos totais (o usuário pode marcar um lançamento como "não contar"). */
  function counted(txs) { return txs.filter(function (t) { return !t.excluded && !t.xfer && !t.billPay && t.type !== 'saving' && t.type !== 'transfer'; }); }
  /** Quanto foi guardado (líquido: aplicações − resgates) num conjunto de lançamentos. */
  function savedIn(txs) {
    return Math.round(txs.reduce(function (s, t) { return t.type === 'saving' ? s + (t.dir || 1) * t.amount : s; }, 0) * 100) / 100;
  }
  /** Total da reserva: valor informado (se houver) + o que foi guardado/resgatado depois dele. */
  function reserveTotal() {
    var base = state.reserveBase, from = base ? base.date : -Infinity;
    var v = base ? base.value : 0;
    state.transactions.forEach(function (t) { if (t.type === 'saving' && t.date > from) v += (t.dir || 1) * t.amount; });
    return Math.round(v * 100) / 100;
  }
  /** Quanto há nas contas (banco + carteira digital) do escopo atual. null se nenhuma conta tem saldo informado. */
  function moneyTotal() {
    var accs = moneyAccounts().filter(function (a) { return state.scope === 'all' || (a.group || 'personal') === state.scope; });
    if (!accs.some(function (a) { return a.balance; })) return null;
    return Math.round(accs.reduce(function (s, a) { return s + Pay.accountBalance(a, state.transactions); }, 0) * 100) / 100;
  }
  function toInputDate(ts) { var d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function fromInputDate(s, keepTs) {
    var p = s.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]);
    var k = keepTs ? new Date(keepTs) : new Date();
    d.setHours(k.getHours(), k.getMinutes(), k.getSeconds());
    return d.getTime();
  }
  function pctStr(v, total) { return total ? String(Math.round(v / total * 1000) / 10).replace('.', ',') + '%' : '0%'; }
  function dm(d) { return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); }
  var CHEV = '<svg class="ln chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function ci(icon, color, size) { return '<span class="ci' + (size ? ' ' + size : '') + '" style="background:' + color + '">' + IC.svg(icon) + '</span>'; }
  function catIco(name, type, size) { var c = catOf(name, type); return ci(c.icon, c.color, size); }

  /* ================= Tooltip ================= */
  var tip = $('tooltip');
  function showTip(ev, html) {
    tip.innerHTML = html; tip.classList.add('show');
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(Math.max(8, ev.clientX - w / 2), innerWidth - w - 8) + 'px';
    var top = ev.clientY - h - 14; tip.style.top = (top < 8 ? ev.clientY + 18 : top) + 'px';
  }
  function hideTip() { tip.classList.remove('show'); }
  window.addEventListener('scroll', hideTip, { passive: true });

  /* ================= Notificações capturadas ================= */
  function isDuplicate(tx) {
    return state.transactions.some(function (t) {
      if (t.type !== tx.type || Math.abs(t.amount - tx.amount) >= 0.005) return false;
      if (t.source === 'auto') return Math.abs(t.date - tx.date) < 180000;
      if (t.source === 'import') return sameDay(t.date, tx.date);
      return false;
    });
  }
  /** Saldo que o próprio app do vale informou ("seu saldo é R$ X") vira o saldo da conta do vale. */
  function applyBalanceHint(t) {
    if (!t.balanceHint) return;
    var v = t.account && accById(t.account);
    if (v && (!v.balance || t.date >= v.balance.date)) {
      // O saldo informado não bate com a conta do app? Saiu/entrou dinheiro que o app não viu.
      if (v.balance) noteGap(v, t.balanceHint.value - Pay.accountBalance(v, state.transactions), t.date);
      v.balance = { value: t.balanceHint.value, date: t.date };
    }
    delete t.balanceHint;
  }
  /** Guarda a diferença de saldo para o Início perguntar se quer lançar. */
  function noteGap(a, diff, date) {
    diff = Math.round(diff * 100) / 100;
    if (Math.abs(diff) < 1) return;
    state.gaps = (state.gaps || []).filter(function (g) { return g.account !== a.id; });
    state.gaps.push({ id: uid(), account: a.id, amount: diff, date: date });
  }
  /** Lança a diferença como gasto/entrada "não identificado" logo antes do saldo informado, e abre para editar. */
  function launchGap(a, diff, date) {
    var tx = { id: uid(), type: diff < 0 ? 'expense' : 'income', amount: Math.abs(Math.round(diff * 100) / 100), desc: diff < 0 ? 'Gasto não identificado' : 'Entrada não identificada',
      category: resolveCat('Outros', diff < 0 ? 'expense' : 'income'), date: date - 1, account: a.id, source: 'manual' };
    state.transactions.push(tx);
    save(); render(); refreshPages();
    openTx(tx);
    toast('Lançado. Se lembrar o que foi, troque o nome e a categoria.');
  }
  /**
   * Transforma uma notificação capturada em lançamento.
   * Retorna 'added', 'merged' (era a mesma compra de outra notificação), 'ignored' ou 'skip'.
   */
  function ingest(n) {
    var r = P.parseNotification(n, { acceptedApps: state.acceptedApps, rules: state.rules, appRules: state.appRules });
    if (!r.ok) {
      if (r.promo || P.isPromo((n.title || '') + '. ' + (n.text || ''))) return 'skip'; // propaganda do banco: nem guarda
      if (r.unknownApp &&!/compra|pix|pagamento|transfer|debito|credito|recebe|r\$/.test(P.norm(n.title + ' ' + n.text))) return 'skip';
      state.ignored.unshift({ id: n.id, pkg: n.pkg, app: n.app, title: n.title, text: n.text, time: n.time, reason: r.reason, unknownApp: !!r.unknownApp });
      return 'ignored';
    }
    var tx = r.tx;
    tx.nid = n.id; tx.pkg = n.pkg;
    tx.category = resolveCat(tx.category, tx.type);
    Pay.resolvePayment(tx, state);
    markBillPay(tx);
    autoAccount(tx);
    var twin = Pay.findTwin(tx, state.transactions);
    if (twin) { Pay.mergeTwin(twin, tx); applyBalanceHint(twin); return 'merged'; }
    tx.id = uid();
    if (!tx.billPay) markTransfer(tx);
    state.transactions.push(tx);
    applyBalanceHint(tx);
    return 'added';
  }
  /**
   * Primeiro aviso de um banco ou vale que ainda não tem conta: cria a conta dele (sem saldo até o usuário informar),
   * para o gasto não cair na conta de outro banco.
   */
  function autoAccount(tx) {
    if (tx.account || tx.card || tx.credit || tx.type === 'transfer' || tx.fromWallet) return;
    var bank = P.bankFor(tx.pkg), vApp = tx.voucherApp;
    var name = vApp || bank;
    if (!name) return;
    var acc = { id: uid(), name: name, kind: vApp ? 'voucher' : 'bank', bankName: name, pkg: tx.pkg || '', group: 'personal',
      color: vApp ? '#4FB89A' : CARD_COLORS[state.accounts.length % CARD_COLORS.length], last4: '', balance: null, auto: true };
    state.accounts.push(acc);
    if (!vApp && !state.defaultAccount) state.defaultAccount = acc.id;
    tx.account = acc.id;
    newAccounts.push(name);
  }
  var newAccounts = [];
  /**
   * Pagamento da fatura do cartão (aviso do banco ou Pix para o próprio banco do cartão):
   * sai da conta, mas não conta como gasto. Liga ao cartão do mesmo banco.
   */
  function billCardFor(bank) {
    var b = P.norm(bank || '');
    var list = state.cards.filter(function (c) { return b && c.bank && P.norm(c.bank) === b; });
    return list.length ? list[0] : !b && state.cards.length === 1 ? state.cards[0] : null;
  }
  function markBillPay(tx) {
    if (tx.type !== 'expense' || tx.card || tx.credit) return;
    if (tx.billPay !== true) {
      // Pix para "Banco Inter"/"Inter" pagando a fatura do cartão do mesmo banco
      var d = P.norm(tx.desc || '');
      var own = d && state.cards.filter(function (c) {
        var b = P.norm(c.bank || '');
        return b && (d === b || d === 'banco ' + b || d.indexOf('banco ' + b + ' ') === 0 || (d.indexOf(b + ' s') === 0 && d.length <= b.length + 6));
      })[0];
      if (!own) return;
      tx.billPay = { card: own.id };
    } else {
      var c = billCardFor(tx.bank);
      tx.billPay = { card: c ? c.id : '' };
      if (c && c.account && !tx.account) tx.account = c.account;
    }
    tx.desc = 'Pagamento da fatura';
  }
  /** Dinheiro que só mudou de uma conta sua para outra não é gasto nem entrada. */
  function markTransfer(tx) {
    var pair = Pay.findTransferPair(tx, state.transactions, state.ownerName);
    if (!pair) return false;
    tx.xfer = true;
    if (pair !== true) pair.xfer = true;
    return true;
  }
  /**
   * Dias sem nenhum aviso de banco chegar (0 = tudo certo). Só avisa a partir de 3 dias, se o registro
   * automático já funcionou alguma vez, e não de novo depois que o usuário disse "não comprei nada".
   */
  var QUIET_DAYS = 3;
  function quietDays(now) {
    now = now || Date.now();
    var last = Math.max(state.lastAutoAt || 0, state.quietOk || 0);
    state.transactions.forEach(function (t) { if (t.source === 'auto' && t.date > last && t.date <= now) last = t.date; });
    state.ignored.forEach(function (x) { if (x.time > last && x.time <= now) last = x.time; });
    if (!last) return 0;
    var d = Math.floor((now - last) / 864e5);
    return d >= QUIET_DAYS ? d : 0;
  }
  function processPending() {
    var items;
    try { items = JSON.parse(bridge.takePending() || '[]'); } catch (e) { items = []; }
    if (!items.length) return 0;
    var added = 0;
    items.forEach(function (n) {
      if (n.time > (state.lastAutoAt || 0)) state.lastAutoAt = n.time; // qualquer aviso (até propaganda) prova que o registro está vivo
      if (state.transactions.some(function (t) { return t.nid === n.id; })) return;
      if (state.ignored.some(function (x) { return x.id === n.id; })) return;
      // A fila já foi esvaziada: um erro numa notificação não pode fazer as outras (nem ela) sumirem
      try { if (ingest(n) === 'added') added++; }
      catch (e) {
        state.ignored.unshift({ id: n.id, pkg: n.pkg, app: n.app, title: n.title, text: n.text, time: n.time, reason: 'erro ao ler esta notificação', unknownApp: false });
      }
    });
    state.ignored = state.ignored.slice(0, 100);
    save();
    return added;
  }

  /* ================= Navegação com deslize ================= */
  function moveInd() {
    var tab = document.querySelector('.tab.active'), ind = $('tabInd');
    if (!tab) return;
    var vertical = getComputedStyle($('tabs')).flexDirection === 'column';
    if (vertical) { ind.style.width = ''; ind.style.height = tab.offsetHeight + 'px'; ind.style.transform = 'translateY(' + tab.offsetTop + 'px)'; }
    else { ind.style.height = ''; ind.style.width = tab.offsetWidth + 'px'; ind.style.transform = 'translateX(' + tab.offsetLeft + 'px)'; }
  }
  window.addEventListener('resize', moveInd);

  /** Para qualquer animação ainda rodando dentro de um elemento (evita animações empilhadas ao trocar rápido). */
  function stopAnims(el) {
    if (!el || !el.getAnimations) return;
    el.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); });
  }
  function stagger(root) {
    var kids = Array.prototype.filter.call(root.children, function (c) { return !c.classList.contains('monthbar') && c.offsetHeight; });
    kids.slice(0, 4).forEach(function (c, i) {
      anim(c, [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: i * 30, easing: EASE, fill: 'backwards' });
    });
  }
  var lastGo = 0;
  var navHistory = []; // abas visitadas, para o "voltar" levar à tela anterior
  function go(v, opts) {
    opts = opts || {};
    if (v === view && !opts.force) { render(); return; }
    if (!opts.back && v !== view) { navHistory.push(view); if (navHistory.length > 30) navHistory.shift(); }
    var dir = ORDER.indexOf(v) >= ORDER.indexOf(view) ? 1 : -1;
    var from = $('view-' + view), to = $('view-' + v);
    var rapid = Date.now() - lastGo < 450; // trocando rápido: só um fade curto, sem cascata
    lastGo = Date.now();
    stopAnims(from); stopAnims(to);
    from.classList.remove('active'); from.style.transform = ''; from.style.opacity = '';
    to.classList.add('active');
    view = v;
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.go === v); });
    moveInd();
    $('addBtn').classList.toggle('hide', v === 'settings' || v === 'cards');
    window.scrollTo(0, 0);
    render();
    if (rapid) { anim(to, [{ opacity: .4 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' }); return; }
    anim(to, [{ transform: 'translateX(' + dir * 24 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: EASE });
    stagger(to);
  }
  $$('[data-go]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.go === 'list' && !b.classList.contains('tab')) filters = { type: 'all', cat: '', merchant: '', pay: '', q: '' };
      go(b.dataset.go);
    });
  });

  // Arrastar para os lados troca de aba, acompanhando o dedo
  (function () {
    var sw = null, root = $('views');
    var SKIP = '.cc-strip, .table-wrap, .chips, input, select, textarea, .donut, .daily, .inv-chart, .colors, .filter-panel';
    root.addEventListener('touchstart', function (e) {
      if (pageStack.length || document.querySelector('.sheet-bg.open') || e.target.closest(SKIP)) return;
      var t = e.touches[0];
      if (t.clientX < 32 || t.clientX > innerWidth - 32) return; // começa na borda = gesto de voltar do sistema
      sw = { x: t.clientX, y: t.clientY, t: Date.now(), axis: null, dx: 0 };
    }, { passive: true });
    root.addEventListener('touchmove', function (e) {
      if (!sw) return;
      var t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (!sw.axis) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; sw.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y'; }
      if (sw.axis !== 'x') return;
      var idx = ORDER.indexOf(view), edge = (dx > 0 && idx === 0) || (dx < 0 && idx === ORDER.length - 1);
      sw.dx = edge ? dx * 0.2 : dx * 0.85;
      var el = $('view-' + view);
      el.style.transform = 'translateX(' + sw.dx + 'px)';
      el.style.opacity = String(1 - Math.min(0.6, Math.abs(sw.dx) / 500));
    }, { passive: true });
    function end() {
      if (!sw || sw.axis !== 'x') { sw = null; return; }
      var el = $('view-' + view), dx = sw.dx, speed = Math.abs(dx) / Math.max(1, Date.now() - sw.t);
      var next = ORDER.indexOf(view) + (dx < 0 ? 1 : -1);
      var op = el.style.opacity || '1';
      sw = null;
      if ((Math.abs(dx) > innerWidth * 0.2 || speed > 0.45) && next >= 0 && next < ORDER.length) {
        var a = anim(el, [{ transform: 'translateX(' + dx + 'px)', opacity: op }, { transform: 'translateX(' + (dx < 0 ? -90 : 90) + 'px)', opacity: 0 }], { duration: 150, easing: 'ease-out' });
        whenDone(a, 200, function () { el.style.transform = ''; el.style.opacity = ''; go(ORDER[next]); });
      } else {
        el.style.transform = ''; el.style.opacity = '';
        anim(el, [{ transform: 'translateX(' + dx + 'px)', opacity: op }, { transform: 'none', opacity: 1 }], { duration: 260, easing: EASE });
      }
    }
    root.addEventListener('touchend', end);
    // Cancelado (ex.: o sistema assumiu o gesto): volta para o lugar, sem trocar de aba
    root.addEventListener('touchcancel', function () {
      if (!sw) return;
      var el = $('view-' + view); sw = null; el.style.transform = ''; el.style.opacity = '';
    });
  })();

  /* ================= Páginas (deslizam da direita) ================= */
  var pageStack = [];
  function openPage(title, build) {
    var pg = document.createElement('div');
    pg.className = 'page';
    pg.innerHTML = '<div class="page-in"><div class="page-head"><button class="back" aria-label="Voltar"><svg class="ln" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button><h1></h1></div><div class="page-body"></div></div>';
    pg.querySelector('h1').textContent = title;
    $('pages').appendChild(pg);
    var p = { el: pg, body: pg.querySelector('.page-body'), build: build };
    pageStack.push(p);
    build(p.body);
    pg.querySelector('.back').onclick = closePage;
    anim(pg, [{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 320, easing: EASE_SHEET });
    var v = $('views'); v.classList.add('pushed'); v.style.transform = 'translateX(-18%)'; v.style.opacity = '.4';
    $('addBtn').classList.add('hide');
  }
  function closePage() {
    var p = pageStack.pop(); if (!p) return;
    var from = p.el.style.transform || 'none';
    var a = anim(p.el, [{ transform: from }, { transform: 'translateX(100%)' }], { duration: 240, easing: EASE_SHEET });
    whenDone(a, 300, function () { p.el.remove(); });
    if (!pageStack.length) {
      var v = $('views'); v.style.transform = ''; v.style.opacity = '';
      $('addBtn').classList.toggle('hide', view === 'settings' || view === 'cards');
      render();
    } else refreshPages();
  }
  function refreshPages() { pageStack.forEach(function (p) { var st = p.el.scrollTop; p.body.innerHTML = ''; p.build(p.body); p.el.scrollTop = st; }); }
  function edgeSwipe(pg) {
    var s = null;
    pg.addEventListener('touchstart', function (e) { var t = e.touches[0]; if (t.clientX < 28) s = { x: t.clientX, dx: 0, t: Date.now() }; }, { passive: true });
    pg.addEventListener('touchmove', function (e) {
      if (!s) return; s.dx = Math.max(0, e.touches[0].clientX - s.x); pg.style.transform = 'translateX(' + s.dx + 'px)';
    }, { passive: true });
    pg.addEventListener('touchend', function () {
      if (!s) return;
      var dx = s.dx, fast = dx / Math.max(1, Date.now() - s.t) > 0.5; s = null;
      if (dx > innerWidth * 0.33 || (fast && dx > 30)) closePage();
      else { pg.style.transform = ''; anim(pg, [{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], { duration: 300, easing: EASE }); }
    });
  }

  /* ================= Painéis que sobem (sheets) ================= */
  var sheetClosers = {};
  function showSheet(id) {
    var bg = $(id), sh = bg.querySelector('.sheet');
    bg.classList.add('open'); sh.scrollTop = 0; sh.style.transform = '';
    anim(bg, [{ backgroundColor: 'rgba(0,0,0,0)' }, { backgroundColor: 'rgba(0,0,0,.55)' }], { duration: 220 });
    anim(sh, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 340, easing: EASE_SHEET });
  }
  function hideSheet(id, cb) {
    var bg = $(id), sh = bg.querySelector('.sheet');
    if (!bg.classList.contains('open')) { if (cb) cb(); return; }
    var cur = sh.style.transform || 'none';
    anim(bg, [{ backgroundColor: 'rgba(0,0,0,.55)' }, { backgroundColor: 'rgba(0,0,0,0)' }], { duration: 200 });
    var a = anim(sh, [{ transform: cur }, { transform: 'translateY(105%)' }], { duration: 220, easing: 'cubic-bezier(.4,0,1,1)' });
    whenDone(a, 280, function () { bg.classList.remove('open'); sh.style.transform = ''; if (cb) cb(); });
  }
  // Arrastar o painel para baixo fecha
  $$('.sheet-bg').forEach(function (bg) {
    var sh = bg.querySelector('.sheet'), s = null;
    bg.addEventListener('click', function (e) { if (e.target === bg && sheetClosers[bg.id]) sheetClosers[bg.id](); });
    sh.addEventListener('touchstart', function (e) {
      if (sh.scrollTop > 0 || e.target.closest('.cat-grid, .icon-grid, .colors, .imp-list, input, select, textarea')) return;
      s = { y: e.touches[0].clientY, dy: 0, t: Date.now() };
    }, { passive: true });
    sh.addEventListener('touchmove', function (e) {
      if (!s) return; s.dy = Math.max(0, e.touches[0].clientY - s.y);
      if (s.dy > 4) sh.style.transform = 'translateY(' + s.dy + 'px)';
    }, { passive: true });
    sh.addEventListener('touchend', function () {
      if (!s) return;
      var dy = s.dy, fast = dy / Math.max(1, Date.now() - s.t) > 0.6; s = null;
      if ((dy > 110 || (fast && dy > 30)) && sheetClosers[bg.id]) sheetClosers[bg.id]();
      else if (dy > 0) { sh.style.transform = ''; anim(sh, [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 320, easing: EASE }); }
    });
  });

  /* ================= Caixas de diálogo do app (no lugar do prompt/confirm do Android) ================= */
  var dlg = null;
  /**
   * o = { title, text, ok, cancel, danger, input: true, money: true, allowNeg, value, placeholder }
   * cb(resultado): null = cancelou; true = confirmou; texto ou número quando há campo.
   */
  function uiDialog(o, cb) {
    if (dlg) closeDialog(null, true);
    var bg = document.createElement('div'); bg.className = 'dlg-bg';
    var startNeg = o.money && typeof o.value === 'number' && o.value < 0;
    var shown = o.money ? (typeof o.value === 'number' ? Math.abs(o.value).toFixed(2).replace('.', ',') : '') : (o.value || '');
    bg.innerHTML = '<div class="dlg" role="dialog" aria-modal="true">' +
      (o.title ? '<h3>' + esc(o.title) + '</h3>' : '') +
      (o.text ? '<p>' + esc(o.text) + '</p>' : '') +
      (o.input ? (o.money
        ? '<div class="dlg-money"><span>R$</span><input id="dlgIn" type="text" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>' +
          (o.allowNeg ? '<label class="dlg-neg"><input type="checkbox" id="dlgNeg"' + (startNeg ? ' checked' : '') + '><span>Saldo negativo</span></label>' : '')
        : '<input id="dlgIn" class="dlg-text" type="text" autocomplete="off" placeholder="' + esc(o.placeholder || '') + '">') : '') +
      '<div class="dlg-actions"><button type="button" class="btn ghost" data-r="0">' + esc(o.cancel || 'Cancelar') + '</button>' +
      '<button type="button" class="btn' + (o.danger ? ' danger' : '') + '" data-r="1">' + esc(o.ok || 'OK') + '</button></div></div>';
    document.body.appendChild(bg);
    var box = bg.querySelector('.dlg'), inp = bg.querySelector('#dlgIn');
    if (inp) inp.value = shown;
    if (inp && o.money) {
      var fit = function () { inp.style.width = Math.max(4, inp.value.length + 0.6) + 'ch'; };
      inp.addEventListener('input', fit); fit();
    }
    dlg = { bg: bg, cb: cb };
    function finish(ok) {
      var res = ok ? true : null;
      if (ok && inp) {
        if (o.money) {
          var n = P.parseBRL(inp.value.replace(/R\$\s?/, '').replace('-', ''));
          if (!inp.value.trim() || !isFinite(n)) { nudge(); return; }
          var neg = /^\s*-/.test(inp.value) || (bg.querySelector('#dlgNeg') && bg.querySelector('#dlgNeg').checked);
          res = Math.round((neg ? -n : n) * 100) / 100;
        } else {
          res = inp.value.trim();
          if (!res) { nudge(); return; }
        }
      }
      closeDialog(res);
    }
    function nudge() { inp.focus(); anim(box, [{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 240 }); }
    bg.addEventListener('click', function (e) {
      if (e.target === bg) { closeDialog(null); return; }
      var b = e.target.closest('[data-r]'); if (b) finish(b.dataset.r === '1');
    });
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } });
    anim(bg, [{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
    anim(box, [{ opacity: 0, transform: 'translateY(14px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
    if (inp) setTimeout(function () { inp.focus(); if (inp.value) inp.select(); }, 80);
  }
  function closeDialog(res, silent) {
    var d = dlg; if (!d) return; dlg = null;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    var a = anim(d.bg, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 });
    whenDone(a, 220, function () { if (d.bg.parentNode) d.bg.parentNode.removeChild(d.bg); });
    if (!silent && d.cb) d.cb(res);
  }
  /** Pergunta sim/não; só chama fn se confirmar. */
  function uiConfirm(o, fn) { uiDialog(o, function (r) { if (r) fn(); }); }

  /* ================= Render geral ================= */
  /** Barra do topo de cada aba: conta escolhida (vale para o app inteiro) + mês. */
  function renderMonthbars() {
    if (!hasBusiness() && state.scope !== 'all') state.scope = 'all';
    var sel = homeAcc();
    var label = sel ? sel.name : state.scope === 'personal' ? 'Contas pessoais' : state.scope === 'business' ? 'Contas da empresa' : 'Todas as contas';
    var dot = sel ? sel.color || 'var(--accent)' : 'var(--ink-2)';
    accMenuOpen = false;
    $$('.monthbar').forEach(function (mb) {
      mb.innerHTML = '<button class="acc-pick" aria-haspopup="true"><i class="acc-dot" style="background:' + dot + '"></i><span>' + esc(label) + '</span>' +
        '<svg class="ln chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>' +
        (mb.classList.contains('nomonth') ? '' : '<div class="m-pill"><button class="m-arrow" data-d="-1" aria-label="Mês anterior"><svg class=\"ln\" viewBox=\"0 0 24 24\"><path d=\"M15 18l-6-6 6-6\"/></svg></button>' +
          '<span>' + monthName(false) + '</span><button class="m-arrow" data-d="1" aria-label="Próximo mês"><svg class=\"ln\" viewBox=\"0 0 24 24\"><path d=\"M9 18l6-6-6-6\"/></svg></button></div>') +
        '<div class="acc-menu" role="menu"></div>';
      $$('.m-arrow', mb).forEach(function (b) { b.onclick = function () { changeMonth(+b.dataset.d); }; });
      mb.querySelector('.acc-pick').onclick = function (e) { e.stopPropagation(); toggleAccMenu(!accMenuOpen); };
      mb.querySelector('.acc-menu').addEventListener('click', onAccMenuClick);
    });
  }
  function changeMonth(d) {
    cursor.setMonth(cursor.getMonth() + d);
    render();
    var root = $('view-' + view);
    stopAnims(root);
    Array.prototype.forEach.call(root.children, function (c, i) {
      if (c.classList.contains('monthbar') || !c.offsetHeight) return;
      anim(c, [{ transform: 'translateX(' + d * 20 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: Math.min(i, 4) * 15, easing: EASE, fill: 'backwards' });
    });
  }
  function render() {
    renderMonthbars();
    var all = monthTx(), txs = counted(all), inc = 0, out = 0;
    txs.forEach(function (t) { if (t.type === 'income') inc += t.amount; else out += t.amount; });
    hideTip();
    if (view === 'home') renderHome(txs, inc, out, all, savedIn(all));
    if (view === 'list') renderList(all);
    if (view === 'cards') renderCards();
    if (view === 'reports') renderReports(txs, out, inc);
    if (view === 'settings') renderSettings();
  }

  /**
   * Situação das faturas de um cartão hoje: a aberta (quanto veio de cada mês do calendário),
   * a fechada que ainda falta pagar e quanto vence neste mês (para o saldo previsto).
   */
  function cardOutlook(c, now) {
    var invs = C.invoices(c, state.transactions), openKey = C.currentKey(c, now), open = invs[openKey] || null, closed = null;
    var prev = invs[C.addMonths(openKey, -1)];
    if (prev) { var st = C.status(c, prev.key, now, prev); if ((st === 'closed' || st === 'late') && prev.rest > 0) closed = prev; }
    var byM = {};
    (open ? open.items : []).forEach(function (it) {
      var d = new Date(it.tx.date), k = d.getFullYear() * 12 + d.getMonth();
      byM[k] = (byM[k] || 0) + it.amount;
    });
    var byMonth = Object.keys(byM).sort().filter(function (k) { return Math.abs(byM[k]) >= 0.005; }).map(function (k) {
      return { m: new Date(Math.floor(k / 12), k % 12, 1).toLocaleDateString('pt-BR', { month: 'long' }), v: Math.round(byM[k] * 100) / 100 };
    });
    var n = new Date(now), dueThisMonth = 0;
    [closed, open].forEach(function (inv) {
      if (!inv) return;
      var due = C.dueDate(c, inv.key);
      if (due.getFullYear() === n.getFullYear() && due.getMonth() === n.getMonth() && C.status(c, inv.key, now, inv) !== 'paid') dueThisMonth += inv.rest;
    });
    return { openKey: openKey, open: open, closed: closed, byMonth: byMonth, dueThisMonth: Math.round(dueThisMonth * 100) / 100 };
  }
  /* ---------- Rosca ---------- */
  function renderDonut(el, txs, opts) {
    if (typeof opts === 'number') opts = { legend: opts };
    opts = opts || {};
    var maxLegend = opts.legend;
    var by = {}, total = 0;
    txs.forEach(function (t) { if (t.type === 'expense') { by[t.category] = (by[t.category] || 0) + t.amount; total += t.amount; } });
    if (!total) { el.innerHTML = '<div class="empty">Nenhum gasto neste mês.</div>'; return; }
    var names = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
    var slices = names.slice(0, 6).map(function (n) { return { name: n, value: by[n], color: catOf(n, 'expense').color, cats: [n] }; });
    if (names.length > 6) {
      var rest = names.slice(6);
      slices.push({ name: 'Demais', value: rest.reduce(function (s, n) { return s + by[n]; }, 0), color: '#4A443E', cats: rest });
    }
    var r = 62, Cc = 2 * Math.PI * r, off = 0, gap = slices.length > 1 ? 2 : 0, segs = '', hits = '';
    slices.forEach(function (s, i) {
      var len = s.value / total * Cc, dash = Math.max(0.01, len - gap);
      var a = ' cx="75" cy="75" r="' + r + '" stroke-dasharray="' + dash + ' ' + (Cc - dash) + '" stroke-dashoffset="' + (-off) + '" data-i="' + i + '"';
      segs += '<circle class="seg"' + a + ' stroke="' + s.color + '"/>';
      hits += '<circle class="hit"' + a + '/>';
      off += len;
    });
    var legend = slices.slice(0, maxLegend || 7).map(function (s, i) {
      return '<button class="leg" data-i="' + i + '"><i style="background:' + s.color + '"></i><span>' + esc(s.name) + '</span><b>' + pctStr(s.value, total) + '</b></button>';
    }).join('');
    el.innerHTML = '<div class="donut-wrap"><div class="donut"><svg viewBox="0 0 150 150">' + segs + hits + '</svg><div class="center"><small>' + (opts.label || 'Gastos') + '</small><b>' + money(total) + '</b></div></div><div class="legend">' + legend + '</div></div>';
    // Só transform/opacity: roda na GPU e não disputa com a troca de tela
    anim(el.querySelector('.donut svg'), [{ transform: 'rotate(-150deg) scale(.88)', opacity: 0 }, { transform: 'rotate(-90deg) scale(1)', opacity: 1 }],
      { duration: 360, easing: EASE });
    function hl(i, on) {
      $$('.seg', el).forEach(function (c) { c.classList.toggle('hl', on && +c.dataset.i === i); c.style.opacity = on && +c.dataset.i !== i ? .35 : 1; });
      $$('.leg', el).forEach(function (l) { l.classList.toggle('hl', on && +l.dataset.i === i); });
    }
    function tipFor(ev, i) { var s = slices[i]; showTip(ev, '<b>' + money(s.value) + '</b><span>' + esc(s.name) + ' · ' + pctStr(s.value, total) + '</span>'); }
    $$('.hit', el).forEach(function (c) {
      var i = +c.dataset.i;
      c.addEventListener('pointermove', function (ev) { hl(i, true); tipFor(ev, i); });
      c.addEventListener('pointerleave', function () { hl(i, false); hideTip(); });
      c.addEventListener('click', function (ev) { hl(i, true); tipFor(ev, i); });
    });
    $$('.leg', el).forEach(function (l) {
      var i = +l.dataset.i;
      l.addEventListener('pointerenter', function () { hl(i, true); });
      l.addEventListener('pointerleave', function () { hl(i, false); });
      l.addEventListener('click', function () {
        var s = slices[i];
        if (opts.pick) opts.pick(s); else openList({ type: 'expense', cat: s.cats.length === 1 ? s.cats[0] : '' });
      });
    });
  }

  /* ---------- Início ---------- */
  /* ---------- Conta escolhida (vale para Início, Lançamentos, Cartões e Relatórios) ---------- */
  /** Conta escolhida no topo (null = todas). Começa na conta principal. */
  function homeAcc() {
    if (state.homeAccount === undefined) state.homeAccount = state.defaultAccount || '';
    return state.homeAccount ? accById(state.homeAccount) || null : null;
  }
  /** O lançamento mexe nessa conta? (inclui compras nos cartões que ela paga e transferências) */
  function inAcc(t, id) {
    if (t.account === id) return true;
    if (t.type === 'transfer') return t.from === id || t.to === id;
    if (t.card) { var c = cardById(t.card); return !!(c && c.account === id); }
    return false;
  }
  /** Cartões que aparecem com a conta/grupo escolhido. */
  function visibleCards() {
    var sel = homeAcc();
    return state.cards.filter(function (c) {
      if (sel) return c.account === sel.id;
      if (state.scope === 'all') return true;
      var a = c.account && accById(c.account);
      return (a ? a.group || 'personal' : 'personal') === state.scope;
    });
  }
  function monthName(full) {
    var m = cursor.toLocaleDateString('pt-BR', { month: 'long' });
    m = m.charAt(0).toUpperCase() + m.slice(1);
    return cursor.getFullYear() !== new Date().getFullYear() ? (full ? m : m.slice(0, 3)) + ' ' + cursor.getFullYear() : m;
  }
  var accMenuOpen = false;
  function curMenu() { return $('view-' + view).querySelector('.acc-menu'); }
  function renderAccMenu(m) {
    var sel = homeAcc(), cur = sel ? sel.id : state.scope === 'all' ? '' : 'g:' + state.scope;
    function row(id, color, name, sub, val, neg) {
      return '<button class="acc-opt' + (cur === id ? ' on' : '') + '" data-acc="' + id + '" role="menuitem"><i class="acc-dot" style="background:' + color + '"></i>' +
        '<span class="nm">' + esc(name) + (sub ? '<small>' + sub + '</small>' : '') + '</span><b' + (neg ? ' class="neg"' : '') + '>' + val + '</b></button>';
    }
    function groupTotal(g) {
      var accs = moneyAccounts().filter(function (a) { return !g || (a.group || 'personal') === g; });
      if (!accs.some(function (a) { return a.balance; })) return null;
      return Math.round(accs.reduce(function (s, a) { return s + Pay.accountBalance(a, state.transactions); }, 0) * 100) / 100;
    }
    var tot = groupTotal(null), biz = hasBusiness();
    var html = row('', 'var(--ink-2)', 'Todas as contas', 'resumo geral', tot == null ? '—' : money(tot), tot < 0);
    if (biz) {
      var tp = groupTotal('personal'), tb = groupTotal('business');
      html += row('g:personal', 'var(--ink-2)', 'Contas pessoais', 'só as pessoais', tp == null ? '—' : money(tp), tp < 0) +
        row('g:business', 'var(--ink-2)', 'Contas da empresa', 'só as da empresa', tb == null ? '—' : money(tb), tb < 0);
    }
    html += '<div class="acc-sep"></div>' + state.accounts.map(function (a) {
      var b = Pay.accountBalance(a, state.transactions);
      var sub = a.kind === 'voucher' ? 'Vale' + (a.rechargeDay ? ' · recarga dia ' + a.rechargeDay : '') : a.kind === 'wallet' ? 'Carteira digital' : 'Conta';
      if (state.defaultAccount === a.id) sub += ' · principal';
      if (biz && a.group === 'business') sub += ' · empresa';
      return row(a.id, a.color || 'var(--accent)', a.name, sub, a.balance ? money(b) : '—', a.balance && b < 0);
    }).join('') +
      '<div class="acc-sep"></div>' +
      '<div class="acc-res"><i class="acc-dot" style="background:#4FB89A"></i><span class="nm">Reserva de emergência</span><b>' + money(reserveTotal()) + '</b></div>' +
      '<button class="acc-manage" data-manage="1">' + (state.accounts.length ? 'Gerenciar contas' : '+ Cadastrar conta') + '</button>';
    m.innerHTML = html;
  }
  function toggleAccMenu(open) {
    if (open === accMenuOpen) return;
    var m = curMenu();
    if (!m) { accMenuOpen = false; return; }
    accMenuOpen = open;
    m.parentNode.querySelector('.acc-pick').classList.toggle('open', open);
    if (open) {
      renderAccMenu(m); m.classList.add('open');
      anim(m, [{ opacity: 0, transform: 'translateY(-6px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
    } else {
      var a = anim(m, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px) scale(.98)' }], { duration: 140 });
      whenDone(a, 190, function () { if (!accMenuOpen) m.classList.remove('open'); });
    }
  }
  function onAccMenuClick(e) {
    e.stopPropagation();
    var b = e.target.closest('[data-acc]');
    if (b) { toggleAccMenu(false); pickAccount(b.dataset.acc); return; }
    if (e.target.closest('[data-manage]')) { toggleAccMenu(false); openAccountsPage(); }
  }
  /** Troca a conta (ou o grupo Pessoal/Empresa) que o app inteiro está mostrando. */
  function pickAccount(v) {
    var cur = state.homeAccount ? state.homeAccount : state.scope === 'all' ? '' : 'g:' + state.scope;
    if (cur === v) return;
    if (/^g:/.test(v)) { state.scope = v.slice(2); state.homeAccount = ''; }
    else { state.scope = 'all'; state.homeAccount = v; }
    selCard = null; invKey = null;
    save(); render();
    var root = $('view-' + view); stopAnims(root);
    Array.prototype.forEach.call(root.children, function (c, i) {
      if (c.classList.contains('monthbar') || !c.offsetHeight) return;
      anim(c, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: Math.min(i, 5) * 25, easing: EASE, fill: 'backwards' });
    });
  }
  document.addEventListener('click', function () { if (accMenuOpen) toggleAccMenu(false); });

  function renderHome(txs, inc, out, all, saved) {
    var sel = homeAcc();
    if (sel) {
      // Só o que passou por essa conta (e pelos cartões que ela paga)
      all = state.transactions.filter(function (t) { return sameMonth(t.date, cursor) && inAcc(t, sel.id); });
      txs = counted(all); inc = 0; out = 0;
      txs.forEach(function (t) { if (t.type === 'income') inc += t.amount; else out += t.amount; });
    }
    var bal = sel ? (sel.balance ? Pay.accountBalance(sel, state.transactions) : null) : moneyTotal(), nMoney = moneyAccounts().length;
    $('balance').textContent = bal == null ? 'Informar saldo' : money(bal);
    $('balance').classList.toggle('unset', bal == null);
    $('balance').style.color = bal != null && bal < 0 ? 'var(--out)' : '';
    $('heroLabel').textContent = sel ? (sel.kind === 'voucher' ? 'Saldo do vale' : 'Saldo em ' + sel.name)
      : bal == null ? (nMoney ? 'Informe o saldo das suas contas' : 'Cadastre suas contas para ver o saldo') : (nMoney > 1 ? 'Nas suas contas agora' : 'Na conta agora');
    $('balEdit').style.display = sel || nMoney === 1 ? '' : 'none';
    $('balance').onclick = bal == null ? function () { if (sel) askBalance(sel); else if (nMoney === 1) askBalance(moneyAccounts()[0]); else openAccountsPage(); } : null;
    $('balEdit').onclick = function () { askBalance(sel || moneyAccounts()[0]); };
    var mName = cursor.toLocaleDateString('pt-BR', { month: 'long' });
    $('outLabel').textContent = 'Gastos em ' + mName;
    $('totalOut').textContent = money(out);
    if (sel) {
      $('savLabel').textContent = (sel.kind === 'voucher' ? 'Recargas em ' : 'Entradas em ') + mName;
      $('savLabel').className = 'in';
      $('totalSaved').textContent = money(inc);
    } else {
      $('savLabel').textContent = 'Guardado em ' + mName;
      $('savLabel').className = 'sav';
      $('totalSaved').textContent = money(saved);
    }
    $('reserveBtn').style.display = sel ? 'none' : '';
    $('reserveVal').textContent = money(reserveTotal());
    var b = sel ? 0 : state.budget;
    if (b > 0) {
      var p = out / b * 100;
      $('budgetLine').innerHTML = '<div class="budget"><div class="bar ' + (out > b ? 'over' : p >= 80 ? 'near' : '') + '"><i style="width:' + Math.min(100, p) + '%"></i></div>' +
        '<div><span>Orçamento ' + Math.round(p) + '%</span><span>' + (b - out >= 0 ? 'restam ' + money(b - out) : 'passou ' + money(out - b)) + '</span></div></div>';
    } else $('budgetLine').innerHTML = '';

    // Saldo informado pelo banco/vale não bateu com o do app
    var gaps = state.gaps.filter(function (g) { var a = accById(g.account); return a && (!sel || sel.id === a.id); });
    $('gapCard').innerHTML = gaps.map(function (g) {
      var a = accById(g.account);
      return '<div class="banner">' + ci(g.amount < 0 ? 'receipt' : 'bolt', g.amount < 0 ? '#FF8B7B' : '#7DDBB0') + '<div><b>' + (g.amount < 0 ? 'Saíram ' : 'Entraram ') + money(Math.abs(g.amount)) + ' ' +
        (g.amount < 0 ? 'de ' : 'em ') + esc(a.name) + '</b><span>O saldo não bateu com o do app. ' + (g.amount < 0 ? 'Pode ser um Pix ou compra que o banco não avisou.' : 'Pode ser uma recarga ou entrada que veio sem aviso.') + '</span>' +
        '<span class="gap-act"><button class="link" data-gap-go="' + g.id + '">Lançar</button><button class="link muted-l" data-gap-no="' + g.id + '">Ignorar</button></span></div></div>';
    }).join('');
    $$('[data-gap-go]', $('gapCard')).forEach(function (b) {
      b.onclick = function () {
        var g = state.gaps.find(function (x) { return x.id === b.dataset.gapGo; }); if (!g) return;
        state.gaps = state.gaps.filter(function (x) { return x !== g; });
        launchGap(accById(g.account), g.amount, g.date);
      };
    });
    $$('[data-gap-no]', $('gapCard')).forEach(function (b) {
      b.onclick = function () { state.gaps = state.gaps.filter(function (x) { return x.id !== b.dataset.gapNo; }); save(); render(); };
    });

    var sc = $('setupCard'), quiet = bridge.isListenerEnabled() ? quietDays() : 0;
    sc.innerHTML = !bridge.isListenerEnabled() ? '<div class="banner">' + ci('bolt', '#14B8A6') + '<div><b>Registro automático</b><span>' + (native ? 'Ative para anotar seus gastos sozinho.' : 'Exemplo no navegador. No Android anota sozinho.') + '</span></div><button class="btn" id="setupGo">Ativar</button></div>'
      : quiet ? '<div class="banner">' + ci('bolt', '#F2A93B') + '<div><b>Faz ' + quiet + ' dias que nada entra sozinho</b><span>Nenhum aviso do banco chegou. Se você comprou algo nesse tempo, o registro automático pode ter parado.</span>' +
        '<span class="gap-act"><button class="link" id="setupGo">Conferir</button><button class="link muted-l" id="quietNo">Não comprei nada</button></span></div></div>' : '';
    if ($('setupGo')) $('setupGo').onclick = openNotifPage;
    if ($('quietNo')) $('quietNo').onclick = function () { state.quietOk = Date.now(); save(); render(); };

    // Começo de mês: convite para ver o resumo do mês que passou (no lugar de parecer que tudo sumiu)
    var nowD = new Date(), lastM = new Date(nowD.getFullYear(), nowD.getMonth() - 1, 1);
    var showNew = !sel && sameMonth(nowD, cursor) && nowD.getDate() <= 7 && scopedTx().some(function (t) { return sameMonth(t.date, lastM); });
    var lmName = lastM.toLocaleDateString('pt-BR', { month: 'long' });
    $('newMonth').innerHTML = showNew ? '<div class="banner">' + ci('chart', '#8B5CF6') + '<div><b>Novo mês!</b><span>Veja como foi ' + lmName + '.</span></div><button class="btn" id="newMonthGo">Resumo de ' + lmName + '</button></div>' : '';
    if ($('newMonthGo')) $('newMonthGo').onclick = function () { openSummaryPage(lastM); };
    var ei = $('emptyImport');
    ei.innerHTML = state.transactions.length ? '' : '<div class="banner">' + ci('receipt', '#8B5CF6') + '<div><b>Comece com uma base</b><span>Importe o extrato dos meses anteriores.</span></div>' +
      '<label class="btn ghost file">Importar<input type="file" class="importInput" accept=".ofx,.qfx,.csv,.txt,.pdf,*/*"></label></div>';
    bindImportInputs(ei);

    var hc = $('homeCards');
    var hcards = visibleCards();
    // Fatura de cada cartão: a aberta (com quanto veio de cada mês) e a fechada que ainda falta pagar
    var nowT = Date.now(), dueMonth = 0;
    var ccRows = hcards.map(function (c) {
      var o = cardOutlook(c, nowT);
      dueMonth += o.dueThisMonth;
      var parts = o.byMonth.length > 1 ? '<span>' + o.byMonth.map(function (x) { return money(x.v) + ' de ' + x.m; }).join(' + ') + '</span>' : '';
      return '<div class="home-cc" data-card="' + c.id + '"><span class="sw" style="background:linear-gradient(135deg,' + c.color + ',#171513)"></span><div class="mid"><b>' + esc(c.name) + '</b>' +
        '<span>Fatura aberta · fecha ' + dm(C.closeDate(c, o.openKey)) + ' · vence ' + dm(C.dueDate(c, o.openKey)) + '</span>' + parts +
        (o.closed ? '<span class="warn-t">Fechada a pagar: ' + money(o.closed.rest) + ' · vence ' + dm(C.dueDate(c, o.closed.key)) + '</span>' : '') + '</div>' +
        '<div class="r">' + money(o.open ? o.open.rest : 0) + '<small>disp. ' + money(C.usage(c, state.transactions, nowT).available) + '</small></div></div>';
    }).join('');
    var balAfter = bal != null && dueMonth > 0 ? '<div class="limit-row" style="margin-top:6px"><span>Vence este mês <b>' + money(dueMonth) + '</b></span><span>Na conta depois <b' + (bal - dueMonth < 0 ? ' style="color:var(--out)"' : '') + '>' + money(bal - dueMonth) + '</b></span></div>' : '';
    hc.innerHTML = hcards.length ? '<div class="card"><div class="card-h"><h2>' + (sel ? 'Cartões da ' + esc(sel.name) : 'Cartões') + '</h2><button class="link" id="goCards">Faturas</button></div>' + ccRows + balAfter + '</div>' : '';
    if ($('goCards')) $('goCards').onclick = function () { go('cards'); };
    $$('.home-cc', hc).forEach(function (r) { r.onclick = function () { selCard = r.dataset.card; invKey = null; go('cards'); }; });

    renderDonut($('homeDonut'), txs, 5);
    var recent = all.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 5);
    $('recentList').innerHTML = recent.length ? recent.map(txRow).join('') : '<div class="empty">' + (showNew ? 'Mês novo, nada lançado ainda.' : 'Nada lançado neste mês.') + '</div>';
    bindRows($('recentList'));
  }

  function txRow(t) {
    var d = new Date(t.date), pl = payLabel(t, true);
    var sub = (t.xfer ? 'Entre suas contas' : t.billPay ? 'Pagamento de fatura' : esc(t.category)) + ' · ' + dm(d) + (pl ? ' · ' + esc(pl) : '') + (t.excluded ? ' · fora dos totais' : '');
    var amt;
    if (t.type === 'saving') { sub = (t.dir < 0 ? 'Resgate · ' : 'Guardado · ') + sub; amt = '<div class="amt sav">' + (t.dir < 0 ? '− ' : '+ ') + money(t.amount) + '</div>'; }
    else amt = '<div class="amt ' + (t.type === 'income' ? 'in' : '') + '">' + (t.type === 'income' ? '+ ' : '') + money(t.amount) + '</div>';
    return '<div class="tx' + (t.excluded ? ' excl' : '') + '" data-id="' + t.id + '">' + catIco(t.category, t.type) +
      '<div class="mid"><div class="d">' + esc(t.desc || t.category) + '</div><div class="s">' + sub + '</div></div>' + amt + '</div>';
  }
  function bindRows(el) {
    $$('.tx[data-id]', el).forEach(function (r) {
      r.onclick = function () { var t = state.transactions.find(function (x) { return x.id === r.dataset.id; }); if (t) openDetail(t); };
    });
  }
  /** Tela só de leitura: quanto, quando, com o que pagou, onde e categoria. Editar fica num botão separado. */
  function openDetail(t) {
    var d = new Date(t.date), c = catOf(t.category, t.type);
    var when = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    var time = d.getHours() || d.getMinutes() ? ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    var kind = t.type === 'income' ? 'Entrada' : t.type === 'saving' ? (t.dir < 0 ? 'Resgate da reserva' : 'Guardado na reserva') : 'Gasto';
    var payTxt = t.type === 'saving' ? payLabel(t) + ' → reserva' : payLabel(t);
    var rows = [
      ['Valor', '<b class="' + (t.type === 'income' ? 'in' : t.type === 'saving' ? 'sav' : '') + '">' + money(t.amount) + '</b>' +
        (t.installments > 1 ? ' <span class="muted-s">(' + t.installments + 'x de ' + money(t.amount / t.installments) + ')</span>' : '')],
      [t.type === 'income' ? 'Recebido em' : 'Pago em', when.charAt(0).toUpperCase() + when.slice(1) + time],
      [t.type === 'income' ? 'Entrou em' : 'Pago com', esc(payTxt)],
      ['Categoria', '<span class="det-cat">' + ci(c.icon, c.color, 'sm') + esc(t.category) + '</span>']
    ];
    if (t.xfer) rows.push(['Totais', 'Transferência entre suas contas (fora dos totais)']);
    if (t.billPay) {
      var bc = cardById(t.billPay.card);
      rows.push(['Totais', 'Pagamento da fatura' + (bc ? ' do cartão ' + esc(bc.name) : '') + ' (fora dos gastos) <button class="link" id="detNotBill">Não foi pagamento de fatura</button>']);
    }
    if (t.excluded) rows.push(['Totais', 'Não conta nos totais do mês']);
    $('detBody').innerHTML = '<div class="det-head">' + ci(c.icon, c.color, 'big') + '<div><small>' + kind + '</small><h2>' + esc(t.desc || t.category) + '</h2></div></div>' +
      '<div class="det-amount ' + (t.type === 'income' ? 'in' : t.type === 'saving' ? 'sav' : '') + '">' + (t.type === 'income' ? '+ ' : '') + money(t.amount) + '</div>' +
      '<div class="det-rows">' + rows.slice(1).map(function (r) { return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('') + '</div>';
    $('detEdit').onclick = function () { hideSheet('detBg', function () { openTx(t); }); };
    if ($('detNotBill')) $('detNotBill').onclick = function () { delete t.billPay; save(); hideSheet('detBg', function () { render(); toast('Agora conta como gasto'); }); };
    showSheet('detBg');
  }
  sheetClosers.detBg = function () { hideSheet('detBg'); };

  /* ---------- Lançamentos ---------- */
  function openList(f) {
    filters = Object.assign({ type: 'all', cat: '', merchant: '', pay: '', q: '', sort: '', min: 0 }, f || {});
    $('search').value = filters.q;
    $('filterPanel').classList.toggle('open', !!(filters.cat || filters.merchant || filters.pay || filters.sort || filters.min));
    while (pageStack.length) closePage();
    go('list', { force: true });
  }
  function renderList(txs) {
    var cats = {}, merchants = {};
    txs.forEach(function (t) { cats[t.category] = true; var k = P.merchantKey(t.desc); if (k && !merchants[k]) merchants[k] = t.desc; });
    if (filters.cat) cats[filters.cat] = true;
    $('fltCat').innerHTML = '<option value="">Todas as categorias</option>' + Object.keys(cats).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); }).map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === filters.cat ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var mk = Object.keys(merchants).sort();
    if (filters.merchant && !merchants[filters.merchant]) { mk.unshift(filters.merchant); merchants[filters.merchant] = filters.merchantLabel || filters.merchant; }
    $('fltMerchant').innerHTML = '<option value="">Todos os estabelecimentos</option>' + mk.map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === filters.merchant ? ' selected' : '') + '>' + esc(merchants[k]) + '</option>';
    }).join('');
    $('fltPay').innerHTML = payOptions(filters.pay, '<option value="">Toda conta / cartão</option>');
    $('fltPay').style.display = state.accounts.length + state.cards.length > 1 ? '' : 'none';
    ['fltCat', 'fltMerchant', 'fltPay'].forEach(function (id) { $(id).classList.toggle('active', !!$(id).value); });
    var n = (filters.cat ? 1 : 0) + (filters.merchant ? 1 : 0) + (filters.pay ? 1 : 0);
    $('filterCount').textContent = n ? n : '';
    $$('#typeChips .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.type === filters.type); });

    var q = P.norm(filters.q).trim();
    var list = txs.filter(function (t) {
      if (filters.type !== 'all' && t.type !== filters.type) return false;
      if (filters.cat && t.category !== filters.cat) return false;
      if (filters.merchant && P.merchantKey(t.desc) !== filters.merchant) return false;
      if (filters.pay && payKey(t) !== filters.pay) return false;
      if (q && P.norm(t.desc + ' ' + t.category).indexOf(q) < 0) return false;
      if (filters.min && t.amount < filters.min) return false;
      return true;
    }).sort(filters.sort === 'desc' ? function (a, b) { return b.amount - a.amount || b.date - a.date; }
      : filters.sort === 'asc' ? function (a, b) { return a.amount - b.amount || b.date - a.date; }
      : function (a, b) { return b.date - a.date; });
    $('fltSort').value = filters.sort || '';
    $('fltSort').classList.toggle('active', !!filters.sort);
    if (document.activeElement !== $('fltMin')) $('fltMin').value = filters.min ? String(filters.min).replace('.', ',') : '';
    $('fltMin').classList.toggle('active', !!filters.min);
    n += (filters.sort ? 1 : 0) + (filters.min ? 1 : 0);
    $('filterCount').textContent = n ? n : '';
    var sOut = 0, sIn = 0, active = n || q || filters.type !== 'all';
    counted(list).forEach(function (t) { if (t.type === 'income') sIn += t.amount; else sOut += t.amount; });
    $('clearFilters').style.display = active ? '' : 'none';
    $('filterSum').innerHTML = active ? '<b>' + list.length + '</b> lançamentos' + (sOut ? ' · gastos <b>' + money(sOut) + '</b>' : '') + (sIn ? ' · entradas <b>' + money(sIn) + '</b>' : '') + (savedIn(list) ? ' · guardado <b>' + money(savedIn(list)) + '</b>' : '') : '';
    if (!list.length) { $('fullList').innerHTML = '<div class="empty">Nada encontrado.</div>'; return; }
    var html = '', lastDay = '';
    if (filters.sort) { // por valor: sem separar por dia (a data aparece em cada linha)
      $('fullList').innerHTML = list.map(txRow).join('');
      bindRows($('fullList'));
      return;
    }
    list.forEach(function (t) {
      var day = new Date(t.date).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
      if (day !== lastDay) { html += '<div class="day"><span>' + day.charAt(0).toUpperCase() + day.slice(1) + '</span></div>'; lastDay = day; }
      html += txRow(t);
    });
    $('fullList').innerHTML = html;
    bindRows($('fullList'));
  }
  $('filterBtn').onclick = function () { $('filterPanel').classList.toggle('open'); };
  $('search').addEventListener('input', function () { filters.q = $('search').value; render(); });
  $('fltCat').addEventListener('change', function () { filters.cat = $('fltCat').value; render(); });
  $('fltMerchant').addEventListener('change', function () { filters.merchant = $('fltMerchant').value; render(); });
  $('fltPay').addEventListener('change', function () { filters.pay = $('fltPay').value; render(); });
  $('fltSort').addEventListener('change', function () { filters.sort = $('fltSort').value; render(); });
  $('fltMin').addEventListener('input', function () { filters.min = P.parseBRL($('fltMin').value.replace(/R\$\s?/, '')) || 0; render(); });
  $('clearFilters').onclick = function () { filters = { type: 'all', cat: '', merchant: '', pay: '', q: '', sort: '', min: 0 }; $('search').value = ''; render(); };
  $('typeChips').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (b) { filters.type = b.dataset.type; render(); } });

  /* ---------- Relatórios ---------- */
  function table(rows, head, foot) {
    return '<table><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody>' + (foot ? '<tfoot><tr>' + foot + '</tr></tfoot>' : '') + '</table>';
  }
  /** Resultado (entradas − gastos) e quanto foi guardado, nos 6 meses até o mês aberto. */
  function renderResults() {
    var rows = [];
    for (var i = 5; i >= 0; i--) {
      var d = new Date(cursor.getFullYear(), cursor.getMonth() - i, 1);
      var all = scopedTx().filter(function (t) { return sameMonth(t.date, d); });
      if (!all.length && i !== 0) continue;
      var inc = 0, out = 0;
      counted(all).forEach(function (t) { if (t.type === 'income') inc += t.amount; else out += t.amount; });
      rows.push({ d: d, inc: inc, out: out, sav: savedIn(all), res: inc - out });
    }
    var maxIO = Math.max.apply(null, rows.map(function (r) { return Math.max(r.inc, r.out); }).concat([1]));
    $('ioChart').innerHTML = '<div class="io-chart">' + rows.map(function (r, i) {
      var m0 = r.d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
      return '<div class="g' + (sameMonth(r.d, cursor) ? ' sel' : '') + '" data-i="' + i + '"><div class="bars"><i class="in" style="height:' + (r.inc / maxIO * 100) + '%"></i><i class="out" style="height:' + (r.out / maxIO * 100) + '%"></i></div><b>' + m0 + '</b></div>';
    }).join('') + '</div><div class="io-leg"><span><i class="in"></i>Entradas</span><span><i class="out"></i>Gastos</span></div>';
    $$('#ioChart .g').forEach(function (g) {
      var r = rows[+g.dataset.i];
      function t(ev) { showTip(ev, '<b>' + (r.res >= 0 ? '+' : '') + money(r.res) + '</b><span>entrou ' + money(r.inc) + ' · saiu ' + money(r.out) + '</span>'); }
      g.addEventListener('pointermove', t); g.addEventListener('click', t); g.addEventListener('pointerleave', hideTip);
    });
    $('resultTable').innerHTML = table(rows.slice().reverse().map(function (r) {
      var m = r.d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
      return '<tr data-m="' + r.d.getTime() + '"' + (sameMonth(r.d, cursor) ? ' style="font-weight:650"' : '') + '><td>' + m.charAt(0).toUpperCase() + m.slice(1) + '</td>' +
        '<td class="r in">' + money(r.inc) + '</td><td class="r">' + money(r.out) + '</td><td class="r sav">' + money(r.sav) + '</td>' +
        '<td class="r" style="color:' + (r.res < 0 ? 'var(--out)' : 'var(--ink)') + '">' + (r.res > 0 ? '+' : '') + money(r.res) + '</td></tr>';
    }).join(''), '<th>Mês</th><th class="r">Entradas</th><th class="r">Gastos</th><th class="r">Guardado</th><th class="r">Resultado</th>');
    $$('#resultTable tbody tr').forEach(function (tr) {
      tr.onclick = function () { var d = new Date(+tr.dataset.m); if (!sameMonth(d, cursor)) { cursor = d; render(); } };
    });
  }
  /** Relatório geral dividido por conta (só aparece em "Todas as contas"). */
  function renderAccReport() {
    var accs = state.accounts.filter(function (a) { return state.scope === 'all' || (a.group || 'personal') === state.scope; });
    var show = !homeAcc() && accs.length > 1;
    $('accRepCard').style.display = show ? '' : 'none';
    if (!show) return;
    var month = state.transactions.filter(function (t) { return sameMonth(t.date, cursor); });
    var rows = accs.map(function (a) {
      var mine = counted(month.filter(function (t) { return inAcc(t, a.id); })), i = 0, o = 0;
      mine.forEach(function (t) { if (t.type === 'income') i += t.amount; else o += t.amount; });
      return { a: a, inc: i, out: o, bal: a.balance ? Pay.accountBalance(a, state.transactions) : null };
    });
    var ti = 0, to = 0; rows.forEach(function (r) { ti += r.inc; to += r.out; });
    $('accTable').innerHTML = table(rows.map(function (r) {
      return '<tr data-acc="' + r.a.id + '"><td><div class="name"><span class="res-dot" style="background:' + (r.a.color || 'var(--accent)') + '"></span><span>' + esc(r.a.name) + '</span></div></td>' +
        '<td class="r in">' + money(r.inc) + '</td><td class="r">' + money(r.out) + '</td><td class="r"' + (r.bal < 0 ? ' style="color:var(--out)"' : '') + '>' + (r.bal == null ? '—' : money(r.bal)) + '</td></tr>';
    }).join(''), '<th>Conta</th><th class="r">Entradas</th><th class="r">Gastos</th><th class="r">Saldo</th>',
      '<td>Total</td><td class="r in">' + money(ti) + '</td><td class="r">' + money(to) + '</td><td></td>');
    $$('#accTable tbody tr').forEach(function (tr) { tr.onclick = function () { pickAccount(tr.dataset.acc); }; });
  }
  var repPeriod = 1, bigSort = 'desc';
  /** Lançamentos (contados) de um período de n meses terminando no mês do cursor; back = quantos períodos para trás. */
  function periodTx(n, back) {
    var a = new Date(cursor.getFullYear(), cursor.getMonth() - n * ((back || 0) + 1) + 1, 1), b = new Date(a.getFullYear(), a.getMonth() + n, 1);
    return counted(scopedTx().filter(function (t) { return t.date >= a.getTime() && t.date < b.getTime(); }));
  }
  function md(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); }
  /** Seta e diferença em relação ao período anterior (gasto subindo = vermelho). */
  function deltaCell(now, before, income) {
    var d = Math.round((now - before) * 100) / 100;
    if (!before && !now) return '<td class="r"></td>';
    if (!before) return '<td class="r muted-s">novo</td>';
    if (Math.abs(d) < 0.005) return '<td class="r muted-s">=</td>';
    var good = income ? d > 0 : d < 0;
    return '<td class="r delta ' + (good ? 'good' : 'bad') + '">' + (d > 0 ? '↑ ' : '↓ ') + moneyShort(Math.abs(d)) + '</td>';
  }
  function renderSummaryCard() {
    var s = SM.monthSummary(scopedTx(), cursor), f = SM.sentences(s);
    $('sumTitle').textContent = 'Resumo de ' + cursor.toLocaleDateString('pt-BR', { month: 'long' });
    $('sumText').innerHTML = f.slice(0, 4).map(function (x) { return '<p>' + md(x) + '</p>'; }).join('');
    $('sumMore').style.display = f.length > 4 ? '' : 'none';
    $('sumShare').style.display = s.out || s.inc ? '' : 'none';
    $('sumMore').onclick = function () { openSummaryPage(new Date(cursor)); };
    $('sumShare').onclick = function () { shareSummary(s); };
  }
  function shareSummary(s) {
    if (!bridge.shareFile('resumo-' + new Date(s.from).toISOString().slice(0, 7) + '.txt', SM.shareText(s), 'text/plain')) toast('Não foi possível compartilhar');
  }
  function renderBig(txs) {
    var exp = txs.filter(function (t) { return t.type === 'expense'; });
    var list = exp.slice().sort(bigSort === 'desc' ? function (a, b) { return b.amount - a.amount; } : function (a, b) { return a.amount - b.amount; }).slice(0, 5);
    $('bigList').innerHTML = list.length ? list.map(txRow).join('') : '<div class="empty">Sem gastos.</div>';
    bindRows($('bigList'));
    $$('#bigToggle .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.s === bigSort); });
    $('bigAll').onclick = function () { openList({ type: 'expense', sort: bigSort }); };
  }
  $('bigToggle').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (b) { bigSort = b.dataset.s; render(); } });
  $('repPeriod').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (b) { repPeriod = +b.dataset.p; render(); } });
  function renderFixed(inc) {
    var fx = SM.fixedCosts(scopedTx(), cursor), tot = fx.reduce(function (s, x) { return s + x.value; }, 0);
    $('fixedTotal').textContent = fx.length ? '≈ ' + money(tot) + '/mês' + (inc ? ' · ' + pctStr(tot, inc) + ' da renda' : '') : '';
    $('fixedList').innerHTML = fx.length ? fx.slice(0, 10).map(function (x) {
      return '<div class="tx" data-place="' + esc(x.key) + '">' + catIco(x.cat, 'expense') + '<div class="mid"><div class="d">' + esc(x.label) + '</div><div class="s">' + esc(x.cat) +
        (x.paidThisMonth ? '' : ' · ainda não pago neste mês') + '</div></div><div class="amt">' + money(x.value) + '</div></div>';
    }).join('') : '<div class="empty">Nada que se repete todo mês ainda. Contas e assinaturas aparecem aqui depois de 2 meses.</div>';
    $$('#fixedList [data-place]').forEach(function (r) { r.onclick = function () { openPlacePage(r.dataset.place); }; });
  }
  function renderReports(txs, out, inc) {
    var monthInc = inc;
    renderSummaryCard();
    renderBig(txs);
    renderFixed(monthInc);
    // Período escolhido (mês, 3 ou 12 meses) e o período anterior, para comparar
    var prevTx = periodTx(repPeriod, 1);
    if (repPeriod > 1) {
      txs = periodTx(repPeriod, 0); out = 0; inc = 0;
      txs.forEach(function (t) { if (t.type === 'income') inc += t.amount; else if (t.type === 'expense') out += t.amount; });
    }
    $$('#repPeriod .chip').forEach(function (c) { c.classList.toggle('on', +c.dataset.p === repPeriod); });
    $$('#view-reports .rep-per').forEach(function (el) { el.textContent = repPeriod === 1 ? '' : 'últimos ' + repPeriod + ' meses'; });
    var prevBy = {}, prevM = {}, prevI = {};
    prevTx.forEach(function (t) {
      if (t.type === 'expense') { prevBy[t.category] = (prevBy[t.category] || 0) + t.amount; var mk0 = P.merchantKey(t.desc) || P.norm(t.category); prevM[mk0] = (prevM[mk0] || 0) + t.amount; }
      else if (t.type === 'income') prevI[t.category] = (prevI[t.category] || 0) + t.amount;
    });
    renderAccReport();
    renderResults();
    renderDonut($('repDonut'), txs);
    renderDaily(counted(monthTx()));
    // Débito/Pix × Crédito
    var pay = {};
    txs.forEach(function (t) {
      if (t.type !== 'expense') return;
      var k = payKey(t);
      if (!pay[k]) {
        var cc = t.card && cardById(t.card), vv = t.account && accById(t.account);
        pay[k] = cc ? { label: 'Crédito · ' + cc.name, icon: 'card', color: cc.color }
          : vv ? { label: (vv.kind === 'voucher' ? 'Vale · ' : 'Conta · ') + vv.name, icon: KIND_ICON[vv.kind] || 'bank', color: vv.color || '#F2A93B' }
          : { label: payLabel(t), icon: t.voucherApp ? 'utensils' : 'card', color: '#6E655D' };
        pay[k].n = 0; pay[k].v = 0;
      }
      pay[k].n++; pay[k].v += t.amount;
    });
    var pk = Object.keys(pay).filter(function (k) { return pay[k].n; }).sort(function (a, b) { return pay[b].v - pay[a].v; });
    $('payTable').innerHTML = pk.length ? table(pk.map(function (k) {
      var o = pay[k];
      return '<tr data-pay="' + (/^(card|account):/.test(k) ? k : '') + '"><td><div class="name">' + ci(o.icon, o.color, 'sm') + '<span>' + esc(o.label) + '</span></div></td><td class="r">' + o.n + '</td><td class="r">' + money(o.v) + '</td><td class="r">' + pctStr(o.v, out) + '</td></tr>';
    }).join(''), '<th>Forma</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">%</th>') : '<div class="empty">Sem gastos.</div>';
    $$('#payTable tbody tr').forEach(function (tr) { tr.onclick = function () { if (tr.dataset.pay) openList({ type: 'expense', pay: tr.dataset.pay }); }; });
    var by = {};
    txs.forEach(function (t) { if (t.type !== 'expense') return; var o = by[t.category] || (by[t.category] = { n: 0, v: 0 }); o.n++; o.v += t.amount; });
    var rows = Object.keys(by).sort(function (a, b) { return by[b].v - by[a].v; });
    $('catTable').innerHTML = rows.length ? table(rows.map(function (c) {
      return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'expense', 'sm') + '<span>' + esc(c) + '</span></div></td><td class="r">' + by[c].n + '</td><td class="r">' + money(by[c].v) + '</td><td class="r">' + pctStr(by[c].v, out) + '</td>' + deltaCell(by[c].v, prevBy[c] || 0) + '</tr>';
    }).join(''), '<th>Categoria</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">%</th><th class="r">vs ant.</th>', '<td>Total</td><td></td><td class="r">' + money(out) + '</td><td></td><td></td>') : '<div class="empty">Sem gastos.</div>';
    $$('#catTable tbody tr').forEach(function (tr) { tr.onclick = function () { openList({ type: 'expense', cat: tr.dataset.cat }); }; });

    var m = {};
    txs.forEach(function (t) {
      if (t.type !== 'expense') return;
      var k = P.merchantKey(t.desc) || P.norm(t.category);
      var o = m[k] || (m[k] = { label: t.desc || t.category, cat: t.category, n: 0, v: 0 }); o.n++; o.v += t.amount;
    });
    var mk = Object.keys(m).sort(function (a, b) { return m[b].v - m[a].v; }).slice(0, 12);
    $('merchantTable').innerHTML = mk.length ? table(mk.map(function (k) {
      var o = m[k];
      return '<tr data-k="' + esc(k) + '"><td><div class="name">' + catIco(o.cat, 'expense', 'sm') + '<span>' + esc(o.label) + '</span></div></td><td class="r">' + o.n + '</td><td class="r">' + money(o.v) + '</td>' + deltaCell(o.v, prevM[k] || 0) + '</tr>';
    }).join(''), '<th>Estabelecimento</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">vs ant.</th>') : '<div class="empty">Sem gastos.</div>';
    $$('#merchantTable tbody tr').forEach(function (tr) { tr.onclick = function () { openPlacePage(tr.dataset.k, m[tr.dataset.k].label); }; });

    var bi = {};
    txs.forEach(function (t) { if (t.type !== 'income') return; var o = bi[t.category] || (bi[t.category] = { n: 0, v: 0 }); o.n++; o.v += t.amount; });
    var ir = Object.keys(bi).sort(function (a, b) { return bi[b].v - bi[a].v; });
    $('incomeTable').innerHTML = ir.length ? table(ir.map(function (c) {
      return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'income', 'sm') + '<span>' + esc(c) + '</span></div></td><td class="r">' + bi[c].n + '</td><td class="r">' + money(bi[c].v) + '</td><td class="r">' + pctStr(bi[c].v, inc) + '</td>' + deltaCell(bi[c].v, prevI[c] || 0, true) + '</tr>';
    }).join(''), '<th>Categoria</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">%</th><th class="r">vs ant.</th>') : '<div class="empty">Sem entradas.</div>';
    $$('#incomeTable tbody tr').forEach(function (tr) { tr.onclick = function () { openList({ type: 'income', cat: tr.dataset.cat }); }; });
  }
  function renderDaily(txs) {
    var days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate(), vals = [];
    for (var i = 0; i < days; i++) vals.push(0);
    txs.forEach(function (t) { if (t.type === 'expense') vals[new Date(t.date).getDate() - 1] += t.amount; });
    var max = Math.max.apply(null, vals), el = $('dailyChart');
    if (!max) { el.innerHTML = '<div class="empty">Sem gastos.</div>'; $('dailyAvg').textContent = ''; return; }
    var now = new Date(), isCur = sameMonth(now, cursor), total = vals.reduce(function (a, b) { return a + b; }, 0);
    $('dailyAvg').textContent = 'média ' + money(total / (isCur ? now.getDate() : days)) + '/dia';
    var step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
    el.innerHTML = '<div class="daily"><div class="gl" style="top:0"><span>' + moneyShort(top) + '</span></div>' + vals.map(function (v, i) {
      return '<div class="col' + (isCur && i + 1 === now.getDate() ? ' today' : '') + '" data-i="' + i + '"><i style="height:' + (v / top * 100) + '%;animation-delay:' + i * 5 + 'ms"></i>' +
        ((i === 0 || (i + 1) % 5 === 0) ? '<b>' + (i + 1) + '</b>' : '') + '</div>';
    }).join('') + '</div>';
    $$('.col', el).forEach(function (c) {
      var i = +c.dataset.i;
      function t(ev) { showTip(ev, '<b>' + money(vals[i]) + '</b><span>' + new Date(cursor.getFullYear(), cursor.getMonth(), i + 1).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + '</span>'); }
      c.addEventListener('pointermove', t); c.addEventListener('click', t); c.addEventListener('pointerleave', hideTip);
    });
  }


  /* ================= Relatórios detalhados ================= */
  function expensesOf(txs) { return counted(txs).filter(function (t) { return t.type === 'expense'; }); }
  function sumOf(txs) { return txs.reduce(function (s, t) { return s + t.amount; }, 0); }
  function barsHTML(items, sel) { // items: [{label, value, key, tip}]
    var max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
    return '<div class="inv-chart rep-bars">' + items.map(function (i, n) {
      return '<div class="col' + (i.key === sel ? ' sel' : '') + '" data-n="' + n + '"><i style="height:' + (i.value / max * 100) + '%"></i><b>' + esc(i.label) + '</b></div>';
    }).join('') + '</div>';
  }
  function bindBars(el, items) {
    $$('.rep-bars .col', el).forEach(function (c) {
      var i = items[+c.dataset.n];
      function t(ev) { showTip(ev, '<b>' + money(i.value) + '</b><span>' + esc(i.tip || i.label) + '</span>'); }
      c.addEventListener('pointermove', t); c.addEventListener('click', t); c.addEventListener('pointerleave', hideTip);
    });
  }
  function statRow(list) {
    return '<div class="rep-stats">' + list.map(function (x) { return '<div><small>' + x[0] + '</small><b>' + x[1] + '</b></div>'; }).join('') + '</div>';
  }
  function startOfWeek(ts) { var d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }

  /** Resumo completo de um mês: frases, categorias, lugares, comparação, cartão e curiosidades. */
  function openSummaryPage(month) {
    var mName = month.toLocaleDateString('pt-BR', { month: 'long' });
    openPage('Resumo de ' + mName, function (body) {
      var s = SM.monthSummary(scopedTx(), month), f = SM.sentences(s);
      var cats = s.cats.slice(0, 3).map(function (c) { return '<tr><td><div class="name">' + catIco(c.name, 'expense', 'sm') + '<span>' + esc(c.name) + '</span></div></td><td class="r">' + money(c.v) + '</td><td class="r">' + pctStr(c.v, s.out) + '</td></tr>'; }).join('');
      var pv = s.places.slice(0, 5).map(function (p) { return '<tr data-place="' + esc(p.key) + '"><td>' + esc(p.label) + '</td><td class="r">' + p.n + 'x</td><td class="r">' + money(p.v) + '</td></tr>'; }).join('');
      var pn = s.placesByCount.slice(0, 5).map(function (p) { return '<tr data-place="' + esc(p.key) + '"><td>' + esc(p.label) + '</td><td class="r">' + p.n + 'x</td><td class="r">' + money(p.v) + '</td></tr>'; }).join('');
      var ch = function (list, up) { return list.map(function (c) { return '<div class="limit-row"><span>' + esc(c.name) + '</span><span class="delta ' + (up ? 'bad' : 'good') + '">' + (up ? '↑ ' : '↓ ') + money(Math.abs(c.diff)) + '</span></div>'; }).join(''); };
      // Cartão: faturas que vencem neste mês e parcelas que continuam no próximo
      var cardHtml = visibleCards().map(function (c) {
        var invs = C.invoices(c, state.transactions), due = null, next = 0;
        Object.keys(invs).forEach(function (k) {
          var dd = C.dueDate(c, k);
          if (dd.getFullYear() === month.getFullYear() && dd.getMonth() === month.getMonth()) due = invs[k];
        });
        var nk = due ? C.addMonths(due.key, 1) : null;
        if (nk && invs[nk]) invs[nk].items.forEach(function (it) { if (it.n > 1 || it.tx.parcel) next += it.amount; });
        if (!due && !next) return '';
        return '<div class="limit-row"><span>' + esc(c.name) + (due ? ': fatura de ' + money(due.total) : '') + '</span><span>' + (next ? 'parcelas no próximo mês ' + money(next) : '') + '</span></div>';
      }).join('');
      var subs = SM.fixedCosts(scopedTx(), month).filter(function (x) { return /assinatura/i.test(x.cat); });
      body.innerHTML = '<div class="card sum-text">' + f.map(function (x) { return '<p>' + md(x) + '</p>'; }).join('') +
        (s.out || s.inc ? '<button class="btn ghost block" id="sumShare2" style="margin-top:8px">Compartilhar resumo</button>' : '') + '</div>' +
        statRow([['Entrou', money(s.inc)], ['Saiu', money(s.out)], [s.left >= 0 ? 'Sobrou' : 'Faltou', money(Math.abs(s.left))], ['Guardado', money(s.saved)]]) +
        (cats ? '<div class="card"><div class="card-h"><h2>Categorias que mais pesaram</h2></div><div class="table-wrap">' + table(cats, '<th>Categoria</th><th class="r">Total</th><th class="r">%</th>') + '</div></div>' : '') +
        (pv ? '<div class="card"><div class="card-h"><h2>Onde mais gastou</h2><span class="muted-s">por valor</span></div><div class="table-wrap">' + table(pv, '<th>Lugar</th><th class="r">Vezes</th><th class="r">Total</th>') + '</div></div>' : '') +
        (pn ? '<div class="card"><div class="card-h"><h2>Onde mais comprou</h2><span class="muted-s">por número de compras</span></div><div class="table-wrap">' + table(pn, '<th>Lugar</th><th class="r">Vezes</th><th class="r">Total</th>') + '</div></div>' : '') +
        (s.up.length || s.down.length ? '<div class="card"><div class="card-h"><h2>Comparado ao mês anterior</h2></div>' + ch(s.up, true) + ch(s.down, false) + '</div>' : '') +
        (cardHtml ? '<div class="card"><div class="card-h"><h2>Cartão</h2></div>' + cardHtml + '</div>' : '') +
        '<div class="card"><div class="card-h"><h2>Curiosidades</h2></div>' +
        '<div class="limit-row"><span>Gasto médio por dia</span><b>' + money(s.avgDay) + '</b></div>' +
        '<div class="limit-row"><span>Dias sem gastar</span><b>' + s.noSpendDays + '</b></div>' +
        (s.biggest ? '<div class="limit-row"><span>Maior compra</span><b>' + esc(s.biggest.desc || s.biggest.category) + ' · ' + money(s.biggest.amount) + '</b></div>' : '') +
        (subs.length ? '<div class="limit-row"><span>Assinaturas</span><b>' + subs.length + ' · ' + money(subs.reduce(function (a, x) { return a + x.value; }, 0)) + '/mês</b></div>' : '') + '</div>';
      if ($('sumShare2')) $('sumShare2').onclick = function () { shareSummary(s); };
      $$('[data-place]', body).forEach(function (r) { r.onclick = function () { openPlacePage(r.dataset.place); }; });
    });
  }
  /** Relatório de um lugar: total, número de compras, valor médio, última compra e mês a mês. */
  function openPlacePage(key, label) {
    var r0 = SM.placeReport(scopedTx(), key, cursor);
    openPage(label || r0.label, function (body) {
      var r = SM.placeReport(scopedTx(), key, cursor);
      var items = r.months.map(function (m) {
        var d = new Date(m.from), l = d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
        return { label: l, value: m.v, key: m.from, tip: d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) };
      });
      body.innerHTML = statRow([['Total (12 meses)', money(r.total)], ['Compras', String(r.n)], ['Valor médio', money(r.avg)], ['Última', r.last ? dm(new Date(r.last.date)) + ' · ' + money(r.last.amount) : '—']]) +
        '<div class="card"><div class="card-h"><h2>Mês a mês</h2></div>' + barsHTML(items, new Date(cursor.getFullYear(), cursor.getMonth(), 1).getTime()) + '</div>' +
        '<button class="btn block" id="placeList">Ver os lançamentos</button>';
      bindBars(body, items);
      $('placeList').onclick = function () { openList({ type: 'expense', merchant: key, merchantLabel: label || r.label }); };
    });
  }
  /** Gastos ao longo do tempo: por dia (mês aberto), por semana (12 semanas) e por mês (12 meses). */
  function openTimePage() {
    var mode = 'day';
    openPage('Gastos ao longo do tempo', function (body) {
      var exp = expensesOf(scopedTx()), items = [], rows = [], stats = [];
      var mName = cursor.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      if (mode === 'day') {
        var days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate(), now = new Date();
        var inMonth = exp.filter(function (t) { return sameMonth(t.date, cursor); });
        for (var d = 1; d <= days; d++) {
          var dt = inMonth.filter(function (t) { return new Date(t.date).getDate() === d; });
          items.push({ label: d % 5 === 0 || d === 1 ? String(d) : '', value: sumOf(dt), tip: dm(new Date(cursor.getFullYear(), cursor.getMonth(), d)) });
          if (dt.length) rows.push({ k: new Date(cursor.getFullYear(), cursor.getMonth(), d).getTime(), label: new Date(cursor.getFullYear(), cursor.getMonth(), d).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }), n: dt.length, v: sumOf(dt) });
        }
        var elapsed = sameMonth(now, cursor) ? now.getDate() : days, tot = sumOf(inMonth), top = rows.slice().sort(function (a, b) { return b.v - a.v; })[0];
        stats = [['Total em ' + mName.split(' ')[0], money(tot)], ['Média por dia', money(tot / elapsed)], ['Dia mais caro', top ? top.label + ' · ' + money(top.v) : '—']];
        rows.reverse();
      } else if (mode === 'week') {
        var w0 = startOfWeek(Date.now());
        for (var i = 11; i >= 0; i--) {
          var a = new Date(w0); a.setDate(a.getDate() - i * 7); var b = new Date(a); b.setDate(b.getDate() + 7);
          var wt = exp.filter(function (t) { return t.date >= a.getTime() && t.date < b.getTime(); });
          var e = new Date(b.getTime() - 1);
          items.push({ label: dm(a).slice(0, 5), value: sumOf(wt), tip: dm(a) + ' a ' + dm(e) });
          rows.push({ label: dm(a) + ' – ' + dm(e), n: wt.length, v: sumOf(wt) });
        }
        var withW = items.filter(function (x) { return x.value > 0; }), avgW = withW.length ? sumOf(withW.map(function (x) { return { amount: x.value }; })) / withW.length : 0;
        stats = [['Esta semana', money(items[11].value)], ['Média por semana', money(avgW)], ['Semana passada', money(items[10].value)]];
        rows.reverse();
      } else {
        for (var j = 11; j >= 0; j--) {
          var md = new Date(cursor.getFullYear(), cursor.getMonth() - j, 1);
          var mt = exp.filter(function (t) { return sameMonth(t.date, md); });
          var lbl = md.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
          items.push({ label: lbl, value: sumOf(mt), tip: md.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), key: j === 0 ? 'cur' : '' });
          rows.push({ label: md.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), n: mt.length, v: sumOf(mt), m: md.getTime() });
        }
        var withData = items.filter(function (x) { return x.value > 0; });
        stats = [['Este mês', money(items[11].value)], ['Média por mês', money(withData.length ? sumOf(withData.map(function (x) { return { amount: x.value }; })) / withData.length : 0)], ['Mês anterior', money(items[10].value)]];
        rows.reverse();
      }
      body.innerHTML = '<div class="seg tabs-seg">' + [['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']].map(function (o) {
          return '<button data-m="' + o[0] + '" class="' + (mode === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>' +
        statRow(stats) + '<div class="card">' + barsHTML(items, mode === 'month' ? 'cur' : '') + '</div>' +
        '<div class="card"><div class="table-wrap">' + (rows.length ? table(rows.map(function (r) {
          return '<tr' + (r.m ? ' data-m="' + r.m + '"' : '') + '><td>' + esc(r.label.charAt(0).toUpperCase() + r.label.slice(1)) + '</td><td class="r">' + r.n + '</td><td class="r">' + money(r.v) + '</td></tr>';
        }).join(''), '<th>' + (mode === 'day' ? 'Dia' : mode === 'week' ? 'Semana' : 'Mês') + '</th><th class="r">Gastos</th><th class="r">Total</th>') : '<div class="empty">Sem gastos.</div>') + '</div></div>';
      bindBars(body, items);
      $$('.seg button', body).forEach(function (b) { b.onclick = function () { mode = b.dataset.m; refreshPages(); }; });
      $$('tr[data-m]', body).forEach(function (tr) { tr.onclick = function () { cursor = new Date(+tr.dataset.m); mode = 'day'; refreshPages(); render(); }; });
    });
  }

  /** Formas de pagamento: totais do mês, mês a mês e os lançamentos de cada uma. */
  function openPayPage() {
    var open = null;
    openPage('Formas de pagamento', function (body) {
      var exp = expensesOf(monthTx()), tot = sumOf(exp), groups = {};
      exp.forEach(function (t) {
        var k = payKey(t);
        var g = groups[k] || (groups[k] = { k: k, label: payLabel(t).replace(/ em \d+x.*$/, '').replace(/ · parcela.*$/, ''), list: [] });
        g.list.push(t);
      });
      var keys = Object.keys(groups).sort(function (a, b) { return sumOf(groups[b].list) - sumOf(groups[a].list); });
      // Mês a mês: conta, crédito e voucher
      var months = [];
      for (var i = 5; i >= 0; i--) {
        var md = new Date(cursor.getFullYear(), cursor.getMonth() - i, 1);
        var mt = expensesOf(scopedTx().filter(function (t) { return sameMonth(t.date, md); }));
        var acc = sumOf(mt.filter(function (t) { return kindOf(t) === 'money'; })), cre = sumOf(mt.filter(function (t) { return kindOf(t) === 'credit'; }));
        var vou = sumOf(mt.filter(function (t) { return kindOf(t) === 'voucher'; }));
        if (acc + cre + vou > 0 || i === 0) months.push({ d: md, acc: acc, cre: cre, vou: vou });
      }
      body.innerHTML = statRow([['Gastos do mês', money(tot)], ['Contas (débito/Pix)', money(sumOf(exp.filter(function (t) { return kindOf(t) === 'money'; })))],
          ['Crédito', money(sumOf(exp.filter(function (t) { return kindOf(t) === 'credit'; })))], ['Vale', money(sumOf(exp.filter(function (t) { return kindOf(t) === 'voucher'; })))]]) +
        '<div class="card"><div class="card-h"><h2>' + esc(cursor.toLocaleDateString('pt-BR', { month: 'long' }).replace(/^./, function (c) { return c.toUpperCase(); })) + '</h2><span class="muted-s">toque para ver os lançamentos</span></div>' +
        (keys.length ? keys.map(function (k) {
          var g = groups[k], v = sumOf(g.list), isOpen = open === k;
          return '<div class="pay-g"><button class="pay-h" data-k="' + esc(k) + '"><span>' + esc(g.label || 'Conta não definida') + '</span><span class="muted-s">' + g.list.length + 'x · ' + pctStr(v, tot) + '</span><b>' + money(v) + '</b></button>' +
            '<div class="bar"><i style="width:' + (tot ? v / tot * 100 : 0) + '%"></i></div>' +
            (isOpen ? '<div class="pay-list">' + g.list.slice().sort(function (a, b) { return b.date - a.date; }).map(txRow).join('') + '</div>' : '') + '</div>';
        }).join('') : '<div class="empty">Sem gastos neste mês.</div>') + '</div>' +
        '<div class="card"><div class="card-h"><h2>Mês a mês</h2></div><div class="table-wrap">' + table(months.reverse().map(function (m) {
          var l = m.d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
          return '<tr><td>' + l.charAt(0).toUpperCase() + l.slice(1) + '</td><td class="r">' + money(m.acc) + '</td><td class="r">' + money(m.cre) + '</td><td class="r">' + money(m.vou) + '</td></tr>';
        }).join(''), '<th>Mês</th><th class="r">Contas</th><th class="r">Crédito</th><th class="r">Vale</th>') + '</div></div>';
      $$('.pay-h', body).forEach(function (b) { b.onclick = function () { open = open === b.dataset.k ? null : b.dataset.k; refreshPages(); }; });
      bindRows(body);
    });
  }
  $('cardTime').addEventListener('click', function (e) { if (!e.target.closest('.daily .col')) openTimePage(); });
  $('cardPay').addEventListener('click', function (e) { if (!e.target.closest('tbody tr')) openPayPage(); });

  /* ================= Cartões de crédito ================= */
  var CARD_COLORS = ['#7C3AED', '#0E7490', '#EA580C', '#BE185D', '#15803D', '#1D4ED8', '#B91C1C', '#334155'];
  var selCard = null, invKey = null;
  var STATUS_TXT = { open: 'Aberta', closed: 'Fechada', late: 'Vencida', paid: 'Paga', empty: 'Sem compras', assumed: 'Venceu' };
  /**
   * Situação para mostrar: fatura vazia não vira "Paga"; fatura vencida sem pagamento registrado
   * (o app supõe paga para não travar o limite) aparece como "Venceu", pedindo para registrar.
   */
  function invShowStatus(card, k, inv, now) {
    var st = C.status(card, k, now, inv);
    if (st === 'open') return st;
    if (inv.total <= 0 && !inv.paid) return 'empty';
    var marked = card.paid && card.paid[k] === true;
    if (st === 'paid' && !marked && inv.rest > 0) return 'assumed';
    return st;
  }
  /** Registra um pagamento da fatura (sai da conta que paga o cartão, fora dos gastos). */
  function payInvoice(card, k, inv) {
    var acc = card.account && accById(card.account);
    uiDialog({ title: 'Pagamento da fatura de ' + invLabel(card, k), text: 'Quanto você pagou' + (acc ? ' pela conta ' + acc.name : '') + '? Pode ser só uma parte (antecipação).',
      input: true, money: true, value: inv.rest > 0 ? inv.rest : inv.total, ok: 'Registrar' }, function (v) {
      if (!(v > 0)) return;
      var now = Date.now(), close = C.closeDate(card, k).getTime(), due = C.dueDate(card, k).getTime();
      // Fatura antiga: o pagamento fica no dia do vencimento (não mexe no saldo de hoje)
      var date = now > due + 864e5 ? due : now;
      state.transactions.push({ id: uid(), type: 'expense', amount: v, desc: 'Pagamento da fatura', category: 'Pix/Transferência', date: date,
        account: acc ? acc.id : undefined, billPay: { card: card.id, key: k }, source: 'manual' });
      if (!acc) delete state.transactions[state.transactions.length - 1].account;
      if (card.paid && card.paid[k] === false) delete card.paid[k];
      save(); render();
      toast(now < close ? 'Antecipação registrada · limite liberado' : 'Pagamento registrado');
    });
  }
  function invLabel(card, k) {
    var d = C.dueDate(card, k), m = d.toLocaleDateString('pt-BR', { month: 'long' });
    return m.charAt(0).toUpperCase() + m.slice(1) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function ccHTML(c, opts) {
    opts = opts || {};
    var u = C.usage(c, state.transactions), tag = opts.tag || 'button';
    return '<' + tag + ' class="cc' + (opts.sel ? ' sel' : '') + '" data-card="' + c.id + '" style="background:linear-gradient(135deg,' + c.color + ' 0%,' + c.color + 'CC 45%,#171513 140%)">' +
      '<div><div class="cc-bank">' + esc(c.bank || 'Cartão') + '</div><div class="cc-name">' + esc(c.name || 'Meu cartão') + '</div></div>' +
      '<div class="cc-num">•••• ' + esc((c.last4 || '••••').split(', ').join(' · ')) + '</div>' +
      '<div class="cc-bottom"><div><small>Disponível</small><b>' + money(u.available) + '</b></div><div style="text-align:right"><small>Limite</small><b>' + money(c.limit) + '</b></div></div></' + tag + '>';
  }
  /** Resumo dos cartões que aparecem: limite, usado e fatura atual; em "Todas", dividido por conta. */
  function renderCardSummary(cards, sel) {
    var el = $('ccSummary');
    if (cards.length < 2) { el.innerHTML = ''; return; }
    function sums(list) {
      return list.reduce(function (o, c) {
        var u = C.usage(c, state.transactions), inv = C.invoices(c, state.transactions)[C.currentKey(c)];
        o.limit += c.limit || 0; o.used += u.used; o.avail += u.available; o.inv += inv ? Math.max(0, inv.total) : 0; return o;
      }, { limit: 0, used: 0, avail: 0, inv: 0 });
    }
    var t = sums(cards), p = t.limit ? t.used / t.limit * 100 : 0;
    var byAcc = {};
    cards.forEach(function (c) { var k = c.account && accById(c.account) ? c.account : ''; (byAcc[k] = byAcc[k] || []).push(c); });
    var keys = Object.keys(byAcc);
    el.innerHTML = '<div class="card stg"><div class="card-h"><h2>' + (sel ? 'Cartões da ' + esc(sel.name) : 'Todos os cartões') + '</h2><span class="muted-s">' + cards.length + ' cartões</span></div>' +
      statRow([['Faturas atuais', money(t.inv)], ['Limite usado', money(t.used)], ['Disponível', money(t.avail)]]) +
      '<div class="bar ' + (p > 100 ? 'over' : p >= 80 ? 'near' : '') + '" style="margin-top:10px"><i style="width:' + Math.min(100, p) + '%"></i></div>' +
      '<div class="limit-row"><span>Limite total <b>' + money(t.limit) + '</b></span><span>' + Math.round(p) + '% usado</span></div>' +
      (!sel && keys.length > 1 ? '<div class="cc-acc">' + keys.map(function (k) {
        var a = accById(k), s = sums(byAcc[k]);
        return '<button class="acct" data-pick="' + k + '"' + (k ? '' : ' disabled') + '><span><span class="res-dot" style="background:' + (a ? a.color || 'var(--accent)' : '#6E655D') + '"></span>' +
          esc(a ? a.name : 'Sem conta definida') + ' <span class="muted-s">· ' + byAcc[k].length + (byAcc[k].length === 1 ? ' cartão' : ' cartões') + '</span></span><b>' + money(s.inv) + '</b></button>';
      }).join('') + '</div>' : '') + '</div>';
    $$('[data-pick]', el).forEach(function (b) { b.onclick = function () { if (b.dataset.pick) pickAccount(b.dataset.pick); }; });
  }
  function renderCards() {
    var strip = $('ccStrip'), det = $('ccDetail'), cards = visibleCards(), sel = homeAcc();
    if (!selCard || !cards.some(function (c) { return c.id === selCard; })) selCard = cards.length ? cards[0].id : null;
    renderCardSummary(cards, sel);
    strip.innerHTML = cards.map(function (c) { return ccHTML(c, { sel: c.id === selCard && cards.length > 1 }); }).join('') +
      '<button class="cc-add" id="ccAdd"><svg class="ln" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Novo cartão</button>';
    $$('.cc', strip).forEach(function (b) {
      b.onclick = function () { if (selCard === b.dataset.card) { openCardSheet(cardById(selCard)); return; } selCard = b.dataset.card; invKey = null; renderCards(); };
    });
    $('ccAdd').onclick = function () { openCardSheet(null); };
    var card = cardById(selCard);
    if (!card) {
      det.innerHTML = '<div class="empty">' + (sel && state.cards.length ? 'Nenhum cartão ligado à conta ' + esc(sel.name) + '. Toque em "Novo cartão" ou escolha outra conta no topo.'
        : 'Cadastre seu cartão de crédito para acompanhar a fatura e o limite.') + '</div>';
      return;
    }
    var now = Date.now(), cur = C.currentKey(card, now);
    if (!invKey) invKey = cur;
    var invs = C.invoices(card, state.transactions), inv = invs[invKey] || { total: 0, paid: 0, rest: 0, items: [], payments: [] };
    var st = invShowStatus(card, invKey, inv, now), u = C.usage(card, state.transactions, now);
    var loose = state.transactions.filter(function (t) { return t.credit && !t.card; });
    var p = card.limit ? u.used / card.limit * 100 : 0;
    var keys = []; for (var i = -5; i <= 2; i++) keys.push(C.addMonths(cur, i));
    var maxV = Math.max.apply(null, keys.map(function (k) { return invs[k] ? Math.max(0, invs[k].total) : 0; }).concat([1]));
    var items = inv.items.slice().sort(function (a, b) { return b.tx.date - a.tx.date; });

    det.innerHTML =
      '<div class="card"><div class="bar ' + (p > 100 ? 'over' : p >= 80 ? 'near' : '') + '"><i style="width:' + Math.min(100, p) + '%"></i></div>' +
      '<div class="limit-row"><span>Usado <b>' + money(u.used) + '</b></span><span>Disponível <b>' + money(u.available) + '</b></span></div>' +
      (loose.length ? '<div class="result bad" style="margin-top:12px">' + loose.length + ' compra(s) no crédito sem cartão. <button class="link" id="ccAdopt">Vincular aqui</button></div>' : '') + '</div>' +
      '<div class="card"><div class="inv-nav"><button class="back" id="invPrev" aria-label="Fatura anterior"><svg class="ln" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button>' +
      '<h2>Fatura de ' + invLabel(card, invKey) + '</h2><button class="back" id="invNext" aria-label="Próxima fatura"><svg class="ln" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button></div>' +
      '<div class="inv-total"><span class="pill ' + (st === 'empty' ? 'paid' : st === 'assumed' ? 'closed' : st) + '">' + STATUS_TXT[st] + '</span><strong>' + money(inv.paid ? inv.rest : inv.total) + '</strong></div>' +
      (inv.paid ? '<div class="inv-dates">compras ' + money(inv.total) + ' · ' + (st === 'open' ? 'antecipado ' : 'pago ') + money(inv.paid) + ' · <b>' + (inv.rest > 0 ? 'falta ' + money(inv.rest) : 'quitada') + '</b></div>' : '') +
      '<div class="inv-dates">fecha ' + dm(C.closeDate(card, invKey)) + ' · vence ' + dm(C.dueDate(card, invKey)) + '</div>' +
      (st === 'assumed' ? '<div class="inv-dates">Venceu sem pagamento registrado. Registre quanto foi pago.</div>' : '') +
      (st !== 'empty' && (inv.rest > 0 || st !== 'paid') ? '<div class="sheet-actions" style="margin-top:12px">' +
        (inv.rest > 0 ? '<button class="btn" id="invPayAmt">' + (st === 'open' ? 'Antecipar pagamento' : 'Registrar pagamento') + '</button>' : '') +
        (st !== 'open' && st !== 'paid' ? '<button class="btn ghost" id="invPay">' + (st === 'assumed' ? 'Já paguei tudo' : 'Marcar como paga') + '</button>' : '') + '</div>'
        : st === 'paid' && card.paid && card.paid[invKey] === true ? '<div class="sheet-actions" style="margin-top:12px"><button class="btn ghost" id="invPay">Marcar como não paga</button></div>' : '') +
      '<div class="inv-chart">' + keys.map(function (k) {
        var v = invs[k] ? Math.max(0, invs[k].total) : 0;
        return '<div class="col' + (k === invKey ? ' sel' : '') + '" data-k="' + k + '"><i style="height:' + (v / maxV * 100) + '%"></i><b>' + C.dueDate(card, k).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '</b></div>';
      }).join('') + '</div></div>' +
      '<div class="card"><div class="card-h"><h2>Para onde foi</h2><span class="muted-s">fatura de ' + invLabel(card, invKey).toLowerCase() + '</span></div>' +
      '<div id="ccDonut"></div><div class="table-wrap" id="ccMerch" style="margin-top:14px"></div></div>' +
      '<div class="card"><div class="card-h"><h2>Assinaturas e recorrentes</h2><span class="muted-s" id="ccRecTotal"></span></div><div id="ccRec"></div></div>' +
      (inv.payments && inv.payments.length ? '<div class="card"><div class="card-h"><h2>Pagamentos</h2><span class="muted-s">' + money(inv.paid) + '</span></div>' +
        inv.payments.slice().sort(function (a, b) { return b.date - a.date; }).map(txRow).join('') + '</div>' : '') +
      '<div class="card"><div class="card-h"><h2>Compras</h2><span class="muted-s">' + items.length + '</span></div>' + (items.length ? items.map(function (it) {
        var t = it.tx, lbl = it.n > 1 ? ' · ' + it.k + '/' + it.n : (t.parcel ? ' · ' + t.parcel.k + '/' + t.parcel.n : '');
        return '<div class="tx" data-id="' + t.id + '">' + catIco(t.category, t.type) + '<div class="mid"><div class="d">' + esc(t.desc || t.category) + '</div><div class="s">' + esc(t.category) + ' · ' + dm(new Date(t.date)) + lbl + '</div></div>' +
          '<div class="amt ' + (it.amount < 0 ? 'in' : '') + '">' + (it.amount < 0 ? '+ ' : '') + money(Math.abs(it.amount)) + '</div></div>';
      }).join('') : '<div class="empty">Nenhuma compra nesta fatura.</div>') + '</div>';

    // Relatório da fatura: categorias e estabelecimentos
    var spent = items.filter(function (it) { return it.amount > 0; });
    renderDonut($('ccDonut'), spent.map(function (it) { return { type: 'expense', category: it.tx.category, amount: it.amount }; }), {
      label: 'Fatura', legend: 6, pick: function (s) { if (s.cats.length === 1) openList({ type: 'expense', cat: s.cats[0], pay: 'card:' + card.id }); }
    });
    var mm = {};
    spent.forEach(function (it) {
      var k = P.merchantKey(it.tx.desc) || P.norm(it.tx.category);
      var o = mm[k] || (mm[k] = { label: it.tx.desc || it.tx.category, cat: it.tx.category, n: 0, v: 0 }); o.n++; o.v += it.amount;
    });
    var mks = Object.keys(mm).sort(function (a, b) { return mm[b].v - mm[a].v; }).slice(0, 8);
    $('ccMerch').innerHTML = mks.length ? table(mks.map(function (k) {
      var o = mm[k];
      return '<tr><td><div class="name">' + catIco(o.cat, 'expense', 'sm') + '<span>' + esc(o.label) + '</span></div></td><td class="r">' + o.n + 'x</td><td class="r">' + money(o.v) + '</td></tr>';
    }).join(''), '<th>Onde você mais gastou</th><th class="r">Vezes</th><th class="r">Total</th>') : '';
    // Recorrentes nas últimas 6 faturas
    var rec = C.recurring(card, state.transactions, P.merchantKey, now, 6);
    var recSum = rec.reduce(function (s, r) { return s + r.avg; }, 0);
    $('ccRecTotal').textContent = rec.length ? '≈ ' + money(recSum) + '/mês' : '';
    $('ccRec').innerHTML = rec.length ? rec.map(function (r) {
      return '<div class="tx">' + catIco(r.category, 'expense') + '<div class="mid"><div class="d">' + esc(r.label) + '</div><div class="s">' + esc(r.category) + ' · em ' + r.months + ' fatura' + (r.months === 1 ? '' : 's') +
        (r.inCurrent ? '' : ' · ainda não cobrado nesta') + '</div></div><div class="amt">' + money(r.avg) + '<span class="muted-s">/mês</span></div></div>';
    }).join('') : '<div class="empty">Nada repetido ainda. Assinaturas aparecem aqui quando forem cobradas no cartão.</div>';

    if ($('ccAdopt')) $('ccAdopt').onclick = function () { loose.forEach(function (t) { t.card = card.id; }); save(); render(); toast('Compras vinculadas'); };
    function swapInv(d, target) {
      invKey = target || C.addMonths(invKey, d); renderCards();
      $$('#ccDetail > .card').slice(1).forEach(function (c) { anim(c, [{ transform: 'translateX(' + d * 30 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EASE }); });
    }
    $('invPrev').onclick = function () { swapInv(-1); };
    $('invNext').onclick = function () { swapInv(1); };
    if ($('invPay')) $('invPay').onclick = function () {
      card.paid = card.paid || {}; card.paid[invKey] = st !== 'paid';
      save(); render(); toast(card.paid[invKey] ? 'Fatura paga' : 'Fatura marcada como não paga');
    };
    if ($('invPayAmt')) $('invPayAmt').onclick = function () { payInvoice(card, invKey, inv); };
    $$('.inv-chart .col', det).forEach(function (c) { c.onclick = function () { if (c.dataset.k !== invKey) swapInv(c.dataset.k > invKey ? 1 : -1, c.dataset.k); }; });
    bindRows(det);
  }

  /* ---------- Cadastro de cartão ---------- */
  var editingCard = null, cardAfter = null, cardColor = CARD_COLORS[0];
  function cardFromForm() {
    return { name: $('cName').value.trim(), bank: $('cBank').value, last4: ($('cLast4').value.match(/\d{4}/g) || []).join(', '),
      limit: P.parseBRL($('cLimit').value) || 0, closeDay: +$('cClose').value || 0, dueDay: +$('cDue').value || 0, color: cardColor, account: $('cAcc').value };
  }
  function updateCardPreview() {
    var f = cardFromForm(); f.id = editingCard ? editingCard.id : 'preview'; f.paid = editingCard ? editingCard.paid : {};
    $('cardPreview').innerHTML = ccHTML(f, { tag: 'div' });
    $$('#cColors button').forEach(function (b) { b.classList.toggle('on', b.dataset.c === cardColor); });
  }
  function openCardSheet(card, after) {
    editingCard = card || null; cardAfter = after || null;
    $('cardTitle').textContent = card ? 'Editar cartão' : 'Novo cartão';
    $('cBank').innerHTML = P.BANKS.concat(['Outro']).map(function (b) { return '<option>' + esc(b) + '</option>'; }).join('');
    $('cName').value = card ? card.name : '';
    $('cBank').value = card ? card.bank : 'Nubank';
    $('cLast4').value = card ? card.last4 || '' : '';
    $('cLimit').value = card && card.limit ? card.limit.toFixed(2).replace('.', ',') : '';
    $('cClose').value = card ? card.closeDay : '';
    $('cDue').value = card ? card.dueDay : '';
    $('cAcc').innerHTML = '<option value="">Conta que paga a fatura: não definida</option>' + moneyAccounts().map(function (a) { return '<option value="' + a.id + '">Fatura paga pela conta ' + esc(a.name) + '</option>'; }).join('');
    var selA = homeAcc();
    $('cAcc').value = card && card.account && accById(card.account) ? card.account : (selA && selA.kind !== 'voucher' ? selA.id : state.defaultAccount || '');
    $('cAcc').style.display = moneyAccounts().length ? '' : 'none';
    cardColor = card ? card.color : CARD_COLORS[state.cards.length % CARD_COLORS.length];
    $('cColors').innerHTML = CARD_COLORS.map(function (c) { return '<button type="button" data-c="' + c + '" style="background:' + c + '" aria-label="Cor"></button>'; }).join('');
    $$('#cColors button').forEach(function (b) { b.onclick = function () { cardColor = b.dataset.c; updateCardPreview(); }; });
    $('cDel').style.display = card ? '' : 'none';
    updateCardPreview();
    showSheet('cardBg');
  }
  sheetClosers.cardBg = function () { hideSheet('cardBg'); };
  ['cName', 'cBank', 'cLast4', 'cLimit'].forEach(function (id) { $(id).addEventListener('input', updateCardPreview); $(id).addEventListener('change', updateCardPreview); });
  $('cardForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = cardFromForm();
    if (!f.name) { toast('Dê um nome ao cartão'); return; }
    if (!(f.limit > 0)) { toast('Informe o limite'); return; }
    if (!(f.closeDay >= 1 && f.closeDay <= 31) || !(f.dueDay >= 1 && f.dueDay <= 31)) { toast('Dias de fechamento e vencimento: 1 a 31'); return; }
    var card;
    if (editingCard) card = Object.assign(editingCard, f);
    else { card = Object.assign({ id: uid(), paid: {} }, f); state.cards.push(card); }
    var linked = 0;
    state.transactions.forEach(function (t) { var had = t.card; linkCard(t); if (!had && t.card) linked++; });
    save();
    var after = cardAfter;
    hideSheet('cardBg', function () {
      selCard = card.id; invKey = null; render();
      toast('Cartão salvo' + (linked ? ' · ' + linked + ' compra(s) vinculada(s)' : ''));
      if (after) after(card);
    });
  });
  $('cDel').addEventListener('click', function () {
    if (!editingCard) return;
    uiConfirm({ title: 'Excluir o cartão ' + editingCard.name + '?', text: 'As compras continuam lançadas.', ok: 'Excluir', danger: true }, function () {
      var id = editingCard.id;
      state.cards = state.cards.filter(function (c) { return c.id !== id; });
      state.transactions.forEach(function (t) { if (t.card === id) { delete t.card; delete t.invoiceKey; } });
      save(); hideSheet('cardBg', function () { selCard = null; render(); toast('Cartão excluído'); });
    });
  });

  /* ================= Ajustes (menu + páginas) ================= */
  function menuItem(icon, color, title, sub, id) {
    return '<button class="menu-item" data-m="' + id + '">' + ci(icon, color) + '<div class="mid"><b>' + title + '</b><span>' + sub + '</span></div>' + CHEV + '</button>';
  }
  function renderSettings() {
    var on = bridge.isListenerEnabled();
    $('settingsMenu').innerHTML =
      menuItem('bolt', '#14B8A6', 'Registro automático', on ? '<i class="status-dot" style="background:var(--in)"></i>Ativo' : '<i class="status-dot" style="background:var(--out)"></i>Desativado', 'notif') +
      menuItem('tag', '#EC4899', 'Categorias', catsOf('expense').length + ' de despesa · ' + catsOf('income').length + ' de receita', 'cats') +
      menuItem('bank', '#4FB89A', 'Contas', state.accounts.length ? state.accounts.map(function (a) { return a.name; }).join(', ') : 'Bancos, carteiras e vales', 'accounts') +
      menuItem('star', '#F59E0B', 'Categorias aprendidas', Object.keys(state.rules).length + ' estabelecimento(s)', 'rules') +
      '<div class="menu-sep"></div>' +
      menuItem('receipt', '#8B5CF6', 'Importar extrato', 'OFX, CSV ou fatura em PDF', 'import') +
      menuItem('chart', '#3B82F6', 'Orçamento mensal', state.budget ? money(state.budget) : 'Não definido', 'budget') +
      menuItem('umbrella', '#64748B', 'Backup e exportação', 'Planilha, backup e restauração', 'data') +
      '<div class="menu-sep"></div>' +
      menuItem('refund', updateAvailable() ? '#F2A93B' : '#6E655D', 'Atualizar o app', updateAvailable() ? '<i class="status-dot" style="background:var(--accent)"></i>Versão ' + esc(state.updateInfo.version) + ' disponível' : 'Versão ' + esc(bridge.appVersion()), 'update');
    $$('.menu-item', $('settingsMenu')).forEach(function (b) {
      b.onclick = function () { ({ notif: openNotifPage, accounts: openAccountsPage, cats: openCatsPage, rules: openRulesPage, import: openImportPage, budget: openBudgetPage, data: openDataPage, update: openUpdatePage })[b.dataset.m](); };
    });
    $('version').textContent = 'Versão ' + bridge.appVersion() + ' · dados só neste aparelho';
  }

  function payTypeLabel(t) { return t === 'income' ? 'Entrada' : t === 'saving' ? 'Guardado' : 'Gasto'; }
  function payKeyLabel(k) {
    var m = String(k || '').match(/^(card|account):(.+)$/);
    if (m && m[1] === 'card') { var c = cardById(m[2]); return c ? 'Cartão ' + c.name : 'Cartão removido'; }
    if (m && m[1] === 'account') { var v = accById(m[2]); return v ? (v.kind === 'voucher' ? 'Vale ' : 'Conta ') + v.name : 'Conta removida'; }
    return 'Conta não definida';
  }
  /** Abre o formulário já preenchido com o que deu para ler da notificação, para lançar e/ou ensinar o app. */
  function teachFrom(n, remember) {
    var forced = Object.assign({}, state.appRules); forced[n.pkg] = forced[n.pkg] || { type: 'expense' };
    var guess = P.parseNotification(n, { rules: state.rules, appRules: forced });
    var tx = guess.ok ? guess.tx : null;
    var m = (n.title + ' ' + n.text).match(/R\s?\$\s?(\d[\d.,]*\d|\d)/);
    var pay = 'none';
    if (tx) { tx.pkg = n.pkg; Pay.resolvePayment(tx, state); pay = payKey(tx); }
    var vApp = P.voucherFor(n.pkg, n.app);
    if (vApp && !/^account:/.test(pay)) { var vv = Pay.matchAccount(state.accounts, { pkg: n.pkg, voucherApp: vApp }, 'voucher'); if (vv) pay = 'account:' + vv.id; }
    openTx(null, { amount: tx ? tx.amount : (m ? P.parseBRL(m[1].replace(/^(\d+)\.(\d{2})$/, '$1,$2')) : ''), desc: tx ? tx.desc : '', date: n.time,
      raw: (n.title ? n.title + ' — ' : '') + n.text, fromIgnored: n.id, pay: pay,
      teach: remember ? { pkg: n.pkg, app: n.app || n.pkg } : null });
  }
  function openNotifPage() {
    openPage('Registro automático', function (body) {
      var on = bridge.isListenerEnabled();
      var rules = Object.keys(state.appRules);
      var X = '<svg class="ln" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      body.innerHTML =
        '<div class="card">' + (on ? '<div class="banner" style="padding:0;margin:0">' + ci('bolt', '#22C55E') + '<div><b>Ativo</b><span>Compras e Pix dos bancos são anotados sozinhos.</span></div></div>'
          : '<p class="muted" style="color:var(--ink-2)">1. Toque em <b>Permitir acesso</b> e ative <b>Controle de Gastos</b>.<br>2. Se aparecer <b>"Configuração restrita"</b>: Info do app → ⋮ → <b>Permitir configurações restritas</b>, e repita o passo 1.</p>' +
          '<div class="row"><button class="btn" id="pPerm" style="flex:1">Permitir acesso</button><button class="btn ghost" id="pInfo">Info do app</button></div>') +
        '<button class="btn ghost block" id="pBat" style="margin-top:10px">Tirar da economia de bateria</button>' +
        '<label class="check" style="margin-top:12px"><input type="checkbox" id="pNotify"' + (state.notifySaved !== false ? ' checked' : '') + '> Avisar no celular quando um gasto for salvo</label></div>' +
        '<div class="card"><div class="card-h"><h2>Não registradas</h2>' + (state.ignored.length ? '<button class="link" id="igClear">Limpar</button>' : '') + '</div>' +
        (state.ignored.length ? state.ignored.slice(0, 30).map(function (n, i) {
          return '<div class="item"><div class="grow"><b>' + esc(n.app || n.pkg) + '</b> <span class="why">· ' + esc(n.reason) + '</span><div class="txt">' + esc(((n.title ? n.title + ' — ' : '') + n.text).slice(0, 160)) + '</div>' +
            '<div class="acts"><button class="btn" data-a="teach" data-i="' + i + '">Ensinar</button><button class="btn ghost" data-a="add" data-i="' + i + '">Lançar só esta</button></div></div></div>';
        }).join('') : '<div class="empty">Nenhuma.</div>') + '</div>' +
        '<div class="card"><div class="card-h"><h2>Apps que você ensinou</h2></div>' + (rules.length || state.acceptedApps.length ? rules.map(function (pkg) {
          var r = state.appRules[pkg];
          return '<div class="item"><div class="grow"><b>' + esc(r.app || pkg) + '</b><div class="txt">' + payTypeLabel(r.type) + ' · ' + esc(payKeyLabel(r.pay)) + '</div></div><button class="x-btn" data-rule="' + esc(pkg) + '" aria-label="Esquecer">' + X + '</button></div>';
        }).join('') + state.acceptedApps.map(function (p) {
          return '<div class="item"><div class="grow"><b>' + esc(p) + '</b><div class="txt">tratado como banco</div></div><button class="x-btn" data-pkg="' + esc(p) + '" aria-label="Esquecer">' + X + '</button></div>';
        }).join('') : '<p class="muted" style="margin:0">Quando uma notificação não for entendida, toque em <b>Ensinar</b> em "Não registradas" e diga o que ela é. O app aprende para as próximas daquele app.</p>') + '</div>' +
        '<div class="card"><div class="card-h"><h2>Reconhecidos</h2></div><p class="muted" style="margin-bottom:6px">Bancos</p><div class="tags">' + P.BANKS.map(function (b) { return '<span class="tag">' + esc(b) + '</span>'; }).join('') + '</div>' +
        '<p class="muted" style="margin:10px 0 6px">Vales (vão para a conta do vale)</p><div class="tags">' + P.VOUCHERS.map(function (b) { return '<span class="tag">' + esc(b) + '</span>'; }).join('') + '</div>' +
        '<p class="muted" style="margin:10px 0 6px">Carteiras digitais (a mesma compra não entra duas vezes)</p><div class="tags"><span class="tag">Google Wallet</span><span class="tag">Samsung Wallet</span></div></div>' +
        '<div class="card"><div class="card-h"><h2>Testar uma notificação</h2></div><select id="tBank">' + [['com.nu.production', 'Nubank'], ['br.com.intermedium', 'Inter'], ['com.c6bank.app', 'C6 Bank'], ['com.picpay', 'PicPay'], ['com.itau', 'Itaú'],
          ['com.bradesco', 'Bradesco'], ['br.com.bb.android', 'Banco do Brasil'], ['br.com.gabba.Caixa', 'Caixa'], ['com.mercadopago.wallet', 'Mercado Pago'], ['com.santander.app', 'Santander'],
          ['br.com.caju', 'Caju'], ['com.google.android.apps.walletnfcrel', 'Carteira digital']].map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') +
        '</select><textarea id="tText" rows="3" style="margin-top:8px" placeholder="Cole aqui o texto da notificação"></textarea><button class="btn ghost block" id="tRun" style="margin-top:8px">Testar</button><div id="tRes"></div></div>';
      if ($('pPerm')) { $('pPerm').onclick = function () { bridge.openListenerSettings(); }; $('pInfo').onclick = function () { bridge.openAppSettings(); }; }
      $('pBat').onclick = function () { bridge.openBatterySettings(); };
      $('pNotify').onchange = function () { state.notifySaved = $('pNotify').checked; save(); toast(state.notifySaved ? 'Aviso de gasto salvo ligado' : 'Aviso de gasto salvo desligado'); };
      $$('[data-pkg]', body).forEach(function (el) { el.onclick = function () { state.acceptedApps = state.acceptedApps.filter(function (p) { return p !== el.dataset.pkg; }); save(); refreshPages(); }; });
      $$('[data-rule]', body).forEach(function (el) { el.onclick = function () { delete state.appRules[el.dataset.rule]; save(); refreshPages(); toast('O app esqueceu essa regra'); }; });
      $('tRun').onclick = function () {
        var text = $('tText').value.trim(); if (!text) return;
        var pkg = $('tBank').value, isW = P.isWallet(pkg);
        var r = P.parseNotification({ pkg: pkg, app: $('tBank').selectedOptions[0].text, title: isW ? 'LOJA TESTE' : '', text: text, time: Date.now() }, { rules: state.rules, appRules: state.appRules });
        if (r.ok) { r.tx.pkg = pkg; Pay.resolvePayment(r.tx, state); }
        $('tRes').className = 'result' + (r.ok ? '' : ' bad');
        $('tRes').innerHTML = r.ok ? 'Viraria <b>' + payTypeLabel(r.tx.type).toLowerCase() + '</b> de <b>' + money(r.tx.amount) + '</b> em <b>' + esc(r.tx.desc) + '</b> · ' + esc(resolveCat(r.tx.category, r.tx.type)) + ' · ' + esc(payLabel(r.tx))
          : 'Não seria registrado: ' + esc(r.reason);
      };
      if ($('igClear')) $('igClear').onclick = function () { state.ignored = []; save(); refreshPages(); };
      $$('button[data-a]', body).forEach(function (b) {
        b.onclick = function () { teachFrom(state.ignored[+b.dataset.i], b.dataset.a === 'teach'); };
      });
    });
  }

  /* ---------- Contas (banco, carteira digital, vale) ---------- */
  var KIND_LABEL = { bank: 'Banco', wallet: 'Carteira digital', voucher: 'Vale' };
  function openAccountsPage() {
    openPage('Contas', function (body) {
      var groups = [['personal', 'Pessoal'], ['business', 'Empresa']];
      body.innerHTML = '<p class="muted">Cada lugar onde você tem dinheiro: banco, carteira digital (iFood, PicPay…) ou vale. Cada conta tem saldo próprio, e o app descobre sozinho de qual conta veio cada gasto.</p>' +
        (state.accounts.length ? groups.map(function (g) {
          var list = state.accounts.filter(function (a) { return (a.group || 'personal') === g[0]; });
          if (!list.length) return '';
          return '<div class="card cat-list">' + (hasBusiness() ? '<div class="card-h"><h2>' + g[1] + '</h2></div>' : '') + list.map(function (a) {
            var bal = Pay.accountBalance(a, state.transactions);
            var cards = state.cards.filter(function (c) { return c.account === a.id; }).map(function (c) { return c.name; });
            return '<div class="tx" data-acc="' + a.id + '">' + ci(KIND_ICON[a.kind] || 'bank', a.color || '#F2A93B') + '<div class="mid"><div class="d">' + esc(a.name) + '</div><div class="s">' +
              KIND_LABEL[a.kind] + (a.last4 ? ' · final ' + esc(a.last4) : '') + (cards.length ? ' · paga ' + esc(cards.join(', ')) : '') + '</div></div><div class="amt">' + (a.balance ? money(bal) : '—') + '</div></div>';
          }).join('') + '</div>';
        }).join('') : '<div class="empty">Nenhuma conta ainda.</div>') +
        '<button class="btn block" id="accNew" style="margin-bottom:12px">+ Nova conta</button>' +
        '<div class="card"><div class="card-h"><h2>Transferências entre suas contas</h2></div>' +
        '<p class="muted">Dinheiro que só passa de uma conta sua para outra não é gasto nem entrada. O app reconhece quando sai de uma e entra na outra; com o seu nome, ele reconhece também Pix para você mesmo.</p>' +
        '<input type="text" id="ownerName" placeholder="Seu nome completo (como aparece no Pix)" value="' + esc(state.ownerName || '') + '"></div>';
      $$('[data-acc]', body).forEach(function (r) { r.onclick = function () { openAccountEditor(accById(r.dataset.acc)); }; });
      $('accNew').onclick = function () { openAccountEditor(null); };
      $('ownerName').onchange = function () {
        state.ownerName = $('ownerName').value.trim();
        var n = 0;
        if (state.ownerName) state.transactions.forEach(function (t) { if (!t.xfer && Pay.findTransferPair(t, [], state.ownerName) === true) { t.xfer = true; n++; } });
        save(); render(); toast(state.ownerName ? 'Nome salvo' + (n ? ' · ' + n + ' Pix para você mesmo saíram dos totais' : '') : 'Nome removido');
      };
    });
  }
  function relinkAccounts() {
    var linked = 0;
    state.transactions.forEach(function (t) {
      if (t.account || t.card || t.type === 'transfer') return;
      var before = t.account;
      if (t.fromWallet && t.last4) { var w = state.accounts.filter(function (a) { return Pay.finalsOf(a).indexOf(t.last4) >= 0; })[0]; if (w) { t.account = w.id; delete t.credit; } }
      else if (t.voucherApp) { var v = Pay.matchAccount(state.accounts, t, 'voucher'); if (v) t.account = v.id; }
      else if (!t.credit) { var a = Pay.matchAccount(state.accounts, t, 'money'); if (a) t.account = a.id; }
      if (!before && t.account) linked++;
    });
    if (!state.defaultAccount || !accById(state.defaultAccount)) { var m0 = moneyAccounts()[0]; state.defaultAccount = m0 ? m0.id : null; }
    return linked;
  }
  function openAccountEditor(a) {
    var draft = a ? Object.assign({}, a) : { kind: 'bank', group: 'personal', color: CARD_COLORS[state.accounts.length % CARD_COLORS.length] };
    openPage(a ? 'Editar conta' : 'Nova conta', function (body) {
      var bal = a ? Pay.accountBalance(a, state.transactions) : 0;
      var sources = draft.kind === 'voucher' ? P.VOUCHERS : draft.kind === 'wallet' ? ['iFood', 'PicPay', 'Mercado Pago', 'PayPal'] : P.BANKS;
      body.innerHTML = '<div class="card stack">' +
        '<div class="seg" id="accKind">' + [['bank', 'Banco'], ['wallet', 'Carteira'], ['voucher', 'Vale']].map(function (o) { return '<button data-k="' + o[0] + '" class="' + (draft.kind === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>' +
        '<label class="mini">Nome<input type="text" id="accName" maxlength="30" placeholder="' + (draft.kind === 'voucher' ? 'Ex.: Caju Alimentação' : draft.kind === 'wallet' ? 'Ex.: iFood' : 'Ex.: Nubank pessoal') + '" value="' + esc(draft.name || '') + '"></label>' +
        '<label class="mini">' + (draft.kind === 'voucher' ? 'App do vale' : draft.kind === 'wallet' ? 'App' : 'Banco') + ' (para reconhecer as notificações)<select id="accBank"><option value="">Outro (ensinar depois)</option>' +
          sources.map(function (b) { return '<option' + (b === draft.bankName ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</select></label>' +
        '<div class="seg" id="accGroup">' + [['personal', 'Pessoal'], ['business', 'Empresa']].map(function (o) { return '<button data-g="' + o[0] + '" class="' + ((draft.group || 'personal') === o[0] ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>' +
        '<label class="mini">Saldo atual<input type="text" id="accBal" inputmode="decimal" placeholder="0,00" value="' + (a && a.balance ? bal.toFixed(2).replace('.', ',') : '') + '"></label>' +
        '<label class="mini">Finais dos cartões de débito/vale (físico e virtual)<input type="text" id="accLast4" inputmode="numeric" placeholder="Opcional" value="' + esc(draft.last4 || '') + '"></label>' +
        (draft.kind === 'voucher' ? '<label class="mini">Dia em que o benefício cai (opcional)<input type="number" id="accDay" min="1" max="31" value="' + (draft.rechargeDay || '') + '"></label>' : '') +
        '<div class="colors" id="accColors">' + CARD_COLORS.concat(['#4FB89A', '#F2A93B']).map(function (c) { return '<button type="button" data-c="' + c + '" class="' + (c === draft.color ? 'on' : '') + '" style="background:' + c + '"></button>'; }).join('') + '</div>' +
        '<div class="sheet-actions">' + (a ? '<button class="btn danger" id="accDel">Excluir</button>' : '') + '<button class="btn" id="accSave">Salvar</button></div></div>';
      function keep() { draft.name = $('accName').value; draft.bankName = $('accBank').value; draft.last4 = $('accLast4').value; }
      $$('#accKind button', body).forEach(function (b) { b.onclick = function () { keep(); draft.kind = b.dataset.k; draft.bankName = ''; refreshPages(); }; });
      $$('#accGroup button', body).forEach(function (b) { b.onclick = function () { keep(); draft.group = b.dataset.g; refreshPages(); }; });
      $$('#accColors button', body).forEach(function (b) { b.onclick = function () { keep(); draft.color = b.dataset.c; refreshPages(); }; });
      $('accSave').onclick = function () {
        var name = $('accName').value.trim();
        if (!name) { toast('Dê um nome à conta'); return; }
        var target = a || { id: uid(), pkg: '' };
        Object.assign(target, { name: name, kind: draft.kind, group: draft.group || 'personal', color: draft.color, bankName: $('accBank').value,
          last4: ($('accLast4').value.match(/\d{4}/g) || []).join(', '), rechargeDay: draft.kind === 'voucher' && $('accDay') ? (+$('accDay').value || 0) : 0 });
        var raw = $('accBal').value.trim();
        if (raw) {
          var val = P.parseBRL(raw.replace('-', '')) * (/^\s*-/.test(raw) ? -1 : 1);
          if (isFinite(val) && (!a || !a.balance || Math.abs(val - bal) >= 0.005)) target.balance = { value: val, date: Date.now() };
        }
        if (!a) state.accounts.push(target);
        var linked = relinkAccounts();
        save(); closePage(); render(); toast('Conta salva' + (linked ? ' · ' + linked + ' lançamento(s) ligado(s) a ela' : ''));
      };
      if ($('accDel')) $('accDel').onclick = function () {
        uiConfirm({ title: 'Excluir a conta ' + a.name + '?', text: 'Os lançamentos continuam, só deixam de estar ligados a ela.', ok: 'Excluir', danger: true }, function () {
          state.accounts = state.accounts.filter(function (x) { return x !== a; });
          state.transactions.forEach(function (t) { if (t.account === a.id) delete t.account; });
          state.cards.forEach(function (c) { if (c.account === a.id) delete c.account; });
          Object.keys(state.appRules).forEach(function (k) { if (state.appRules[k].pay === 'account:' + a.id) delete state.appRules[k]; });
          relinkAccounts();
          save(); closePage(); render(); toast('Conta excluída');
        });
      };
    });
  }

  function openCatsPage() {
    var tab = 'expense';
    openPage('Categorias', function (body) {
      body.innerHTML = '<div class="seg tabs-seg"><button data-t="expense" class="' + (tab === 'expense' ? 'on' : '') + '" style="' + (tab === 'expense' ? 'color:var(--out)' : '') + '">Despesas</button>' +
        '<button data-t="income" class="' + (tab === 'income' ? 'on' : '') + '" style="' + (tab === 'income' ? 'color:var(--in)' : '') + '">Receitas</button>' +
        '<button data-t="saving" class="' + (tab === 'saving' ? 'on' : '') + '" style="' + (tab === 'saving' ? 'color:#4FB89A' : '') + '">Guardado</button></div>' +
        '<div class="card cat-list">' + catsOf(tab).map(function (c) {
          var n = state.transactions.filter(function (t) { return t.type === tab && t.category === c.name; }).length;
          return '<div class="tx" data-c="' + c.id + '">' + ci(c.icon, c.color) + '<div class="mid"><div class="d">' + esc(c.name) + '</div><div class="s">' + n + ' lançamento' + (n === 1 ? '' : 's') + '</div></div>' + CHEV + '</div>';
        }).join('') + '</div><button class="btn block add-cat" id="catNew">+ Criar categoria</button>';
      $$('.seg button', body).forEach(function (b) {
        b.onclick = function () {
          if (b.dataset.t === tab) return;
          var ord = ['expense', 'income', 'saving'], d = ord.indexOf(b.dataset.t) > ord.indexOf(tab) ? 1 : -1; tab = b.dataset.t; refreshPages();
          anim(body.querySelector('.cat-list'), [{ transform: 'translateX(' + d * 20 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EASE });
        };
      });
      $$('.tx[data-c]', body).forEach(function (r) { r.onclick = function () { openCatEditor(state.categories.find(function (c) { return c.id === r.dataset.c; })); }; });
      $('catNew').onclick = function () { openCatEditor(null, tab); };
    });
  }

  /* ---------- Editor de categoria ---------- */
  var catEdit = null, catAfter = null;
  function bump(el) { anim(el, [{ transform: 'scale(.82)' }, { transform: 'scale(1.08)' }, { transform: 'none' }], { duration: 260, easing: EASE }); }
  function renderCatEditor() {
    $('catPreview').style.background = catEdit.color;
    $('catPreview').innerHTML = IC.svg(catEdit.icon);
    $$('#catTypeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === catEdit.type); });
    $('catColors').innerHTML = PALETTE.map(function (c) { return '<button type="button" data-c="' + c + '" class="' + (c === catEdit.color ? 'on' : '') + '" style="background:' + c + '" aria-label="Cor"></button>'; }).join('');
    $('catIcons').innerHTML = IC.ORDER.map(function (n) {
      var on = n === catEdit.icon;
      return '<button type="button" data-i="' + n + '" class="' + (on ? 'on' : '') + '"' + (on ? ' style="background:' + catEdit.color + '"' : '') + ' aria-label="' + n + '">' + IC.svg(n) + '</button>';
    }).join('');
    $$('#catColors button').forEach(function (b) { b.onclick = function () { catEdit.color = b.dataset.c; renderCatEditor(); bump($('catPreview')); }; });
    $$('#catIcons button').forEach(function (b) { b.onclick = function () { catEdit.icon = b.dataset.i; renderCatEditor(); bump($('catPreview')); }; });
  }
  function openCatEditor(cat, type, after) {
    catEdit = cat ? Object.assign({}, cat) : { type: type || 'expense', name: '', color: PALETTE[state.categories.length % PALETTE.length], icon: 'tag' };
    catEdit.orig = cat || null; catAfter = after || null;
    $('catTitle').textContent = cat ? 'Editar categoria' : 'Nova categoria';
    $('catName').value = catEdit.name;
    $('catTypeSeg').style.display = cat ? 'none' : '';
    $('catDel').style.display = cat && cat.name !== 'Outros' && catsOf(cat.type).length > 1 ? '' : 'none';
    renderCatEditor();
    showSheet('catBg');
  }
  sheetClosers.catBg = function () { hideSheet('catBg'); };
  $('catTypeSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { catEdit.type = b.dataset.type; renderCatEditor(); } });
  $('catForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('catName').value.trim();
    if (!name) { toast('Dê um nome à categoria'); return; }
    var dup = state.categories.find(function (c) { return c.type === catEdit.type && c.name.toLowerCase() === name.toLowerCase() && c !== catEdit.orig; });
    if (dup) { toast('Já existe uma categoria com esse nome'); return; }
    var saved;
    if (catEdit.orig) {
      var old = catEdit.orig.name;
      if (old === 'Outros' && name !== 'Outros') { toast('A categoria Outros não pode ser renomeada'); return; }
      Object.assign(catEdit.orig, { name: name, color: catEdit.color, icon: catEdit.icon });
      if (old !== name) {
        state.transactions.forEach(function (t) { if (t.type === catEdit.type && t.category === old) t.category = name; });
        Object.keys(state.rules).forEach(function (k) { if (k.indexOf(catEdit.type + ':') === 0 && state.rules[k] === old) state.rules[k] = name; });
      }
      saved = catEdit.orig;
    } else {
      saved = { id: uid(), type: catEdit.type, name: name, color: catEdit.color, icon: catEdit.icon };
      state.categories.push(saved);
    }
    save();
    var after = catAfter;
    hideSheet('catBg', function () { refreshPages(); render(); toast('Categoria salva'); if (after) after(saved); });
  });
  $('catDel').addEventListener('click', function () {
    var c = catEdit.orig; if (!c) return;
    var n = state.transactions.filter(function (t) { return t.type === c.type && t.category === c.name; }).length;
    var dest = (catsOf(c.type).find(function (x) { return x !== c && x.name === 'Outros'; }) || catsOf(c.type).find(function (x) { return x !== c; })).name;
    uiConfirm({ title: 'Excluir a categoria ' + c.name + '?', text: n ? 'Os ' + n + ' lançamentos dela vão para ' + dest + '.' : '', ok: 'Excluir', danger: true }, function () {
      state.transactions.forEach(function (t) { if (t.type === c.type && t.category === c.name) t.category = dest; });
      Object.keys(state.rules).forEach(function (k) { if (k.indexOf(c.type + ':') === 0 && state.rules[k] === c.name) { delete state.rules[k]; delete state.ruleLabels[k]; } });
      state.categories = state.categories.filter(function (x) { return x !== c; });
      save(); hideSheet('catBg', function () { refreshPages(); render(); toast('Categoria excluída'); });
    });
  });

  function openRulesPage() {
    openPage('Categorias aprendidas', function (body) {
      var keys = Object.keys(state.rules).sort();
      body.innerHTML = '<p class="muted">Quando você corrige a categoria de um lançamento, o app lembra para aquele estabelecimento.</p><div class="card">' + (keys.length ? keys.map(function (k) {
        var type = k.indexOf('income:') === 0 ? 'income' : 'expense';
        return '<div class="item">' + catIco(state.rules[k], type, 'sm') + '<div class="grow"><b>' + esc(state.ruleLabels[k] || k.replace(/^\w+:/, '')) + '</b><div class="txt">sempre em ' + esc(state.rules[k]) + '</div></div>' +
          '<button class="x-btn" data-k="' + esc(k) + '" aria-label="Esquecer"><svg class="ln" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>';
      }).join('') : '<div class="empty">Nenhuma ainda.</div>') + '</div>';
      $$('[data-k]', body).forEach(function (b) { b.onclick = function () { delete state.rules[b.dataset.k]; delete state.ruleLabels[b.dataset.k]; save(); refreshPages(); toast('Regra removida'); }; });
    });
  }

  function openImportPage() {
    openPage('Importar extrato', function (body) {
      var imps = state.imports.slice(-6).reverse();
      body.innerHTML = '<div class="card"><p class="muted" style="color:var(--ink-2)">Escolha o extrato em <b>OFX</b> ou <b>CSV</b>, ou a fatura do cartão em <b>PDF</b>. Lançamentos repetidos são ignorados.</p>' +
        '<label class="btn block file">Escolher arquivo<input type="file" class="importInput" accept=".ofx,.qfx,.csv,.txt,.pdf,*/*"></label></div>' +
        '<div class="card help"><div class="card-h"><h2>Onde consigo o extrato?</h2></div><ul style="padding-left:18px;margin:0">' +
        '<li><b>Inter cartão:</b> Cartões → Faturas → baixar a fatura (PDF). Os pagamentos antecipados entram como pagamento da fatura.</li><li><b>Nubank cartão:</b> Fatura → Exportar fatura (CSV por e-mail).</li><li><b>Nubank conta:</b> Extrato → exportar → CSV ou OFX.</li>' +
        '<li><b>Outros bancos:</b> Extrato → Exportar → OFX (às vezes "Money"/"Quicken") ou CSV.</li></ul></div>' +
        (imps.length ? '<div class="card"><div class="card-h"><h2>Importações</h2></div>' + imps.map(function (im) {
          return '<div class="item"><div class="grow"><b>' + esc(im.file) + '</b><div class="txt">' + im.count + ' lançamentos · ' + new Date(im.at).toLocaleDateString('pt-BR') + '</div></div><button class="btn ghost" style="padding:8px 12px;font-size:12px" data-undo="' + im.id + '">Desfazer</button></div>';
        }).join('') + '</div>' : '');
      bindImportInputs(body);
      $$('[data-undo]', body).forEach(function (b) {
        b.onclick = function () {
          var im = state.imports.find(function (x) { return x.id === b.dataset.undo; });
          uiConfirm({ title: 'Desfazer importação?', text: 'Remove os ' + im.count + ' lançamentos de "' + im.file + '".', ok: 'Remover', danger: true }, function () {
            state.transactions = state.transactions.filter(function (t) { return t.batch !== im.id; });
            state.imports = state.imports.filter(function (x) { return x !== im; });
            state.accounts.forEach(function (a) { if (a.balance && a.balance.batch === im.id) a.balance = null; });
            save(); refreshPages(); toast('Importação desfeita');
          });
        };
      });
    });
  }

  function openBudgetPage() {
    openPage('Orçamento mensal', function (body) {
      body.innerHTML = '<div class="card"><p class="muted">Quanto você pretende gastar por mês. Aparece como uma barra no Início.</p>' +
        '<input type="text" inputmode="decimal" id="bIn" placeholder="Ex.: 3.000,00" value="' + (state.budget ? state.budget.toFixed(2).replace('.', ',') : '') + '">' +
        '<div class="row" style="margin-top:10px"><button class="btn" id="bSave" style="flex:1">Salvar</button>' + (state.budget ? '<button class="btn ghost" id="bDel">Remover</button>' : '') + '</div></div>';
      $('bSave').onclick = function () { var v = P.parseBRL($('bIn').value); state.budget = v > 0 ? v : 0; save(); closePage(); toast(state.budget ? 'Orçamento salvo' : 'Orçamento removido'); };
      if ($('bDel')) $('bDel').onclick = function () { state.budget = 0; save(); closePage(); toast('Orçamento removido'); };
    });
  }

  function stamp() { return new Date().toISOString().slice(0, 10); }
  function openDataPage() {
    openPage('Backup e exportação', function (body) {
      body.innerHTML = '<div class="card stack"><p class="muted" style="margin:0">Tudo fica salvo só neste celular. Faça backup de vez em quando.</p>' +
        '<button class="btn ghost" id="dCsv">Exportar planilha (CSV)</button><button class="btn ghost" id="dBak">Fazer backup</button>' +
        '<label class="btn ghost file">Restaurar backup<input type="file" id="dRes" accept=".json,application/json"></label></div>';
      $('dCsv').onclick = function () {
        var rows = [['Data', 'Tipo', 'Valor', 'Estabelecimento', 'Categoria', 'Pagamento', 'Origem']];
        state.transactions.slice().sort(function (a, b) { return a.date - b.date; }).forEach(function (t) {
          rows.push([new Date(t.date).toLocaleString('pt-BR'), t.type === 'income' ? 'Entrada' : t.type === 'saving' ? (t.dir < 0 ? 'Resgate da reserva' : 'Guardado na reserva') : 'Gasto', t.amount.toFixed(2).replace('.', ','), t.desc || '', t.category, payLabel(t), { auto: 'Notificação', import: 'Extrato' }[t.source] || 'Manual']);
        });
        var csv = rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
        if (!bridge.shareFile('gastos-' + stamp() + '.csv', csv, 'text/csv')) toast('Não foi possível exportar');
      };
      $('dBak').onclick = function () { if (!bridge.shareFile('backup-gastos-' + stamp() + '.json', JSON.stringify(state), 'application/json')) toast('Não foi possível exportar'); };
      $('dRes').onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            var data = JSON.parse(rd.result);
            if (!Array.isArray(data.transactions)) throw new Error('x');
            uiConfirm({ title: 'Restaurar backup?', text: 'Tem ' + data.transactions.length + ' lançamentos. Os dados atuais serão substituídos.', ok: 'Restaurar', danger: true }, function () {
              state = Object.assign(emptyState(), data); migrate(); save(); closePage(); render(); toast('Backup restaurado');
            });
          } catch (err) { toast('Arquivo de backup inválido'); }
        };
        rd.readAsText(f); e.target.value = '';
      };
    });
  }

  /* ================= Lançamento (painel) ================= */
  var editing = null, formType = 'expense', sheetCat = '', origCat = '', userPickedCat = false;
  function renderCatGrid() {
    var list = catsOf(formType);
    if (!list.some(function (c) { return c.name === sheetCat; })) { var f = fallbackCat(formType); sheetCat = f ? f.name : 'Outros'; }
    $('fCatGrid').innerHTML = list.map(function (c) {
      return '<button type="button" class="cat-opt' + (c.name === sheetCat ? ' on' : '') + '" data-c="' + esc(c.name) + '">' + ci(c.icon, c.color) + '<span>' + esc(c.name) + '</span></button>';
    }).join('') + '<button type="button" class="cat-opt" id="catQuickAdd"><span class="ci" style="background:var(--surface-3)"><svg class="ln" viewBox="0 0 24 24" style="width:20px;height:20px"><path d="M12 5v14M5 12h14"/></svg></span><span>Nova</span></button>';
    $$('.cat-opt[data-c]', $('fCatGrid')).forEach(function (b) {
      b.onclick = function () { sheetCat = b.dataset.c; userPickedCat = true; renderCatGrid(); updateRuleText(); bump($('fCatGrid').querySelector('.cat-opt.on .ci')); };
    });
    $('catQuickAdd').onclick = function () { openCatEditor(null, formType, function (c) { sheetCat = c.name; userPickedCat = true; renderCatGrid(); updateRuleText(); }); };
  }
  function updateRuleText() {
    var desc = $('fDesc').value.trim(), show = !!desc && sheetCat !== origCat;
    $('ruleWrap').style.display = show ? '' : 'none';
    if (show) $('ruleText').innerHTML = 'Sempre lançar <b>' + esc(desc) + '</b> em <b>' + esc(sheetCat) + '</b>';
  }
  function updatePayRow() {
    var sav = formType === 'saving';
    $('fPay').style.display = sav ? 'none' : '';
    $('fInst').style.display = /^card:/.test($('fPay').value) && formType === 'expense' && !(editing && editing.parcel) ? '' : 'none';
    $('resgWrap').style.display = sav ? '' : 'none';
    $('exclWrap').style.display = sav ? 'none' : '';
  }
  function setFormType(t) {
    formType = t;
    $$('#typeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === t); });
    if (!userPickedCat) { sheetCat = resolveCat(P.guessCategory($('fDesc').value, '', t, state.rules), t); origCat = sheetCat; }
    renderCatGrid(); updateRuleText(); updatePayRow();
  }
  function openTx(tx, prefill) {
    editing = tx || null; prefill = prefill || {};
    var t = tx || { type: prefill.type || 'expense', amount: prefill.amount || '', desc: prefill.desc || '', category: '', date: prefill.date || Date.now(), raw: prefill.raw || '' };
    $('fAmount').value = t.amount ? Number(t.amount).toFixed(2).replace('.', ',') : '';
    $('fDesc').value = t.desc || '';
    $('fDate').value = toInputDate(t.date);
    // Só no "Ensinar" mostramos o texto da notificação (é o que está sendo ensinado)
    $('fRaw').textContent = prefill.teach && t.raw ? t.raw : '';
    teaching = prefill.teach || null;
    $('teachWrap').style.display = teaching ? '' : 'none';
    if (teaching) { $('fTeach').checked = true; $('teachText').innerHTML = 'Lançar sempre assim as próximas notificações do <b>' + esc(teaching.app || 'app') + '</b>'; }
    $('delBtn').style.display = tx ? '' : 'none';
    $('fRule').checked = true;
    userPickedCat = !!tx;
    sheetCat = tx ? tx.category : resolveCat(P.guessCategory(t.desc, t.raw || '', t.type, state.rules), t.type);
    origCat = sheetCat; formType = t.type;
    $$('#typeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === t.type); });
    fillPay(tx ? payKey(tx) : (prefill.pay || (state.defaultAccount ? 'account:' + state.defaultAccount : 'none')));
    $('fInst').innerHTML = '<option value="1">À vista</option>' + Array.apply(null, Array(23)).map(function (_, i) { return '<option value="' + (i + 2) + '">' + (i + 2) + 'x</option>'; }).join('');
    $('fInst').value = String((tx && tx.installments) || 1);
    $('fExcl').checked = !!(tx && tx.excluded);
    $('fResg').checked = !!(tx && tx.type === 'saving' && tx.dir < 0);
    renderCatGrid(); updateRuleText(); updatePayRow();
    $('txForm').dataset.fromIgnored = prefill.fromIgnored || '';
    showSheet('sheetBg');
  }
  var teaching = null;
  function fillPay(sel) {
    $('fPay').innerHTML = payOptions(sel) + '<option value="none">Conta não definida</option><option value="__newAccount">+ Cadastrar conta…</option>';
    $('fPay').value = /^(card|account):/.test(sel) && $('fPay').querySelector('option[value="' + sel + '"]') ? sel : 'none';
    $('fPay').dataset.orig = $('fPay').value;
  }
  function closeTx() { hideSheet('sheetBg', function () { editing = null; }); }
  sheetClosers.sheetBg = closeTx;
  $('typeSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setFormType(b.dataset.type); });
  $('fPay').addEventListener('change', function () {
    if ($('fPay').value === '__newAccount') {
      var vApp = teaching ? P.voucherFor(teaching.pkg, teaching.app) : null;
      uiDialog({ title: 'Nova conta', text: 'Como quer chamar essa conta?', input: true, placeholder: 'Ex.: Nubank, iFood, Caju Alimentação',
        value: teaching && teaching.app ? teaching.app : '', ok: 'Cadastrar' }, function (name) {
        if (name) {
          var acc = { id: uid(), name: name, kind: vApp ? 'voucher' : 'bank', bankName: vApp || P.BANKS.filter(function (b) { return P.norm(name).indexOf(P.norm(b)) >= 0; })[0] || '',
            group: 'personal', color: vApp ? '#4FB89A' : '#F2A93B', pkg: teaching ? teaching.pkg : '', last4: '', balance: null };
          state.accounts.push(acc); if (!state.defaultAccount && acc.kind !== 'voucher') state.defaultAccount = acc.id; save();
          fillPay('account:' + acc.id); toast('Conta cadastrada. Toque nela no Início para informar o saldo');
        } else fillPay('none');
        updatePayRow();
      });
      return;
    }
    updatePayRow();
  });
  $('fDesc').addEventListener('input', function () {
    if (!userPickedCat) { sheetCat = resolveCat(P.guessCategory($('fDesc').value, '', formType, state.rules), formType); origCat = sheetCat; renderCatGrid(); }
    updateRuleText();
  });
  var forceTwin = false;
  $('txForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var skipTwin = forceTwin; forceTwin = false;
    var amount = P.parseBRL($('fAmount').value.replace(/R\$\s?/, ''));
    if (!(amount > 0)) { toast('Informe um valor válido'); return; }
    var data = { type: formType, amount: Math.round(amount * 100) / 100, desc: $('fDesc').value.trim(), category: sheetCat, date: fromInputDate($('fDate').value, editing ? editing.date : null), excluded: $('fExcl').checked };
    if (!data.excluded) { delete data.excluded; if (editing) delete editing.excluded; }
    if (formType === 'saving') { data.dir = $('fResg').checked ? -1 : 1; delete data.excluded; }
    else if (editing) delete editing.dir;
    var learn = $('ruleWrap').style.display !== 'none' && $('fRule').checked && data.desc;
    var pay = formType === 'saving' ? 'account' : $('fPay').value, isCard = /^card:/.test(pay);
    var inst = isCard && formType === 'expense' ? +$('fInst').value || 1 : 1, msg;
    if (editing) {
      var oldPay = payKey(editing);
      Object.assign(editing, data);
      if ($('fPay').value !== $('fPay').dataset.orig || (isCard && pay === oldPay)) {
        Pay.setPay(editing, pay);
        if (pay !== oldPay) { delete editing.voucherApp; delete editing.invoiceKey; }
        if (isCard && !editing.parcel) editing.installments = inst;
        if (!isCard) delete editing.installments;
      }
      if (editing.installments <= 1) delete editing.installments;
      msg = 'Lançamento atualizado';
    } else {
      data.id = uid(); data.source = 'manual';
      Pay.setPay(data, pay);
      if (isCard && inst > 1) data.installments = inst;
      var fromIg = $('txForm').dataset.fromIgnored;
      if (fromIg) {
        var ig = state.ignored.find(function (x) { return x.id === fromIg; });
        if (ig) {
          data.fromNotif = true; data.pkg = ig.pkg; data.nid = ig.id;
          // A mesma compra já entrou por outra notificação (ex.: carteira digital)?
          var twin = Pay.findTwin(Object.assign({}, data, { date: ig.time || data.date, source: 'auto' }), state.transactions);
          if (twin && !skipTwin) {
            uiConfirm({ title: 'Essa compra já foi lançada?', text: 'Parece a mesma de ' + (twin.desc || twin.category) + ' · ' + money(twin.amount) + '.', ok: 'Lançar mesmo assim' }, function () {
              forceTwin = true; $('txForm').dispatchEvent(new Event('submit', { cancelable: true }));
            });
            return;
          }
        }
        state.ignored = state.ignored.filter(function (x) { return x.id !== fromIg; });
      }
      state.transactions.push(data);
      msg = 'Lançamento adicionado';
      cursor = new Date(data.date); cursor.setDate(1);
      // Ensinar: as próximas notificações desse app entram sozinhas desse jeito
      if (teaching && $('fTeach').checked) {
        state.appRules[teaching.pkg] = { type: formType, pay: pay, app: teaching.app || teaching.pkg };
        var again = state.ignored.filter(function (x) { return x.pkg === teaching.pkg; });
        state.ignored = state.ignored.filter(function (x) { return x.pkg !== teaching.pkg; });
        var got = 0;
        again.forEach(function (x) { if (ingest(x) === 'added') got++; });
        msg = 'Aprendido: ' + (teaching.app || 'app') + ' → ' + (formType === 'income' ? 'entrada' : formType === 'saving' ? 'guardado' : 'gasto') + ' · ' + (payLabel(data) || 'Conta') + (got ? ' (+' + got + ')' : '');
      }
    }
    if (learn) {
      var key = data.type + ':' + P.merchantKey(data.desc), n = 0;
      state.rules[key] = data.category; state.ruleLabels[key] = data.desc;
      state.transactions.forEach(function (t) { if (t.type === data.type && P.merchantKey(t.desc) === P.merchantKey(data.desc) && t.category !== data.category) { t.category = data.category; n++; } });
      msg = 'Aprendido: ' + data.desc + ' → ' + data.category + (n ? ' (+' + n + ')' : '');
    }
    save();
    hideSheet('sheetBg', function () { editing = null; render(); refreshPages(); toast(msg); });
  });
  $('delBtn').addEventListener('click', function () {
    if (!editing) return;
    uiConfirm({ title: 'Excluir este lançamento?', ok: 'Excluir', danger: true }, function () {
      var id = editing.id;
      state.transactions = state.transactions.filter(function (t) { return t.id !== id; });
      save(); hideSheet('sheetBg', function () { editing = null; render(); toast('Lançamento excluído'); });
    });
  });
  $('addBtn').onclick = function () { openTx(null); };
  /** Ajusta o saldo de uma conta (o app passa a somar/subtrair os próximos lançamentos). */
  function askBalance(a) {
    var cur = Pay.accountBalance(a, state.transactions);
    uiDialog({ title: 'Saldo de ' + a.name, text: 'Quanto tem agora nessa conta? O app soma e desconta os próximos lançamentos a partir daqui.',
      input: true, money: true, allowNeg: a.kind !== 'voucher', value: a.balance ? cur : undefined, ok: 'Salvar' }, function (v) {
      if (v == null) return;
      var now = Date.now(), diff = a.balance ? Math.round((v - cur) * 100) / 100 : 0;
      a.balance = { value: v, date: now };
      state.gaps = state.gaps.filter(function (g) { return g.account !== a.id; });
      save(); render(); refreshPages();
      if (Math.abs(diff) < 1) { toast('Saldo de ' + a.name + ' atualizado'); return; }
      // Diferença entre o que o app calculou e o saldo real: algo que o banco não avisou (ex.: Pix enviado)
      uiDialog({ title: diff < 0 ? 'Saíram ' + money(-diff) + ' que o app não viu' : 'Entraram ' + money(diff) + ' que o app não viu',
        text: 'O app calculava ' + money(cur) + ' em ' + a.name + '. Pode ser um Pix ou compra que o banco não avisou. Quer lançar a diferença?',
        ok: diff < 0 ? 'Lançar gasto' : 'Lançar entrada', cancel: 'Só ajustar' }, function (r) {
        if (r) launchGap(a, diff, now); else toast('Saldo de ' + a.name + ' atualizado');
      });
    });
  }
  $('reserveBtn').onclick = function () {
    uiDialog({ title: 'Reserva de emergência', text: 'Quanto tem na reserva hoje, com os rendimentos? O app soma as próximas aplicações e resgates.',
      input: true, money: true, value: reserveTotal(), ok: 'Salvar' }, function (n) {
      if (n == null) return;
      state.reserveBase = { value: n, date: Date.now() };
      save(); render(); toast('Reserva atualizada');
    });
  };

  /* ================= Importação de extrato ================= */
  var pendingImport = null;
  function bindImportInputs(scope) {
    $$('.importInput', scope).forEach(function (inp) {
      inp.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          var bytes = new Uint8Array(rd.result);
          // Fatura em PDF (ex.: Inter só deixa baixar a fatura do cartão em PDF)
          if (/\.pdf$/i.test(f.name) || String.fromCharCode.apply(null, bytes.subarray(0, 5)) === '%PDF-') {
            toast('Lendo o PDF…');
            window.GastosPdf.extract(bytes).then(function (items) {
              if (!items.length) throw new Error('Esse PDF não tem texto (parece uma imagem). Baixe a fatura direto do app do banco.');
              startImport(I.parseInvoiceLines(window.GastosPdf.lines(items)), f.name);
            }).catch(function (err) { toast(err.message || 'Não consegui ler esse PDF'); });
            return;
          }
          try { startImport(I.parseFile(I.decode(rd.result), f.name), f.name); }
          catch (err) { toast(err.message || 'Não consegui ler esse arquivo'); }
        };
        rd.onerror = function () { toast('Não consegui abrir o arquivo'); };
        rd.readAsArrayBuffer(f);
        e.target.value = '';
      };
    });
  }
  function startImport(parsed, file) {
          try {
            pendingImport = { parsed: parsed, file: file };
            $('impInvert').checked = false; $('impSkipBills').checked = true;
            var guess = '', pb0 = pendingImport.parsed.bank;
            if (pendingImport.parsed.kind === 'card' && state.cards.length) {
              var byBank = state.cards.filter(function (c) { return pb0 && P.norm(pb0).indexOf(P.norm(c.bank)) >= 0; });
              guess = 'card:' + (byBank[0] || state.cards[0]).id;
            } else if (moneyAccounts().length) {
              var acc0 = Pay.matchAccount(state.accounts, { bank: pb0 || '' }, 'money') || accById(state.defaultAccount) || moneyAccounts()[0];
              guess = 'account:' + acc0.id;
            }
            fillImpCard(guess); renderImportPreview(); showSheet('importBg');
          } catch (err) { toast(err.message || 'Não consegui ler esse arquivo'); }
  }
  function fillImpCard(selected) {
    $('impCard').innerHTML = '<option value="">De qual conta é o arquivo?</option>' +
      state.accounts.map(function (a) { return '<option value="account:' + a.id + '">Extrato da conta ' + esc(a.name) + '</option>'; }).join('') +
      state.cards.map(function (c) { return '<option value="card:' + c.id + '">Fatura do cartão ' + esc(c.name) + '</option>'; }).join('') +
      '<option value="__newAcc">+ Cadastrar conta…</option><option value="__new">+ Cadastrar cartão…</option>';
    $('impCard').value = selected || '';
  }
  $('impCard').addEventListener('change', function () {
    if ($('impCard').value === '__new') { $('impCard').value = ''; openCardSheet(null, function (c) { fillImpCard('card:' + c.id); renderImportPreview(); }); return; }
    if ($('impCard').value === '__newAcc') {
      uiDialog({ title: 'Nova conta', text: 'De qual conta é este extrato?', input: true, placeholder: 'Ex.: Inter, Nubank', value: pendingImport.parsed.bank || '', ok: 'Cadastrar' }, function (nm) {
        if (nm) {
          var na = { id: uid(), name: nm, kind: 'bank', bankName: P.BANKS.filter(function (b) { return P.norm(nm).indexOf(P.norm(b)) >= 0; })[0] || '', group: 'personal', color: CARD_COLORS[state.accounts.length % CARD_COLORS.length], pkg: '', last4: '', balance: null };
          state.accounts.push(na); if (!state.defaultAccount) state.defaultAccount = na.id; save();
          fillImpCard('account:' + na.id);
        } else $('impCard').value = '';
        renderImportPreview();
      });
      return;
    }
    renderImportPreview();
  });
  function computeImport() {
    var res = I.toTransactions(pendingImport.parsed, { invert: $('impInvert').checked, skipBills: $('impSkipBills').checked, rules: state.rules });
    var ids = {}; state.transactions.forEach(function (t) { if (t.importId) ids[t.importId] = true; });
    var sel = $('impCard').value || '';
    var card = /^card:/.test(sel) ? cardById(sel.slice(5)) : null, impAcc = /^account:/.test(sel) ? accById(sel.slice(8)) : null;
    res.transactions.forEach(function (t) { t.category = resolveCat(t.category, t.type); if (impAcc && !t.card) t.account = impAcc.id; });
    if (card) {
      var stmtKey = null;
      if (pendingImport.parsed.kind === 'card') {
        var maxD = 0;
        res.transactions.forEach(function (t) { if (!t.parcel || t.parcel.k === 1) maxD = Math.max(maxD, t.date); });
        if (!maxD) res.transactions.forEach(function (t) { maxD = Math.max(maxD, t.date); });
        stmtKey = C.invoiceKeyFor(card, maxD);
        var pdue = pendingImport.parsed.due;
        if (pdue) [-1, 0, 1, 2].some(function (d) { var k = C.addMonths(stmtKey, d); if (sameDay(C.dueDate(card, k), pdue)) { stmtKey = k; return true; } return false; });
      }
      res.transactions.forEach(function (t) { t.card = card.id; t.credit = true; t.bank = card.name; if (stmtKey) t.invoiceKey = stmtKey; });
    }
    var used = {}, fresh = [], dups = 0;
    res.transactions.forEach(function (t) {
      if (ids[t.importId]) { dups++; return; }
      if (t.parcel) {
        var whole = state.transactions.find(function (x) {
          return x.type === t.type && (x.installments || 1) === t.parcel.n && (!card || !x.card || x.card === card.id) && Math.abs(x.amount - t.amount * t.parcel.n) <= 0.02 * t.parcel.n + 0.01;
        });
        if (whole) { dups++; return; }
      }
      var match = state.transactions.find(function (x) { return !used[x.id] && !x.importId && x.type === t.type && Math.abs(x.amount - t.amount) < 0.005 && sameDay(x.date, t.date); });
      if (match) { used[match.id] = true; dups++; return; }
      fresh.push(t);
    });
    // Pagamentos/antecipações da fatura em PDF: pagamento de fatura (fora dos gastos), não compra
    var pays = [], pp = pendingImport.parsed.payments || [];
    if (card && pp.length) {
      var adv = I.advanceFlags(pp, (pendingImport.parsed.summary || {}).advanced);
      pp.forEach(function (p, i) {
        var id = 'pdfpay:' + p.date + ':' + p.amount;
        if (ids[id]) return;
        var same = state.transactions.find(function (x) { return x.billPay && Math.abs(x.amount - p.amount) < 0.005 && sameDay(x.date, p.date); });
        if (same) return;
        var key = stmtKey && adv[i] != null ? (adv[i] ? stmtKey : C.addMonths(stmtKey, -1)) : C.payKeyFor(card, p.date);
        var bp = { type: 'expense', amount: p.amount, desc: 'Pagamento da fatura', category: resolveCat('Pix/Transferência', 'expense'), date: p.date,
          billPay: { card: card.id, key: key }, source: 'import', importId: id, bank: card.name };
        if (card.account) bp.account = card.account;
        pays.push(bp);
      });
    }
    return { fresh: fresh.concat(pays), pays: pays, dups: dups, skipped: res.skipped, cancelled: res.cancelled || 0 };
  }
  function renderImportPreview() {
    var c = computeImport(), p = pendingImport.parsed, out = 0, inc = 0, nOut = 0, nIn = 0;
    var nSav = 0;
    c.fresh.forEach(function (t) { if (t.billPay) return; if (t.type === 'saving') nSav++; else if (t.type === 'expense') { out += t.amount; nOut++; } else { inc += t.amount; nIn++; } });
    var chk = p.format === 'PDF' ? I.checkInvoice(p) : null;
    var sample = c.fresh.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 30).map(function (t) { return txRow(Object.assign({}, t, { id: '' })); }).join('');
    $('importPreview').innerHTML = '<p class="muted" style="text-align:center;margin:0">' + esc(pendingImport.file) + ' · ' + p.format + (p.kind === 'card' ? ' · parece fatura de cartão' : '') + '</p>' +
      '<div class="imp-stats"><div><small>Gastos novos</small><b class="out">' + nOut + ' · ' + money(out) + '</b></div><div><small>Entradas novas</small><b class="in">' + nIn + ' · ' + money(inc) + '</b></div>' +
      '<div><small>Já existiam</small><b>' + c.dups + '</b></div><div><small>Ignorados</small><b>' + (c.skipped + c.cancelled) + '</b></div></div>' +
      (nSav ? '<p class="muted" style="margin:0">' + nSav + ' aplicação(ões)/resgate(s) na reserva: líquido <b style="color:var(--ink)">' + money(savedIn(c.fresh)) + '</b></p>' : '') +
      (c.cancelled ? '<p class="muted" style="margin:0">' + c.cancelled / 2 + ' Pix devolvido(s) anulado(s) com o lançamento original.</p>' : '') +
      (chk && chk.ok === true ? '<div class="result ok">Conferido com a fatura: compras somam ' + money(chk.sum) + ', igual ao impresso.</div>' : '') +
      (chk && chk.ok === false ? '<div class="result bad">A soma lida (' + money(chk.sum) + ') não bate com a fatura (' + money(chk.expected) + '). Confira os lançamentos depois de importar.</div>' : '') +
      (c.pays.length ? '<p class="muted" style="margin:0">' + c.pays.length + ' pagamento(s) da fatura (' + money(sumOf(c.pays)) + ') entram como pagamento, fora dos gastos.</p>' : '') +
      (p.format === 'PDF' && !/^card:/.test($('impCard').value) ? '<div class="result bad">Escolha o cartão desta fatura acima.</div>' : '') +
      (p.balance && /^account:/.test($('impCard').value) ? '<p class="muted" style="margin:0">Saldo da conta em ' + dm(new Date(p.balance.date)) + ': <b style="color:var(--ink)">' + money(p.balance.value) + '</b></p>' : '') +
      (sample ? '<div class="imp-list">' + sample + '</div>' : '<div class="empty">Nada novo para importar.</div>');
    $('impConfirm').textContent = c.fresh.length ? 'Importar ' + c.fresh.length : 'Fechar';
  }
  function closeImport() { hideSheet('importBg', function () { pendingImport = null; }); }
  sheetClosers.importBg = closeImport;
  $('impInvert').onchange = renderImportPreview;
  $('impSkipBills').onchange = renderImportPreview;
  $('impCancel').onclick = closeImport;
  $('impConfirm').onclick = function () {
    if (!pendingImport) return;
    var c = computeImport();
    var pb = pendingImport.parsed.balance;
    var batch = uid(), latest = 0;
    var tgt = /^account:/.test($('impCard').value) ? accById($('impCard').value.slice(8)) : null;
    if (pb && tgt && (!tgt.balance || endOfDay(pb.date) >= tgt.balance.date)) {
      tgt.balance = { value: pb.value, date: endOfDay(pb.date), batch: batch };
      save();
    }
    if (!c.fresh.length) { render(); closeImport(); return; }
    c.fresh.forEach(function (t) { t.id = uid(); t.batch = batch; if (!t.billPay) markTransfer(t); state.transactions.push(t); latest = Math.max(latest, t.date); });
    // Fatura em PDF: guarda no cartão os finais que tiveram compras (cartão virtual e físico têm finais diferentes)
    var impC = /^card:/.test($('impCard').value) ? cardById($('impCard').value.slice(5)) : null;
    if (impC && pendingImport.parsed.rows) {
      var fins = String(impC.last4 || '').split(/[^d]+/).filter(Boolean);
      pendingImport.parsed.rows.forEach(function (r) { if (r.last4 && fins.indexOf(r.last4) < 0) fins.push(r.last4); });
      impC.last4 = fins.join(', ');
    }
    state.imports.push({ id: batch, file: pendingImport.file, at: Date.now(), count: c.fresh.length });
    save();
    var n = c.fresh.length;
    hideSheet('importBg', function () {
      pendingImport = null;
      while (pageStack.length) closePage();
      cursor = new Date(latest); cursor.setDate(1);
      go('home', { force: true });
      toast(n + ' lançamentos importados');
    });
  };
  bindImportInputs(document);

  /* ================= Voltar (botão do Android) ================= */
  document.addEventListener('pointerdown', function (e) { if (!e.target.closest('.donut, .daily')) hideTip(); });
  window.handleBack = function () {
    if (dlg) { closeDialog(null); return true; }
    if (accMenuOpen) { toggleAccMenu(false); return true; }
    var order = ['catBg', 'cardBg', 'importBg', 'sheetBg', 'detBg'];
    for (var i = 0; i < order.length; i++) if ($(order[i]).classList.contains('open')) { sheetClosers[order[i]](); return true; }
    if (pageStack.length) { closePage(); return true; }
    while (navHistory.length && navHistory[navHistory.length - 1] === view) navHistory.pop();
    if (navHistory.length) { go(navHistory.pop(), { back: true }); return true; }
    if (view !== 'home') { go('home', { back: true }); return true; }
    return true; // no Início, voltar não faz nada
  };

  /* ================= Eventos do Android ================= */
  /**
   * Virada do mês: se o usuário estava no mês atual, acompanha o mês novo. Se estava olhando um mês antigo
   * de propósito, não mexe.
   */
  var seenMonth = new Date(); seenMonth.setDate(1); seenMonth.setHours(0, 0, 0, 0);
  function checkMonthRoll() {
    var now = new Date();
    if (sameMonth(now, seenMonth)) return false;
    var follow = sameMonth(cursor, seenMonth);
    seenMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    if (follow) { cursor = new Date(seenMonth); return true; }
    return false;
  }
  setInterval(function () { if (!document.hidden && checkMonthRoll()) render(); }, 60000);
  window.onNativeEvent = function (type) {
    checkMonthRoll();
    var n = processPending();
    if (newAccounts.length) { toast('Conta ' + newAccounts.join(', ') + ' criada. Informe o saldo em Ajustes → Contas'); newAccounts = []; }
    else if (n && type === 'new') toast(n === 1 ? 'Novo lançamento registrado' : n + ' novos lançamentos');
    render();
    if (pageStack.length) refreshPages();
    if (type === 'resume') checkUpdate(false);
  };

  /* ================= Atualização do app ================= */
  function versionNum(v) { return String(v || '').split('.').map(function (x) { return +x || 0; }).reduce(function (a, b) { return a * 1000 + b; }, 0); }
  function updateAvailable() { var u = state.updateInfo; return !!(u && u.version && versionNum(u.version) > versionNum(bridge.appVersion())); }
  var checking = false;
  /** Pergunta ao site qual é a versão mais nova (só lê version.json; nenhum dado seu sai do celular). */
  function checkUpdate(manual) {
    if (!native || !bridge.checkUpdate || checking) { if (manual && !native) toast('Disponível só no app Android'); return; }
    var last = state.updateInfo && state.updateInfo.checkedAt || 0;
    if (!manual && Date.now() - last < 6 * 3600000) { markUpdateBadge(); return; }
    checking = true;
    bridge.checkUpdate();
    if (manual) toast('Procurando atualização…');
  }
  window.onUpdateInfo = function (json) {
    checking = false;
    var info = null;
    try { info = JSON.parse(json); } catch (e) { info = null; }
    var manualPage = pageStack.length && pageStack[pageStack.length - 1].el.querySelector('#updBox');
    if (!info || !info.version) { if (manualPage) toast('Sem internet ou site fora do ar. Tente de novo.'); return; }
    state.updateInfo = { version: info.version, file: info.file, size: info.size, date: info.date, checkedAt: Date.now() };
    save();
    markUpdateBadge();
    if (manualPage) { refreshPages(); toast(updateAvailable() ? 'Versão ' + info.version + ' disponível' : 'Você já está na versão mais nova'); }
    else if (updateAvailable()) toast('Atualização ' + info.version + ' disponível em Ajustes');
    if (view === 'settings') renderSettings();
  };
  function markUpdateBadge() { var t = document.querySelector('.tab[data-go=settings]'); if (t) t.classList.toggle('has-update', updateAvailable()); }
  function openUpdatePage() {
    openPage('Atualizar o app', function (body) {
      var cur = bridge.appVersion(), u = state.updateInfo, avail = updateAvailable();
      body.innerHTML = '<div class="card" id="updBox">' +
        '<div class="det-rows"><div><span>Sua versão</span><b>' + esc(cur) + '</b></div>' +
        '<div><span>Mais nova no site</span><b>' + (u && u.version ? esc(u.version) + (u.date ? ' <span class="muted-s">(' + esc(u.date) + ')</span>' : '') : '—') + '</b></div></div>' +
        (avail ? '<button class="btn block" id="updGet" style="margin-top:12px">Baixar versão ' + esc(u.version) + (u.size ? ' (' + (u.size / 1048576).toFixed(1).replace('.', ',') + ' MB)' : '') + '</button>' +
          '<p class="muted" style="margin:10px 0 0">O navegador baixa o arquivo. Abra e toque em <b>Atualizar</b>/<b>Instalar</b>: seus dados continuam. Se o Play Protect bloquear, desligue a verificação só durante a instalação.</p>'
          : '<p class="muted" style="margin:12px 0 0">' + (u && u.version ? 'Você já está na versão mais nova.' : 'Toque para procurar a versão mais nova.') + '</p>') +
        '<button class="btn ghost block" id="updCheck" style="margin-top:10px">Procurar atualização</button></div>';
      $('updCheck').onclick = function () { checkUpdate(true); };
      if ($('updGet')) $('updGet').onclick = function () { bridge.openDownload(u.file || ('controle-gastos-' + u.version + '.apk')); };
    });
  }

  /* ================= Dados de exemplo (só no navegador) ================= */
  function seedDemo() {
    localStorage.setItem('cg-demo6', '1');
    var now = new Date(), y = now.getFullYear(), m = now.getMonth();
    function at(dOff, h) { return new Date(y, m, Math.max(1, now.getDate() - dOff), h || 12).getTime(); }
    [
      ['com.nu.production', 'Compra de R$ 32,90 APROVADA em PADARIA BELLA VISTA.', 0, 8],
      ['br.com.intermedium', 'Compra de R$ 89,90 aprovada em IFOOD *RESTAURANTE.', 1, 20],
      ['com.c6bank.app', 'Compra aprovada de R$ 18,40 em UBER *TRIP.', 1, 9],
      ['com.c6bank.app', 'Compra aprovada de R$ 24,10 em UBER *TRIP.', 3, 18],
      ['com.itau', 'Compra aprovada de R$ 210,35 em POSTO SHELL.', 2, 17],
      ['br.com.bb.android', 'Pix recebido: R$ 3.200,00 de EMPRESA EXEMPLO LTDA', 5, 9],
      ['com.nu.production', 'Compra de R$ 412,77 APROVADA em SUPERMERCADO BOM PRECO.', 4, 11],
      ['com.nu.production', 'Compra de R$ 39,90 APROVADA em NETFLIX.COM.', 6, 3],
      ['com.picpay', 'Você enviou um Pix de R$ 60,00 para Ana Souza.', 7, 14],
      ['com.mercadopago.wallet', 'Pagamento de R$ 47,50 aprovado em DROGASIL', 8, 10],
      ['com.bradesco', 'Pagamento de R$ 180,35 realizado para ENEL DISTRIBUICAO.', 11, 9],
      ['com.nu.production', 'Compra de R$ 58,00 APROVADA em CINEMARK.', 12, 21],
      ['com.nu.production', 'Compra parcelada de R$ 1.199,00 em 6x APROVADA em MAGAZINE LUIZA para o cartão com final 1234.', 6, 19]
    ].forEach(function (x) {
      var r = P.parseNotification({ pkg: x[0], app: x[0], title: '', text: x[1], time: at(x[2], x[3]) });
      if (r.ok) { r.tx.id = uid(); r.tx.category = resolveCat(r.tx.category, r.tx.type); state.transactions.push(r.tx); }
    });
    [2, 1, 0].forEach(function (back) {
      var r = P.parseNotification({ pkg: 'com.nu.production', app: 'Nubank', title: '', time: new Date(y, m - back, 15, 9).getTime(),
        text: 'Compra de R$ 110,00 APROVADA em CLAUDE.AI SUBSCRIPTION para o cartão com final 1234.' });
      if (r.ok) { r.tx.id = uid(); r.tx.category = resolveCat(r.tx.category, r.tx.type); state.transactions.push(r.tx); }
    });
    [[1, 15, 200, 1], [0, 17, 200, 1]].forEach(function (s) {
      state.transactions.push({ id: uid(), type: 'saving', dir: s[3], amount: s[2], desc: 'Meu Porquinho', category: 'Reserva de emergência',
        date: new Date(y, m - s[0], s[1], 10).getTime(), source: 'manual' });
    });

    state.cards = [{ id: 'demo-nu', name: 'Nubank', bank: 'Nubank', last4: '1234', limit: 6000, closeDay: 3, dueDay: 10, color: '#7C3AED', paid: {} }];
    state.transactions.forEach(linkCard);
    state.accounts = [
      { id: 'demo-inter', name: 'Inter', kind: 'bank', bankName: 'Inter', group: 'personal', color: '#F2A93B', pkg: '', last4: '', balance: { value: 73.53, date: Date.now() - 86400000 } },
      { id: 'demo-nu', name: 'Nubank', kind: 'bank', bankName: 'Nubank', group: 'personal', color: '#7C3AED', pkg: '', last4: '', balance: { value: 412.10, date: Date.now() - 86400000 } },
      { id: 'demo-caju', name: 'Caju Alimentação', kind: 'voucher', bankName: 'Caju', group: 'personal', color: '#4FB89A', pkg: '', last4: '7788', rechargeDay: 1, balance: { value: 0.34, date: Date.now() - 3600000 } }
    ];
    state.defaultAccount = 'demo-inter';
    state.cards.forEach(function (c) { c.account = 'demo-nu'; });
    state.transactions.forEach(function (t) { if (!t.card && !t.account && t.type !== 'saving') Pay.resolvePayment(t, state); if (t.type === 'saving') t.account = 'demo-inter'; });
    state.ignored = [{ id: 'demo-ig1', pkg: 'br.com.pluxee.app', app: 'Pluxee', title: 'Compra realizada', text: 'Você usou R$ 27,50 no RESTAURANTE SABOR com seu cartão Pluxee Refeição', time: Date.now() - 7200000, reason: 'app não é um banco conhecido', unknownApp: true }];
    state.budget = 2500;
    save();
  }

  /* ================= Comprovante compartilhado e atalho "Lançar gasto" ================= */
  function openAdd(prefill) {
    if (dlg) closeDialog(null, true);
    if (accMenuOpen) toggleAccMenu(false);
    var open = ['catBg', 'cardBg', 'importBg', 'sheetBg', 'detBg'].filter(function (id) { return $(id).classList.contains('open'); });
    var go = function () { openTx(null, prefill); };
    if (!open.length) { go(); return; }
    var n = open.length;
    open.forEach(function (id) { hideSheet(id, function () { if (--n === 0) go(); }); });
  }
  /** Conta de onde saiu o dinheiro do comprovante: pelo app que compartilhou ou pelo banco escrito nele. */
  function receiptPay(r, pkg) {
    var a = Pay.matchAccount(state.accounts, { pkg: pkg, bank: r.bank }, 'money');
    if (!a && !r.bank) { var h = homeAcc(); if (h && h.kind !== 'voucher') a = h; }
    if (!a && !r.bank && state.defaultAccount) a = accById(state.defaultAccount);
    return a ? 'account:' + a.id : 'none';
  }
  function handleReceipt(o) {
    // PDF compartilhado: se for fatura de cartão, importa cada compra (não um gasto só com o total)
    if (o.pdf && !o.notInvoice) {
      var bin = atob(o.pdf), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      window.GastosPdf.extract(bytes).then(function (items) {
        var inv = I.parseInvoiceLines(window.GastosPdf.lines(items));
        // Comprovante com uma linha parecida não conta: fatura tem cartão ou mais de uma compra
        if (!inv.finals.length && inv.rows.length + inv.payments.length < 2) throw new Error('não é fatura');
        toast('Fatura lida: confira e importe');
        startImport(inv, 'fatura.pdf');
      }).catch(function () { o.notInvoice = true; handleReceipt(o); });
      return;
    }
    var r = RC.parseReceipt(o.text || '', o.pkg || '');
    if (!r.ok) { toast(r.reason + '. Preencha o lançamento.'); openAdd({}); return; }
    var prefill = { type: r.type, amount: r.amount, desc: r.desc, date: r.date, pay: receiptPay(r, o.pkg), raw: (r.pix ? 'pix ' : '') + (r.type === 'income' ? 'recebido de ' : 'enviado para ') + r.desc };
    // Já lançado (pela notificação ou pelo extrato)?
    var dup = state.transactions.filter(function (t) {
      return t.type === r.type && Math.abs(t.amount - r.amount) < 0.005 && Math.abs(t.date - r.date) < 36 * 3600000;
    })[0];
    var go = function () { openAdd(prefill); setTimeout(function () { toast('Comprovante lido. Confira e toque em Salvar.'); }, 400); };
    if (dup) {
      uiDialog({ title: 'Esse já foi lançado?', text: 'Já existe ' + (dup.desc || dup.category) + ' · ' + money(dup.amount) + ' em ' + dm(new Date(dup.date)) + '.',
        ok: 'Lançar mesmo assim', cancel: 'Não lançar' }, function (ok) { if (ok) go(); });
    } else go();
  }
  function handleAppIntent() {
    var s = bridge.takeIntent ? bridge.takeIntent() : '';
    if (!s) return;
    var o; try { o = JSON.parse(s); } catch (e) { return; }
    if (o.kind === 'add') openAdd({});
    else if (o.kind === 'receipt') handleReceipt(o);
  }
  window.onAppIntent = function () { setTimeout(handleAppIntent, 60); };
  window.onReceiptReading = function () { toast('Lendo o comprovante…'); };

  // Só no navegador (demonstração/testes): permite simular notificações chegando
  if (!native) window.__cg = { ingest: function (n) { var r = ingest(n); save(); render(); return r; }, state: function () { return state; }, receipt: function (text, pkg, pdf) { handleReceipt({ text: text, pkg: pkg || '', pdf: pdf }); } };
  processPending();
  if (newAccounts.length) { setTimeout(function () { toast('Conta ' + newAccounts.join(', ') + ' criada. Informe o saldo em Ajustes → Contas'); newAccounts = []; }, 800); }
  render();
  setTimeout(function () { checkUpdate(false); }, 2000);
  setTimeout(handleAppIntent, 300); // aberto por um comprovante compartilhado ou pelo atalho
  if (state.promoRemoved != null) {
    var nPromo = state.promoRemoved; delete state.promoRemoved; save();
    if (nPromo) setTimeout(function () { toast(nPromo === 1 ? 'Apaguei 1 lançamento que era aviso do banco (não era gasto)' : 'Apaguei ' + nPromo + ' lançamentos que eram avisos do banco (não eram gastos)'); }, 1200);
  }
  requestAnimationFrame(function () { moveInd(); stagger($('view-home')); });
})();
