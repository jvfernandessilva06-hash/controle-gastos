(function () {
  'use strict';
  var P = window.GastosParser, I = window.GastosImporter, C = window.GastosCards, IC = window.GastosIcons;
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
    ['income', 'Rendimentos', '#A855F7', 'chart'], ['income', 'Outros', '#6E655D', 'dots'],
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
    ['imports', 'cards', 'ignored', 'acceptedApps', 'transactions'].forEach(function (k) { if (!state[k]) state[k] = []; });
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
      if (d[0] === 'saving' && !state.categories.some(function (c) { return c.type === 'saving'; })) {
        state.categories.push({ id: uid(), type: d[0], name: d[1], color: d[2], icon: d[3], key: d[1] });
      }
    });
    state.transactions.forEach(function (t) {
      if (!catOf(t.category, t.type, true)) state.categories.push({ id: uid(), type: t.type, name: t.category, color: '#6E655D', icon: 'dots' });
    });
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
  if (!native && !state.transactions.length && !localStorage.getItem('cg-demo4')) seedDemo();

  function save() { bridge.saveData(JSON.stringify(state)); }
  function cardById(id) { return state.cards.find(function (c) { return c.id === id; }); }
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
  function monthTx() { return state.transactions.filter(function (t) { return sameMonth(t.date, cursor); }); }
  /** Só o que conta nos totais (o usuário pode marcar um lançamento como "não contar"). */
  function counted(txs) { return txs.filter(function (t) { return !t.excluded && t.type !== 'saving'; }); }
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
  /** Saldo em conta: último saldo do extrato + o que entrou/saiu da conta depois dele (cartão de crédito não mexe na conta). */
  function accountBalance() {
    if (!state.balance) return null;
    var end = new Date(state.balance.date); end.setHours(23, 59, 59, 999);
    var v = state.balance.value;
    state.transactions.forEach(function (t) {
      if (t.card || t.credit || t.date <= end.getTime()) return;
      if (t.type === 'saving') v -= (t.dir || 1) * t.amount; // guardar tira da conta, resgatar devolve
      else v += t.type === 'income' ? t.amount : -t.amount;
    });
    return Math.round(v * 100) / 100;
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
  function processPending() {
    var items;
    try { items = JSON.parse(bridge.takePending() || '[]'); } catch (e) { items = []; }
    if (!items.length) return 0;
    var added = 0;
    items.forEach(function (n) {
      if (state.transactions.some(function (t) { return t.nid === n.id; })) return;
      if (state.ignored.some(function (x) { return x.id === n.id; })) return;
      var r = P.parseNotification(n, { acceptedApps: state.acceptedApps, rules: state.rules });
      if (!r.ok) {
        if (r.unknownApp && !/compra|pix|pagamento|transfer|debito|credito|recebe/.test(P.norm(n.title + ' ' + n.text))) return;
        state.ignored.unshift({ id: n.id, pkg: n.pkg, app: n.app, title: n.title, text: n.text, time: n.time, reason: r.reason, unknownApp: !!r.unknownApp });
        return;
      }
      if (isDuplicate(r.tx)) return;
      r.tx.id = uid(); r.tx.nid = n.id; r.tx.pkg = n.pkg;
      r.tx.category = resolveCat(r.tx.category, r.tx.type);
      linkCard(r.tx);
      state.transactions.push(r.tx);
      added++;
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
  function go(v, opts) {
    opts = opts || {};
    if (v === view && !opts.force) { render(); return; }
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
      var t = e.touches[0]; sw = { x: t.clientX, y: t.clientY, t: Date.now(), axis: null, dx: 0 };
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
    root.addEventListener('touchcancel', end);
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
    edgeSwipe(pg);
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

  /* ================= Render geral ================= */
  function renderMonthbars() {
    var m = cursor.toLocaleDateString('pt-BR', { month: 'long' });
    var label = m.charAt(0).toUpperCase() + m.slice(1) + (cursor.getFullYear() !== new Date().getFullYear() ? ' ' + cursor.getFullYear() : '');
    $$('.monthbar').forEach(function (mb) {
      mb.innerHTML = '<button class="m-arrow" data-d="-1" aria-label="Mês anterior"><svg class="ln" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button>' +
        '<span class="m-label">' + label + '</span><button class="m-arrow" data-d="1" aria-label="Próximo mês"><svg class="ln" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button>';
      $$('.m-arrow', mb).forEach(function (b) { b.onclick = function () { changeMonth(+b.dataset.d); }; });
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
  function renderHome(txs, inc, out, all, saved) {
    var bal = accountBalance();
    $('balance').textContent = bal == null ? 'Informar' : money(bal);
    $('balance').classList.toggle('unset', bal == null);
    $('balance').style.color = bal != null && bal < 0 ? 'var(--out)' : '';
    $('heroLabel').textContent = bal == null ? 'Quanto tem na sua conta? Toque para informar' : 'Na conta agora';
    var mName = cursor.toLocaleDateString('pt-BR', { month: 'long' });
    $('outLabel').textContent = 'Gastos em ' + mName;
    $('savLabel').textContent = 'Guardado em ' + mName;
    $('totalOut').textContent = money(out);
    $('totalSaved').textContent = money(saved);
    $('reserveVal').textContent = money(reserveTotal());
    var b = state.budget;
    if (b > 0) {
      var p = out / b * 100;
      $('budgetLine').innerHTML = '<div class="budget"><div class="bar ' + (out > b ? 'over' : p >= 80 ? 'near' : '') + '"><i style="width:' + Math.min(100, p) + '%"></i></div>' +
        '<div><span>Orçamento ' + Math.round(p) + '%</span><span>' + (b - out >= 0 ? 'restam ' + money(b - out) : 'passou ' + money(out - b)) + '</span></div></div>';
    } else $('budgetLine').innerHTML = '';

    var sc = $('setupCard');
    sc.innerHTML = bridge.isListenerEnabled() ? '' : '<div class="banner">' + ci('bolt', '#14B8A6') + '<div><b>Registro automático</b><span>' + (native ? 'Ative para anotar seus gastos sozinho.' : 'Exemplo no navegador. No Android anota sozinho.') + '</span></div><button class="btn" id="setupGo">Ativar</button></div>';
    if ($('setupGo')) $('setupGo').onclick = openNotifPage;

    var ei = $('emptyImport');
    ei.innerHTML = state.transactions.length ? '' : '<div class="banner">' + ci('receipt', '#8B5CF6') + '<div><b>Comece com uma base</b><span>Importe o extrato dos meses anteriores.</span></div>' +
      '<label class="btn ghost file">Importar<input type="file" class="importInput" accept=".ofx,.qfx,.csv,.txt,*/*"></label></div>';
    bindImportInputs(ei);

    var hc = $('homeCards');
    hc.innerHTML = state.cards.length ? '<div class="card"><div class="card-h"><h2>Cartões</h2><button class="link" id="goCards">Faturas</button></div>' + state.cards.map(function (c) {
      var k = C.currentKey(c), inv = C.invoices(c, state.transactions)[k];
      return '<div class="home-cc" data-card="' + c.id + '"><span class="sw" style="background:linear-gradient(135deg,' + c.color + ',#171513)"></span><div class="mid"><b>' + esc(c.name) + '</b><span>vence ' + dm(C.dueDate(c, k)) + '</span></div>' +
        '<div class="r">' + money(inv ? inv.total : 0) + '<small>disp. ' + money(C.usage(c, state.transactions).available) + '</small></div></div>';
    }).join('') + '</div>' : '';
    if ($('goCards')) $('goCards').onclick = function () { go('cards'); };
    $$('.home-cc', hc).forEach(function (r) { r.onclick = function () { selCard = r.dataset.card; invKey = null; go('cards'); }; });

    renderDonut($('homeDonut'), txs, 5);
    var recent = all.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 5);
    $('recentList').innerHTML = recent.length ? recent.map(txRow).join('') : '<div class="empty">Nada lançado neste mês.</div>';
    bindRows($('recentList'));
  }

  function txRow(t) {
    var d = new Date(t.date), cc = t.card && cardById(t.card);
    var sub = esc(t.category) + ' · ' + dm(d) + (cc ? ' · ' + esc(cc.name) + (t.installments > 1 ? ' ' + t.installments + 'x' : '') : '') + (t.excluded ? ' · fora dos totais' : '');
    var amt;
    if (t.type === 'saving') { sub = (t.dir < 0 ? 'Resgate · ' : 'Guardado · ') + sub; amt = '<div class="amt sav">' + (t.dir < 0 ? '− ' : '+ ') + money(t.amount) + '</div>'; }
    else amt = '<div class="amt ' + (t.type === 'income' ? 'in' : '') + '">' + (t.type === 'income' ? '+ ' : '') + money(t.amount) + '</div>';
    return '<div class="tx' + (t.excluded ? ' excl' : '') + '" data-id="' + t.id + '">' + catIco(t.category, t.type) +
      '<div class="mid"><div class="d">' + esc(t.desc || t.category) + '</div><div class="s">' + sub + '</div></div>' + amt + '</div>';
  }
  function bindRows(el) {
    $$('.tx[data-id]', el).forEach(function (r) {
      r.onclick = function () { var t = state.transactions.find(function (x) { return x.id === r.dataset.id; }); if (t) openTx(t); };
    });
  }

  /* ---------- Lançamentos ---------- */
  function openList(f) {
    filters = Object.assign({ type: 'all', cat: '', merchant: '', pay: '', q: '' }, f || {});
    $('search').value = filters.q;
    $('filterPanel').classList.toggle('open', !!(filters.cat || filters.merchant || filters.pay));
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
    $('fltPay').innerHTML = '<option value="">Toda forma de pagamento</option><option value="account"' + (filters.pay === 'account' ? ' selected' : '') + '>Conta / débito / Pix</option>' +
      state.cards.map(function (c) { return '<option value="' + c.id + '"' + (filters.pay === c.id ? ' selected' : '') + '>Cartão ' + esc(c.name) + '</option>'; }).join('');
    $('fltPay').style.display = state.cards.length ? '' : 'none';
    ['fltCat', 'fltMerchant', 'fltPay'].forEach(function (id) { $(id).classList.toggle('active', !!$(id).value); });
    var n = (filters.cat ? 1 : 0) + (filters.merchant ? 1 : 0) + (filters.pay ? 1 : 0);
    $('filterCount').textContent = n ? n : '';
    $$('#typeChips .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.type === filters.type); });

    var q = P.norm(filters.q).trim();
    var list = txs.filter(function (t) {
      if (filters.type !== 'all' && t.type !== filters.type) return false;
      if (filters.cat && t.category !== filters.cat) return false;
      if (filters.merchant && P.merchantKey(t.desc) !== filters.merchant) return false;
      if (filters.pay === 'account' && t.card) return false;
      if (filters.pay && filters.pay !== 'account' && t.card !== filters.pay) return false;
      if (q && P.norm(t.desc + ' ' + t.category).indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return b.date - a.date; });
    var sOut = 0, sIn = 0, active = n || q || filters.type !== 'all';
    counted(list).forEach(function (t) { if (t.type === 'income') sIn += t.amount; else sOut += t.amount; });
    $('clearFilters').style.display = active ? '' : 'none';
    $('filterSum').innerHTML = active ? '<b>' + list.length + '</b> lançamentos' + (sOut ? ' · gastos <b>' + money(sOut) + '</b>' : '') + (sIn ? ' · entradas <b>' + money(sIn) + '</b>' : '') + (savedIn(list) ? ' · guardado <b>' + money(savedIn(list)) + '</b>' : '') : '';
    if (!list.length) { $('fullList').innerHTML = '<div class="empty">Nada encontrado.</div>'; return; }
    var html = '', lastDay = '';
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
  $('clearFilters').onclick = function () { filters = { type: 'all', cat: '', merchant: '', pay: '', q: '' }; $('search').value = ''; render(); };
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
      var all = state.transactions.filter(function (t) { return sameMonth(t.date, d); });
      if (!all.length && i !== 0) continue;
      var inc = 0, out = 0;
      counted(all).forEach(function (t) { if (t.type === 'income') inc += t.amount; else out += t.amount; });
      rows.push({ d: d, inc: inc, out: out, sav: savedIn(all), res: inc - out });
    }
    $('resultTable').innerHTML = table(rows.reverse().map(function (r) {
      var m = r.d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
      return '<tr data-m="' + r.d.getTime() + '"' + (sameMonth(r.d, cursor) ? ' style="font-weight:650"' : '') + '><td>' + m.charAt(0).toUpperCase() + m.slice(1) + '</td>' +
        '<td class="r in">' + money(r.inc) + '</td><td class="r">' + money(r.out) + '</td><td class="r sav">' + money(r.sav) + '</td>' +
        '<td class="r" style="color:' + (r.res < 0 ? 'var(--out)' : 'var(--ink)') + '">' + (r.res > 0 ? '+' : '') + money(r.res) + '</td></tr>';
    }).join(''), '<th>Mês</th><th class="r">Entradas</th><th class="r">Gastos</th><th class="r">Guardado</th><th class="r">Resultado</th>');
    $$('#resultTable tbody tr').forEach(function (tr) {
      tr.onclick = function () { var d = new Date(+tr.dataset.m); if (!sameMonth(d, cursor)) { cursor = d; render(); } };
    });
  }
  function renderReports(txs, out, inc) {
    renderResults();
    renderDonut($('repDonut'), txs);
    renderDaily(txs);
    // Débito/Pix × Crédito
    var pay = { account: { label: 'Conta (débito/Pix)', n: 0, v: 0, icon: 'bank', color: '#14B8A6' } };
    txs.forEach(function (t) {
      if (t.type !== 'expense') return;
      var k = t.card && cardById(t.card) ? t.card : (t.credit ? 'credit' : 'account');
      if (!pay[k]) {
        var cc = cardById(k);
        pay[k] = { label: cc ? 'Crédito · ' + cc.name : 'Crédito (sem cartão)', n: 0, v: 0, icon: 'card', color: cc ? cc.color : '#6B7280' };
      }
      pay[k].n++; pay[k].v += t.amount;
    });
    var pk = Object.keys(pay).filter(function (k) { return pay[k].n; }).sort(function (a, b) { return pay[b].v - pay[a].v; });
    $('payTable').innerHTML = pk.length ? table(pk.map(function (k) {
      var o = pay[k];
      return '<tr data-pay="' + (k === 'credit' ? '' : k) + '"><td><div class="name">' + ci(o.icon, o.color, 'sm') + '<span>' + esc(o.label) + '</span></div></td><td class="r">' + o.n + '</td><td class="r">' + money(o.v) + '</td><td class="r">' + pctStr(o.v, out) + '</td></tr>';
    }).join(''), '<th>Forma</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">%</th>') : '<div class="empty">Sem gastos.</div>';
    $$('#payTable tbody tr').forEach(function (tr) { tr.onclick = function () { if (tr.dataset.pay) openList({ type: 'expense', pay: tr.dataset.pay }); }; });
    var by = {};
    txs.forEach(function (t) { if (t.type !== 'expense') return; var o = by[t.category] || (by[t.category] = { n: 0, v: 0 }); o.n++; o.v += t.amount; });
    var rows = Object.keys(by).sort(function (a, b) { return by[b].v - by[a].v; });
    $('catTable').innerHTML = rows.length ? table(rows.map(function (c) {
      return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'expense', 'sm') + '<span>' + esc(c) + '</span></div></td><td class="r">' + by[c].n + '</td><td class="r">' + money(by[c].v) + '</td><td class="r">' + pctStr(by[c].v, out) + '</td></tr>';
    }).join(''), '<th>Categoria</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">%</th>', '<td>Total</td><td></td><td class="r">' + money(out) + '</td><td></td>') : '<div class="empty">Sem gastos.</div>';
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
      return '<tr data-k="' + esc(k) + '"><td><div class="name">' + catIco(o.cat, 'expense', 'sm') + '<span>' + esc(o.label) + '</span></div></td><td class="r">' + o.n + '</td><td class="r">' + money(o.v) + '</td></tr>';
    }).join(''), '<th>Estabelecimento</th><th class="r">Qtd</th><th class="r">Total</th>') : '<div class="empty">Sem gastos.</div>';
    $$('#merchantTable tbody tr').forEach(function (tr) { tr.onclick = function () { openList({ type: 'expense', merchant: tr.dataset.k, merchantLabel: m[tr.dataset.k].label }); }; });

    var bi = {};
    txs.forEach(function (t) { if (t.type !== 'income') return; var o = bi[t.category] || (bi[t.category] = { n: 0, v: 0 }); o.n++; o.v += t.amount; });
    var ir = Object.keys(bi).sort(function (a, b) { return bi[b].v - bi[a].v; });
    $('incomeTable').innerHTML = ir.length ? table(ir.map(function (c) {
      return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'income', 'sm') + '<span>' + esc(c) + '</span></div></td><td class="r">' + bi[c].n + '</td><td class="r">' + money(bi[c].v) + '</td><td class="r">' + pctStr(bi[c].v, inc) + '</td></tr>';
    }).join(''), '<th>Categoria</th><th class="r">Qtd</th><th class="r">Total</th><th class="r">%</th>') : '<div class="empty">Sem entradas.</div>';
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

  /* ================= Cartões de crédito ================= */
  var CARD_COLORS = ['#7C3AED', '#0E7490', '#EA580C', '#BE185D', '#15803D', '#1D4ED8', '#B91C1C', '#334155'];
  var selCard = null, invKey = null;
  var STATUS_TXT = { open: 'Aberta', closed: 'Fechada', late: 'Vencida', paid: 'Paga' };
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
  function renderCards() {
    var strip = $('ccStrip'), det = $('ccDetail');
    if (!selCard || !cardById(selCard)) selCard = state.cards.length ? state.cards[0].id : null;
    strip.innerHTML = state.cards.map(function (c) { return ccHTML(c, { sel: c.id === selCard && state.cards.length > 1 }); }).join('') +
      '<button class="cc-add" id="ccAdd"><svg class="ln" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Novo cartão</button>';
    $$('.cc', strip).forEach(function (b) {
      b.onclick = function () { if (selCard === b.dataset.card) { openCardSheet(cardById(selCard)); return; } selCard = b.dataset.card; invKey = null; renderCards(); };
    });
    $('ccAdd').onclick = function () { openCardSheet(null); };
    var card = cardById(selCard);
    if (!card) { det.innerHTML = '<div class="empty">Cadastre seu cartão de crédito para acompanhar a fatura e o limite.</div>'; return; }
    var now = Date.now(), cur = C.currentKey(card, now);
    if (!invKey) invKey = cur;
    var invs = C.invoices(card, state.transactions), inv = invs[invKey] || { total: 0, items: [] };
    var st = C.status(card, invKey, now), u = C.usage(card, state.transactions, now);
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
      '<div class="inv-total"><span class="pill ' + st + '">' + STATUS_TXT[st] + '</span><strong>' + money(inv.total) + '</strong></div>' +
      '<div class="inv-dates">fecha ' + dm(C.closeDate(card, invKey)) + ' · vence ' + dm(C.dueDate(card, invKey)) + '</div>' +
      (st !== 'open' ? '<div class="sheet-actions" style="margin-top:12px"><button class="btn ' + (st === 'paid' ? 'ghost' : '') + '" id="invPay">' + (st === 'paid' ? 'Marcar como não paga' : 'Marcar como paga') + '</button></div>' : '') +
      '<div class="inv-chart">' + keys.map(function (k) {
        var v = invs[k] ? Math.max(0, invs[k].total) : 0;
        return '<div class="col' + (k === invKey ? ' sel' : '') + '" data-k="' + k + '"><i style="height:' + (v / maxV * 100) + '%"></i><b>' + C.dueDate(card, k).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '</b></div>';
      }).join('') + '</div></div>' +
      '<div class="card"><div class="card-h"><h2>Para onde foi</h2><span class="muted-s">fatura de ' + invLabel(card, invKey).toLowerCase() + '</span></div>' +
      '<div id="ccDonut"></div><div class="table-wrap" id="ccMerch" style="margin-top:14px"></div></div>' +
      '<div class="card"><div class="card-h"><h2>Assinaturas e recorrentes</h2><span class="muted-s" id="ccRecTotal"></span></div><div id="ccRec"></div></div>' +
      '<div class="card"><div class="card-h"><h2>Compras</h2><span class="muted-s">' + items.length + '</span></div>' + (items.length ? items.map(function (it) {
        var t = it.tx, lbl = it.n > 1 ? ' · ' + it.k + '/' + it.n : (t.parcel ? ' · ' + t.parcel.k + '/' + t.parcel.n : '');
        return '<div class="tx" data-id="' + t.id + '">' + catIco(t.category, t.type) + '<div class="mid"><div class="d">' + esc(t.desc || t.category) + '</div><div class="s">' + esc(t.category) + ' · ' + dm(new Date(t.date)) + lbl + '</div></div>' +
          '<div class="amt ' + (it.amount < 0 ? 'in' : '') + '">' + (it.amount < 0 ? '+ ' : '') + money(Math.abs(it.amount)) + '</div></div>';
      }).join('') : '<div class="empty">Nenhuma compra nesta fatura.</div>') + '</div>';

    // Relatório da fatura: categorias e estabelecimentos
    var spent = items.filter(function (it) { return it.amount > 0; });
    renderDonut($('ccDonut'), spent.map(function (it) { return { type: 'expense', category: it.tx.category, amount: it.amount }; }), {
      label: 'Fatura', legend: 6, pick: function (s) { if (s.cats.length === 1) openList({ type: 'expense', cat: s.cats[0], pay: card.id }); }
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
    $$('.inv-chart .col', det).forEach(function (c) { c.onclick = function () { if (c.dataset.k !== invKey) swapInv(c.dataset.k > invKey ? 1 : -1, c.dataset.k); }; });
    bindRows(det);
  }

  /* ---------- Cadastro de cartão ---------- */
  var editingCard = null, cardAfter = null, cardColor = CARD_COLORS[0];
  function cardFromForm() {
    return { name: $('cName').value.trim(), bank: $('cBank').value, last4: ($('cLast4').value.match(/\d{4}/g) || []).join(', '),
      limit: P.parseBRL($('cLimit').value) || 0, closeDay: +$('cClose').value || 0, dueDay: +$('cDue').value || 0, color: cardColor };
  }
  function updateCardPreview() {
    var f = cardFromForm(); f.id = 'preview';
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
    if (!editingCard || !confirm('Excluir o cartão ' + editingCard.name + '? As compras continuam lançadas.')) return;
    var id = editingCard.id;
    state.cards = state.cards.filter(function (c) { return c.id !== id; });
    state.transactions.forEach(function (t) { if (t.card === id) { delete t.card; delete t.invoiceKey; } });
    save(); hideSheet('cardBg', function () { selCard = null; render(); toast('Cartão excluído'); });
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
      menuItem('star', '#F59E0B', 'Categorias aprendidas', Object.keys(state.rules).length + ' estabelecimento(s)', 'rules') +
      '<div class="menu-sep"></div>' +
      menuItem('receipt', '#8B5CF6', 'Importar extrato', 'OFX ou CSV do seu banco', 'import') +
      menuItem('chart', '#3B82F6', 'Orçamento mensal', state.budget ? money(state.budget) : 'Não definido', 'budget') +
      menuItem('umbrella', '#64748B', 'Backup e exportação', 'Planilha, backup e restauração', 'data');
    $$('.menu-item', $('settingsMenu')).forEach(function (b) {
      b.onclick = function () { ({ notif: openNotifPage, cats: openCatsPage, rules: openRulesPage, import: openImportPage, budget: openBudgetPage, data: openDataPage })[b.dataset.m](); };
    });
    $('version').textContent = 'Versão ' + bridge.appVersion() + ' · dados só neste aparelho';
  }

  function openNotifPage() {
    openPage('Registro automático', function (body) {
      var on = bridge.isListenerEnabled();
      body.innerHTML =
        '<div class="card">' + (on ? '<div class="banner" style="padding:0;margin:0">' + ci('bolt', '#22C55E') + '<div><b>Ativo</b><span>Compras e Pix dos bancos são anotados sozinhos.</span></div></div>'
          : '<p class="muted" style="color:var(--ink-2)">1. Toque em <b>Permitir acesso</b> e ative <b>Controle de Gastos</b>.<br>2. Se aparecer <b>"Configuração restrita"</b>: Info do app → ⋮ → <b>Permitir configurações restritas</b>, e repita o passo 1.</p>' +
          '<div class="row"><button class="btn" id="pPerm" style="flex:1">Permitir acesso</button><button class="btn ghost" id="pInfo">Info do app</button></div>') +
        '<button class="btn ghost block" id="pBat" style="margin-top:10px">Tirar da economia de bateria</button></div>' +
        '<div class="card"><div class="card-h"><h2>Bancos reconhecidos</h2></div><div class="tags">' + P.BANKS.map(function (b) { return '<span class="tag">' + esc(b) + '</span>'; }).join('') +
        state.acceptedApps.map(function (p) { return '<span class="tag" data-pkg="' + esc(p) + '">' + esc(p) + ' ✕</span>'; }).join('') + '</div></div>' +
        '<div class="card"><div class="card-h"><h2>Testar uma notificação</h2></div><select id="tBank">' + [['com.nu.production', 'Nubank'], ['br.com.intermedium', 'Inter'], ['com.c6bank.app', 'C6 Bank'], ['com.picpay', 'PicPay'], ['com.itau', 'Itaú'],
          ['com.bradesco', 'Bradesco'], ['br.com.bb.android', 'Banco do Brasil'], ['br.com.gabba.Caixa', 'Caixa'], ['com.mercadopago.wallet', 'Mercado Pago'], ['com.santander.app', 'Santander']].map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') +
        '</select><textarea id="tText" rows="3" style="margin-top:8px" placeholder="Cole aqui o texto da notificação"></textarea><button class="btn ghost block" id="tRun" style="margin-top:8px">Testar</button><div id="tRes"></div></div>' +
        '<div class="card"><div class="card-h"><h2>Não registradas</h2>' + (state.ignored.length ? '<button class="link" id="igClear">Limpar</button>' : '') + '</div>' +
        (state.ignored.length ? state.ignored.slice(0, 30).map(function (n, i) {
          return '<div class="item"><div class="grow"><b>' + esc(n.app || n.pkg) + '</b> <span class="why">· ' + esc(n.reason) + '</span><div class="txt">' + esc(((n.title ? n.title + ' — ' : '') + n.text).slice(0, 160)) + '</div>' +
            '<div class="acts"><button class="btn ghost" data-a="add" data-i="' + i + '">Lançar</button>' + (n.unknownApp ? '<button class="btn ghost" data-a="accept" data-i="' + i + '">Aceitar este app</button>' : '') + '</div></div></div>';
        }).join('') : '<div class="empty">Nenhuma.</div>') + '</div>';
      if ($('pPerm')) { $('pPerm').onclick = function () { bridge.openListenerSettings(); }; $('pInfo').onclick = function () { bridge.openAppSettings(); }; }
      $('pBat').onclick = function () { bridge.openBatterySettings(); };
      $$('[data-pkg]', body).forEach(function (el) { el.onclick = function () { state.acceptedApps = state.acceptedApps.filter(function (p) { return p !== el.dataset.pkg; }); save(); refreshPages(); }; });
      $('tRun').onclick = function () {
        var text = $('tText').value.trim(); if (!text) return;
        var r = P.parseNotification({ pkg: $('tBank').value, app: 'teste', title: '', text: text, time: Date.now() }, { rules: state.rules });
        $('tRes').className = 'result' + (r.ok ? '' : ' bad');
        $('tRes').innerHTML = r.ok ? 'Viraria <b>' + (r.tx.type === 'income' ? 'entrada' : 'gasto') + '</b> de <b>' + money(r.tx.amount) + '</b> em <b>' + esc(r.tx.desc) + '</b> · ' + esc(resolveCat(r.tx.category, r.tx.type)) + (r.tx.credit ? ' · crédito' + (r.tx.installments ? ' ' + r.tx.installments + 'x' : '') : '')
          : 'Não seria registrado: ' + esc(r.reason);
      };
      if ($('igClear')) $('igClear').onclick = function () { state.ignored = []; save(); refreshPages(); };
      $$('button[data-a]', body).forEach(function (b) {
        b.onclick = function () {
          var n = state.ignored[+b.dataset.i];
          if (b.dataset.a === 'accept') {
            if (state.acceptedApps.indexOf(n.pkg) < 0) state.acceptedApps.push(n.pkg);
            var again = state.ignored.filter(function (x) { return x.pkg === n.pkg; }), count = 0;
            state.ignored = state.ignored.filter(function (x) { return x.pkg !== n.pkg; });
            again.forEach(function (x) {
              var r = P.parseNotification(x, { acceptedApps: state.acceptedApps, rules: state.rules });
              if (r.ok) { r.tx.id = uid(); r.tx.nid = x.id; r.tx.category = resolveCat(r.tx.category, r.tx.type); linkCard(r.tx); state.transactions.push(r.tx); count++; }
              else state.ignored.push(Object.assign({}, x, { reason: r.reason, unknownApp: false }));
            });
            save(); refreshPages(); toast(count ? count + ' lançamento(s) recuperado(s)' : 'App aceito');
          } else {
            var m = (n.title + ' ' + n.text).match(/R\s?\$\s?([\d.]+(?:,\d{1,2})?)/);
            openTx(null, { amount: m ? P.parseBRL(m[1]) : '', date: n.time, raw: (n.title ? n.title + ' — ' : '') + n.text, fromIgnored: n.id });
          }
        };
      });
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
    if (!confirm('Excluir a categoria ' + c.name + '?' + (n ? ' Os ' + n + ' lançamentos dela vão para ' + dest + '.' : ''))) return;
    state.transactions.forEach(function (t) { if (t.type === c.type && t.category === c.name) t.category = dest; });
    Object.keys(state.rules).forEach(function (k) { if (k.indexOf(c.type + ':') === 0 && state.rules[k] === c.name) { delete state.rules[k]; delete state.ruleLabels[k]; } });
    state.categories = state.categories.filter(function (x) { return x !== c; });
    save(); hideSheet('catBg', function () { refreshPages(); render(); toast('Categoria excluída'); });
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
      body.innerHTML = '<div class="card"><p class="muted" style="color:var(--ink-2)">Escolha o extrato em <b>OFX</b> ou <b>CSV</b>. Lançamentos repetidos são ignorados.</p>' +
        '<label class="btn block file">Escolher arquivo<input type="file" class="importInput" accept=".ofx,.qfx,.csv,.txt,*/*"></label></div>' +
        '<div class="card help"><div class="card-h"><h2>Onde consigo o extrato?</h2></div><ul style="padding-left:18px;margin:0">' +
        '<li><b>Nubank cartão:</b> Fatura → Exportar fatura (CSV por e-mail).</li><li><b>Nubank conta:</b> Extrato → exportar → CSV ou OFX.</li>' +
        '<li><b>Outros bancos:</b> Extrato → Exportar → OFX (às vezes "Money"/"Quicken") ou CSV.</li></ul></div>' +
        (imps.length ? '<div class="card"><div class="card-h"><h2>Importações</h2></div>' + imps.map(function (im) {
          return '<div class="item"><div class="grow"><b>' + esc(im.file) + '</b><div class="txt">' + im.count + ' lançamentos · ' + new Date(im.at).toLocaleDateString('pt-BR') + '</div></div><button class="btn ghost" style="padding:8px 12px;font-size:12px" data-undo="' + im.id + '">Desfazer</button></div>';
        }).join('') + '</div>' : '');
      bindImportInputs(body);
      $$('[data-undo]', body).forEach(function (b) {
        b.onclick = function () {
          var im = state.imports.find(function (x) { return x.id === b.dataset.undo; });
          if (!confirm('Remover os ' + im.count + ' lançamentos de "' + im.file + '"?')) return;
          state.transactions = state.transactions.filter(function (t) { return t.batch !== im.id; });
          state.imports = state.imports.filter(function (x) { return x !== im; });
          if (state.balance && state.balance.batch === im.id) delete state.balance;
          save(); refreshPages(); toast('Importação desfeita');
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
        var rows = [['Data', 'Tipo', 'Valor', 'Estabelecimento', 'Categoria', 'Cartão', 'Origem']];
        state.transactions.slice().sort(function (a, b) { return a.date - b.date; }).forEach(function (t) {
          var cc = t.card && cardById(t.card);
          rows.push([new Date(t.date).toLocaleString('pt-BR'), t.type === 'income' ? 'Entrada' : t.type === 'saving' ? (t.dir < 0 ? 'Resgate da reserva' : 'Guardado na reserva') : 'Gasto', t.amount.toFixed(2).replace('.', ','), t.desc || '', t.category, cc ? cc.name : '', { auto: 'Notificação', import: 'Extrato' }[t.source] || 'Manual']);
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
            if (!confirm('Restaurar backup com ' + data.transactions.length + ' lançamentos? Os dados atuais serão substituídos.')) return;
            state = Object.assign(emptyState(), data); migrate(); save(); closePage(); render(); toast('Backup restaurado');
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
    $('fPay').style.display = state.cards.length && !sav ? '' : 'none';
    $('fInst').style.display = $('fPay').value && formType === 'expense' && !(editing && editing.parcel) ? '' : 'none';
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
    var t = tx || { type: 'expense', amount: prefill.amount || '', desc: prefill.desc || '', category: '', date: prefill.date || Date.now(), raw: prefill.raw || '' };
    $('fAmount').value = t.amount ? Number(t.amount).toFixed(2).replace('.', ',') : '';
    $('fDesc').value = t.desc || '';
    $('fDate').value = toInputDate(t.date);
    $('fRaw').textContent = t.raw ? t.raw : '';
    $('delBtn').style.display = tx ? '' : 'none';
    $('fRule').checked = true;
    userPickedCat = !!tx;
    sheetCat = tx ? tx.category : resolveCat(P.guessCategory(t.desc, t.raw || '', t.type, state.rules), t.type);
    origCat = sheetCat; formType = t.type;
    $$('#typeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === t.type); });
    $('fPay').innerHTML = '<option value="">Conta / Pix / dinheiro</option>' + state.cards.map(function (c) { return '<option value="' + c.id + '">Cartão ' + esc(c.name) + '</option>'; }).join('');
    $('fPay').value = tx && tx.card && cardById(tx.card) ? tx.card : '';
    $('fInst').innerHTML = '<option value="1">À vista</option>' + Array.apply(null, Array(23)).map(function (_, i) { return '<option value="' + (i + 2) + '">' + (i + 2) + 'x</option>'; }).join('');
    $('fInst').value = String((tx && tx.installments) || 1);
    $('fExcl').checked = !!(tx && tx.excluded);
    $('fResg').checked = !!(tx && tx.type === 'saving' && tx.dir < 0);
    renderCatGrid(); updateRuleText(); updatePayRow();
    $('txForm').dataset.fromIgnored = prefill.fromIgnored || '';
    showSheet('sheetBg');
  }
  function closeTx() { hideSheet('sheetBg', function () { editing = null; }); }
  sheetClosers.sheetBg = closeTx;
  $('typeSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setFormType(b.dataset.type); });
  $('fPay').addEventListener('change', updatePayRow);
  $('fDesc').addEventListener('input', function () {
    if (!userPickedCat) { sheetCat = resolveCat(P.guessCategory($('fDesc').value, '', formType, state.rules), formType); origCat = sheetCat; renderCatGrid(); }
    updateRuleText();
  });
  $('txForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var amount = P.parseBRL($('fAmount').value.replace(/R\$\s?/, ''));
    if (!(amount > 0)) { toast('Informe um valor válido'); return; }
    var data = { type: formType, amount: Math.round(amount * 100) / 100, desc: $('fDesc').value.trim(), category: sheetCat, date: fromInputDate($('fDate').value, editing ? editing.date : null), excluded: $('fExcl').checked };
    if (!data.excluded) { delete data.excluded; if (editing) delete editing.excluded; }
    if (formType === 'saving') { data.dir = $('fResg').checked ? -1 : 1; delete data.excluded; }
    else if (editing) delete editing.dir;
    var learn = $('ruleWrap').style.display !== 'none' && $('fRule').checked && data.desc;
    var payCard = formType === 'saving' ? '' : $('fPay').value, inst = payCard && formType === 'expense' ? +$('fInst').value || 1 : 1, msg;
    if (editing) {
      Object.assign(editing, data);
      if (payCard) { editing.card = payCard; editing.credit = true; if (!editing.parcel) editing.installments = inst; }
      else { delete editing.card; delete editing.credit; delete editing.installments; delete editing.invoiceKey; }
      if (editing.installments <= 1) delete editing.installments;
      msg = 'Lançamento atualizado';
    } else {
      data.id = uid(); data.source = 'manual';
      if (payCard) { data.card = payCard; data.credit = true; if (inst > 1) data.installments = inst; }
      state.transactions.push(data);
      var fromIg = $('txForm').dataset.fromIgnored;
      if (fromIg) state.ignored = state.ignored.filter(function (x) { return x.id !== fromIg; });
      msg = 'Lançamento adicionado';
      cursor = new Date(data.date); cursor.setDate(1);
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
    if (!editing || !confirm('Excluir este lançamento?')) return;
    var id = editing.id;
    state.transactions = state.transactions.filter(function (t) { return t.id !== id; });
    save(); hideSheet('sheetBg', function () { editing = null; render(); toast('Lançamento excluído'); });
  });
  $('addBtn').onclick = function () { openTx(null); };
  $('acctBal').onclick = function () {
    var cur = accountBalance();
    var v = prompt('Quanto tem na sua conta agora? (o app atualiza sozinho com os próximos lançamentos)', cur == null ? '' : cur.toFixed(2).replace('.', ','));
    if (v == null) return;
    if (!v.trim()) { delete state.balance; save(); render(); toast('Saldo da conta removido'); return; }
    var n = P.parseBRL(v.replace(/R\$\s?/, '')), neg = /^\s*-/.test(v);
    if (!isFinite(n)) { toast('Valor inválido'); return; }
    state.balance = { value: neg ? -n : n, date: Date.now(), at: Date.now() };
    save(); render(); toast('Saldo da conta atualizado');
  };
  $('reserveBtn').onclick = function () {
    var v = prompt('Quanto tem na sua reserva hoje (com os rendimentos)? O app soma as próximas aplicações e resgates.', reserveTotal().toFixed(2).replace('.', ','));
    if (v == null) return;
    var n = P.parseBRL(v.replace(/R\$\s?/, ''));
    if (!isFinite(n)) { toast('Valor inválido'); return; }
    state.reserveBase = { value: n, date: Date.now() };
    save(); render(); toast('Reserva atualizada');
  };

  /* ================= Importação de extrato ================= */
  var pendingImport = null;
  function bindImportInputs(scope) {
    $$('.importInput', scope).forEach(function (inp) {
      inp.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            pendingImport = { parsed: I.parseFile(I.decode(rd.result), f.name), file: f.name };
            $('impInvert').checked = false; $('impSkipBills').checked = true;
            var guess = '';
            if (pendingImport.parsed.kind === 'card' && state.cards.length) {
              var byBank = state.cards.filter(function (c) { return pendingImport.parsed.bank && P.norm(pendingImport.parsed.bank).indexOf(P.norm(c.bank)) >= 0; });
              guess = (byBank[0] || state.cards[0]).id;
            }
            fillImpCard(guess); renderImportPreview(); showSheet('importBg');
          } catch (err) { toast(err.message || 'Não consegui ler esse arquivo'); }
        };
        rd.onerror = function () { toast('Não consegui abrir o arquivo'); };
        rd.readAsArrayBuffer(f);
        e.target.value = '';
      };
    });
  }
  function fillImpCard(selected) {
    $('impCard').innerHTML = '<option value="">Extrato da conta (sem cartão)</option>' + state.cards.map(function (c) { return '<option value="' + c.id + '">Fatura do cartão ' + esc(c.name) + '</option>'; }).join('') +
      '<option value="__new">+ Cadastrar cartão…</option>';
    $('impCard').value = selected || '';
  }
  $('impCard').addEventListener('change', function () {
    if ($('impCard').value === '__new') { $('impCard').value = ''; openCardSheet(null, function (c) { fillImpCard(c.id); renderImportPreview(); }); return; }
    renderImportPreview();
  });
  function computeImport() {
    var res = I.toTransactions(pendingImport.parsed, { invert: $('impInvert').checked, skipBills: $('impSkipBills').checked, rules: state.rules });
    var ids = {}; state.transactions.forEach(function (t) { if (t.importId) ids[t.importId] = true; });
    var card = cardById($('impCard').value);
    res.transactions.forEach(function (t) { t.category = resolveCat(t.category, t.type); });
    if (card) {
      var stmtKey = null;
      if (pendingImport.parsed.kind === 'card') {
        var maxD = 0;
        res.transactions.forEach(function (t) { if (!t.parcel || t.parcel.k === 1) maxD = Math.max(maxD, t.date); });
        if (!maxD) res.transactions.forEach(function (t) { maxD = Math.max(maxD, t.date); });
        stmtKey = C.invoiceKeyFor(card, maxD);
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
    return { fresh: fresh, dups: dups, skipped: res.skipped, cancelled: res.cancelled || 0 };
  }
  function renderImportPreview() {
    var c = computeImport(), p = pendingImport.parsed, out = 0, inc = 0, nOut = 0, nIn = 0;
    var nSav = 0;
    c.fresh.forEach(function (t) { if (t.type === 'saving') nSav++; else if (t.type === 'expense') { out += t.amount; nOut++; } else { inc += t.amount; nIn++; } });
    var sample = c.fresh.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 30).map(function (t) { return txRow(Object.assign({}, t, { id: '' })); }).join('');
    $('importPreview').innerHTML = '<p class="muted" style="text-align:center;margin:0">' + esc(pendingImport.file) + ' · ' + p.format + (p.kind === 'card' ? ' · parece fatura de cartão' : '') + '</p>' +
      '<div class="imp-stats"><div><small>Gastos novos</small><b class="out">' + nOut + ' · ' + money(out) + '</b></div><div><small>Entradas novas</small><b class="in">' + nIn + ' · ' + money(inc) + '</b></div>' +
      '<div><small>Já existiam</small><b>' + c.dups + '</b></div><div><small>Ignorados</small><b>' + (c.skipped + c.cancelled) + '</b></div></div>' +
      (nSav ? '<p class="muted" style="margin:0">' + nSav + ' aplicação(ões)/resgate(s) na reserva: líquido <b style="color:var(--ink)">' + money(savedIn(c.fresh)) + '</b></p>' : '') +
      (c.cancelled ? '<p class="muted" style="margin:0">' + c.cancelled / 2 + ' Pix devolvido(s) anulado(s) com o lançamento original.</p>' : '') +
      (p.balance && !$('impCard').value ? '<p class="muted" style="margin:0">Saldo da conta em ' + dm(new Date(p.balance.date)) + ': <b style="color:var(--ink)">' + money(p.balance.value) + '</b></p>' : '') +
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
    if (pb && !$('impCard').value && (!state.balance || pb.date >= state.balance.date)) {
      state.balance = { value: pb.value, date: pb.date, at: Date.now(), batch: batch };
      save();
    }
    if (!c.fresh.length) { render(); closeImport(); return; }
    c.fresh.forEach(function (t) { t.id = uid(); t.batch = batch; state.transactions.push(t); latest = Math.max(latest, t.date); });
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
    var order = ['catBg', 'cardBg', 'importBg', 'sheetBg'];
    for (var i = 0; i < order.length; i++) if ($(order[i]).classList.contains('open')) { sheetClosers[order[i]](); return true; }
    if (pageStack.length) { closePage(); return true; }
    if (view !== 'home') { go('home'); return true; }
    return false;
  };

  /* ================= Eventos do Android ================= */
  window.onNativeEvent = function (type) {
    var n = processPending();
    if (n && type === 'new') toast(n === 1 ? 'Novo lançamento registrado' : n + ' novos lançamentos');
    render();
    if (pageStack.length) refreshPages();
  };

  /* ================= Dados de exemplo (só no navegador) ================= */
  function seedDemo() {
    localStorage.setItem('cg-demo4', '1');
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
    state.balance = { value: 73.53, date: Date.now() - 86400000, at: Date.now() };
    state.cards = [{ id: 'demo-nu', name: 'Nubank', bank: 'Nubank', last4: '1234', limit: 6000, closeDay: 3, dueDay: 10, color: '#7C3AED', paid: {} }];
    state.transactions.forEach(linkCard);
    state.budget = 2500;
    save();
  }

  processPending();
  render();
  requestAnimationFrame(function () { moveInd(); stagger($('view-home')); });
})();
