(function () {
  'use strict';
  var P = window.GastosParser;
  var I = window.GastosImporter;
  var C = window.GastosCards;
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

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

  /* ================= Estado ================= */
  function emptyState() { return { version: 2, transactions: [], ignored: [], rules: {}, ruleLabels: {}, acceptedApps: [], budget: 0, imports: [], cards: [] }; }
  var state = emptyState();
  try {
    var raw = bridge.loadData();
    if (raw) state = Object.assign(state, JSON.parse(raw));
  } catch (e) { /* mantém vazio */ }
  if (!state.ruleLabels) state.ruleLabels = {};
  if (!state.imports) state.imports = [];
  if (!state.cards) state.cards = [];
  function cardById(id) { return state.cards.find(function (c) { return c.id === id; }); }
  /** Liga uma compra no crédito ao cartão certo (pelo final ou pelo banco). */
  function linkCard(tx) {
    if (!tx.credit || tx.card) return;
    var c = C.matchCard(state.cards, { last4: tx.last4, bank: tx.bank });
    if (c) tx.card = c.id;
  }
  if (!native && !state.transactions.length && !localStorage.getItem('cg-demo3')) seedDemo();

  function save() { bridge.saveData(JSON.stringify(state)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  var view = 'home';
  var cursor = new Date(); cursor.setDate(1);
  var filters = { type: 'all', cat: '', merchant: '', q: '' };

  /* ================= Utilidades ================= */
  var fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function money(v) { return fmt.format(v || 0); }
  function moneyShort(v) { return v >= 1000 ? 'R$ ' + (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.', ',') + ' mil' : 'R$ ' + Math.round(v); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sameMonth(ts, d) { var x = new Date(ts); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth(); }
  function sameDay(a, b) { var x = new Date(a), y = new Date(b); return x.toDateString() === y.toDateString(); }
  function monthTx() { return state.transactions.filter(function (t) { return sameMonth(t.date, cursor); }); }
  function toInputDate(ts) { var d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function fromInputDate(s, keepTs) {
    var p = s.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]);
    var k = keepTs ? new Date(keepTs) : new Date();
    d.setHours(k.getHours(), k.getMinutes(), k.getSeconds());
    return d.getTime();
  }
  function pct(v, total) { return total ? Math.round(v / total * 1000) / 10 : 0; }
  function pctStr(v, total) { return String(pct(v, total)).replace('.', ',') + '%'; }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2800);
  }

  /* ================= Categorias: cor + ícone ================= */
  var ICONS = {
    drumstick: '<path d="M11.6 12.4c-2.4-2.4-2.2-6.3.4-8.8s6.5-2.8 8.4-.9.9 5.9-1.7 8.4-4.7 3.7-7.1 1.3z"/><path d="M11.6 12.4l-3.4 3.4"/><circle cx="6.4" cy="16.1" r="1.7"/><circle cx="7.9" cy="17.6" r="1.7"/><path d="M15 6.2c.9-.6 2-.7 2.8-.2"/>',
    cart: '<path d="M3 4h2l2.3 10.3a1 1 0 0 0 1 .8h9a1 1 0 0 0 1-.8L20 8H6"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
    car: '<path d="M5 16.5H4a1 1 0 0 1-1-1V13l2-5.2A2 2 0 0 1 6.9 6.5h10.2a2 2 0 0 1 1.9 1.3L21 13v2.5a1 1 0 0 1-1 1h-1"/><path d="M3.5 12.5h17"/><circle cx="7.5" cy="16.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/><path d="M9.5 16.5h5"/>',
    pump: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16"/><path d="M3 21h12"/><path d="M7 7h4v4H7z"/><path d="M14 10h1.5a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 0 3 0V8.5L17.5 6"/>',
    bag: '<path d="M5 8h14l-1.2 11.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
    health: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M12 8v8M8 12h8"/>',
    play: '<rect x="3" y="4.5" width="18" height="12.5" rx="2.5"/><path d="M8.5 20.5h7"/><path d="M10.5 8.3v5l4-2.5z"/>',
    bulb: '<path d="M9.5 17.5h5M10.3 21h3.4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1v.6h5v-.6c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/>',
    ticket: '<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M14.5 7v2M14.5 11v2M14.5 15v2"/>',
    book: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11v4.5c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3V11"/><path d="M21.5 9v5"/>',
    transfer: '<path d="M4 8h15l-3.5-3.5"/><path d="M20 16H5l3.5 3.5"/>',
    dots: '<circle cx="7" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="17" cy="12" r="1.6"/>',
    wallet: '<path d="M4 7.5V6a2 2 0 0 1 2-2h11"/><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M16 13.5h2"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'
  };
  var GRAY = '#8E9BAD', OTHER_SLICE = '#5B6779', INCOME = '#4ADE80';
  // Ordem fixa das cores (validada para daltonismo); a cor acompanha a categoria, nunca a posição.
  var CATS = {
    'Transporte': { c: '#3987e5', i: 'car' },
    'Alimentação': { c: '#d95926', i: 'drumstick' },
    'Mercado': { c: '#199e70', i: 'cart' },
    'Combustível': { c: '#c98500', i: 'pump' },
    'Compras': { c: '#d55181', i: 'bag' },
    'Saúde': { c: '#0ca30c', i: 'health' },
    'Assinaturas': { c: '#9085e9', i: 'play' },
    'Contas': { c: '#e66767', i: 'bulb' },
    'Lazer': { c: GRAY, i: 'ticket', fold: true },
    'Educação': { c: GRAY, i: 'book', fold: true },
    'Pix/Transferência': { c: GRAY, i: 'transfer', fold: true },
    'Outros': { c: GRAY, i: 'dots', fold: true },
    'Salário': { c: INCOME, i: 'wallet' },
    'Estorno': { c: INCOME, i: 'undo' },
    'Rendimentos': { c: INCOME, i: 'trend' }
  };
  var DONUT_ORDER = ['Transporte', 'Alimentação', 'Mercado', 'Combustível', 'Compras', 'Saúde', 'Assinaturas', 'Contas'];
  function catInfo(name, type) {
    var c = CATS[name] || CATS['Outros'];
    if (type === 'income' && name === 'Pix/Transferência') return { c: INCOME, i: 'transfer' };
    if (type === 'income' && name === 'Outros') return { c: INCOME, i: 'dots' };
    return c;
  }
  function svgIcon(name) { return '<svg viewBox="0 0 24 24">' + ICONS[name] + '</svg>'; }
  function catIco(name, type, small) {
    var c = catInfo(name, type);
    return '<span class="ico' + (small ? ' sm' : '') + '" style="background:' + rgba(c.c, .16) + ';color:' + c.c + '">' + svgIcon(c.i) + '</span>';
  }

  /* ================= Tooltip ================= */
  var tip = $('tooltip');
  function showTip(ev, html) {
    tip.innerHTML = html; tip.classList.add('show');
    var x = ev.clientX, y = ev.clientY, w = tip.offsetWidth, h = tip.offsetHeight;
    var left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
    var top = y - h - 14; if (top < 8) top = y + 18;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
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
      linkCard(r.tx);
      state.transactions.push(r.tx);
      added++;
    });
    state.ignored = state.ignored.slice(0, 100);
    save();
    return added;
  }

  /* ================= Render geral ================= */
  function render() {
    var m = cursor.toLocaleDateString('pt-BR', { month: 'long' });
    $('monthLabel').textContent = m.charAt(0).toUpperCase() + m.slice(1) + ' ' + cursor.getFullYear();
    var txs = monthTx();
    var inc = 0, out = 0;
    txs.forEach(function (t) { if (t.type === 'income') inc += t.amount; else out += t.amount; });
    $('totalIn').textContent = money(inc);
    $('totalOut').textContent = money(out);
    $('balance').textContent = money(inc - out);
    $('balance').style.color = inc - out < 0 ? 'var(--out)' : '';
    hideTip();
    if (view === 'home') renderHome(txs, out);
    if (view === 'list') renderList(txs);
    if (view === 'reports') renderReports(txs, out, inc);
    if (view === 'cards') renderCards();
    if (view === 'settings') renderSettings();
  }

  /* ---------- Cartão de permissão ---------- */
  function renderSetupCard(el, compact) {
    var on = bridge.isListenerEnabled();
    if (on && compact) { el.innerHTML = ''; el.className = 'span2'; return; }
    if (on) {
      el.className = 'card span2';
      el.innerHTML = '<div class="status"><span class="dot ok"></span><div><b>Registro automático ativo</b><div class="muted" style="margin:0">Compras e Pix dos seus bancos são anotados sozinhos.</div></div></div>' +
        '<p class="muted" style="margin-top:10px">Se parar de registrar, tire o app da economia de bateria.</p><button class="btn ghost" data-act="battery">Ajustar bateria</button>';
    } else {
      el.className = 'card setup span2';
      el.innerHTML = '<div class="card-h"><h2>Ative o registro automático</h2></div>' +
        (native ? '' : '<p class="muted"><b>Você está vendo o app no navegador</b>, com dados de exemplo. No celular Android os gastos são anotados pelas notificações do banco.</p>') +
        '<ol><li>Toque em <b>Permitir acesso</b> e ative <b>Controle de Gastos</b>.</li>' +
        '<li>Se aparecer <i>"Configuração restrita"</i>: toque em <b>Info do app</b> → menu <b>⋮</b> → <b>Permitir configurações restritas</b> e repita o passo 1.</li>' +
        '<li>Deixe as notificações do app do seu banco ligadas.</li></ol>' +
        '<div class="row"><button class="btn" data-act="perm">Permitir acesso</button><button class="btn ghost" data-act="info">Info do app</button></div>';
    }
    $$('[data-act]', el).forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.act === 'perm') bridge.openListenerSettings();
        else if (b.dataset.act === 'info') bridge.openAppSettings();
        else bridge.openBatterySettings();
      };
    });
  }

  /* ---------- Rosca (pizza) ---------- */
  function donutData(txs) {
    var by = {}, total = 0;
    txs.forEach(function (t) { if (t.type === 'expense') { by[t.category] = (by[t.category] || 0) + t.amount; total += t.amount; } });
    var slices = [];
    DONUT_ORDER.forEach(function (c) { if (by[c]) slices.push({ name: c, value: by[c], color: CATS[c].c, cats: [c] }); });
    var rest = Object.keys(by).filter(function (c) { return DONUT_ORDER.indexOf(c) < 0; });
    if (rest.length) {
      var v = rest.reduce(function (s, c) { return s + by[c]; }, 0);
      rest.sort(function (a, b) { return by[b] - by[a]; });
      slices.push({ name: rest.length === 1 ? rest[0] : 'Demais', value: v, color: OTHER_SLICE, cats: rest, detail: rest.map(function (c) { return c + ' ' + money(by[c]); }) });
    }
    return { slices: slices, total: total };
  }
  function renderDonut(el, txs) {
    var d = donutData(txs);
    if (!d.total) { el.innerHTML = '<div class="empty">Nenhum gasto neste mês.</div>'; return; }
    var r = 70, C = 2 * Math.PI * r, off = 0, gap = d.slices.length > 1 ? 1.6 : 0;
    var segs = '', hits = '';
    d.slices.forEach(function (s, i) {
      var len = s.value / d.total * C;
      var dash = Math.max(0.01, len - gap);
      var attrs = ' cx="90" cy="90" r="' + r + '" stroke-dasharray="' + dash + ' ' + (C - dash) + '" stroke-dashoffset="' + (-off) + '" data-i="' + i + '"';
      segs += '<circle class="seg"' + attrs + ' stroke="' + s.color + '"/>';
      hits += '<circle class="hit"' + attrs + '/>';
      off += len;
    });
    var legend = d.slices.map(function (s, i) {
      return '<button class="leg" data-i="' + i + '"><i style="background:' + s.color + '"></i><span>' + esc(s.name) + '</span><b>' + money(s.value) + '<em>' + pctStr(s.value, d.total) + '</em></b></button>';
    }).join('');
    el.innerHTML = '<div class="donut-wrap"><div class="donut"><svg viewBox="0 0 180 180">' + segs + hits + '</svg>' +
      '<div class="center"><small>GASTOS</small><b>' + money(d.total) + '</b></div></div><div class="legend">' + legend + '</div></div>';

    function hl(i, on) {
      $$('.seg', el).forEach(function (c) { c.classList.toggle('hl', on && +c.dataset.i === i); c.style.opacity = on && +c.dataset.i !== i ? .45 : 1; });
      $$('.leg', el).forEach(function (l) { l.classList.toggle('hl', on && +l.dataset.i === i); });
    }
    function tipFor(ev, i) {
      var s = d.slices[i];
      showTip(ev, '<b>' + money(s.value) + '</b><span><i class="k" style="background:' + s.color + '"></i>' + esc(s.name) + ' · ' + pctStr(s.value, d.total) + '</span>' +
        (s.detail ? '<div style="margin-top:4px;color:var(--muted)">' + s.detail.map(esc).join('<br>') + '</div>' : ''));
    }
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
        var s = d.slices[i];
        openList({ type: 'expense', cat: s.cats.length === 1 ? s.cats[0] : '' });
      });
    });
  }

  /* ---------- Início ---------- */
  function renderHome(txs, out) {
    renderSetupCard($('setupCard'), true);

    var ei = $('emptyImport');
    if (!state.transactions.length) {
      ei.className = 'card cta-import span2';
      ei.innerHTML = '<span class="big">' + svgIcon('trend') + '</span><div style="flex:1"><b>Comece com uma base</b>' +
        '<p>Importe o extrato do banco (OFX ou CSV) e os meses anteriores já entram lançados e categorizados.</p>' +
        '<label class="btn file">Importar extrato<input type="file" class="importInput" accept=".ofx,.qfx,.csv,.txt,*/*"></label></div>';
      bindImportInputs(ei);
    } else { ei.className = 'span2'; ei.innerHTML = ''; }

    var b = state.budget, bc = $('budgetCard');
    if (b > 0) {
      var p = out / b * 100, cls = out > b ? 'over' : p >= 80 ? 'near' : '', rest = b - out;
      bc.style.display = '';
      bc.innerHTML = '<div class="card-h"><h2>Orçamento do mês</h2><span class="budget-pct" style="color:' + (cls === 'over' ? 'var(--out)' : cls === 'near' ? 'var(--warn)' : 'var(--accent)') + '">' + Math.round(p) + '%</span></div>' +
        '<div class="bar ' + cls + '"><i style="width:' + Math.min(100, p) + '%"></i></div>' +
        '<div class="budget-meta"><span>' + money(out) + ' de ' + money(b) + '</span><span>' +
        (rest >= 0 ? 'Restam <b style="color:var(--ink)">' + money(rest) + '</b>' : '<b style="color:var(--out)">Passou ' + money(-rest) + '</b>') + '</span></div>';
    } else {
      bc.style.display = '';
      bc.innerHTML = '<div class="card-h"><h2>Orçamento do mês</h2></div><p class="muted">Defina um limite mensal para acompanhar quanto ainda pode gastar.</p><button class="btn ghost" id="goBudget">Definir orçamento</button>';
      $('goBudget').onclick = function () { go('settings'); setTimeout(function () { $('budgetInput').focus(); }, 300); };
    }

    renderDonut($('homeDonut'), txs);
    renderHomeCards();

    var recent = txs.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 6);
    $('recentList').innerHTML = recent.length ? recent.map(txRow).join('') : '<div class="empty">Nada lançado neste mês.<br>Toque em <b>+</b> para adicionar.</div>';
    bindRows($('recentList'));
  }

  function txRow(t) {
    var d = new Date(t.date);
    var when = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + (t.source === 'import' ? '' : ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    var badge = t.source === 'auto' ? '<span class="badge auto">auto</span>' : t.source === 'import' ? '<span class="badge import">extrato</span>' : '';
    var cc = t.card && cardById(t.card);
    var payTxt = cc ? ' · ' + esc(cc.name) + (t.installments > 1 ? ' ' + t.installments + 'x' : '') + (t.parcel ? ' ' + t.parcel.k + '/' + t.parcel.n : '')
      : (t.bank ? ' · ' + esc(t.bank) : '');
    return '<div class="tx" data-id="' + t.id + '">' + catIco(t.category, t.type) +
      '<div class="mid"><div class="d">' + esc(t.desc || t.category) + badge + '</div><div class="s">' + esc(t.category) + ' · ' + when + payTxt + '</div></div>' +
      '<div class="amt ' + (t.type === 'income' ? 'in' : 'out') + '">' + (t.type === 'income' ? '+ ' : '− ') + money(t.amount) + '</div></div>';
  }
  function bindRows(el) {
    $$('.tx', el).forEach(function (r) {
      r.onclick = function () { openSheet(state.transactions.find(function (t) { return t.id === r.dataset.id; })); };
    });
  }

  /* ---------- Lançamentos + filtros ---------- */
  function openList(f) {
    filters = Object.assign({ type: 'all', cat: '', merchant: '', q: '' }, f || {});
    $('search').value = filters.q;
    go('list');
  }
  function renderList(txs) {
    // Opções dos filtros a partir do mês atual
    var cats = {}, merchants = {};
    txs.forEach(function (t) {
      cats[t.category] = true;
      var k = P.merchantKey(t.desc);
      if (k && !merchants[k]) merchants[k] = t.desc;
    });
    if (filters.cat) cats[filters.cat] = true;
    var catNames = Object.keys(cats).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
    $('fltCat').innerHTML = '<option value="">Todas as categorias</option>' + catNames.map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === filters.cat ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var mk = Object.keys(merchants).sort();
    if (filters.merchant && !merchants[filters.merchant]) { mk.unshift(filters.merchant); merchants[filters.merchant] = filters.merchantLabel || filters.merchant; }
    $('fltMerchant').innerHTML = '<option value="">Todos os estabelecimentos</option>' + mk.map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === filters.merchant ? ' selected' : '') + '>' + esc(merchants[k]) + '</option>';
    }).join('');
    $('fltCat').classList.toggle('active', !!filters.cat);
    $('fltMerchant').classList.toggle('active', !!filters.merchant);
    $('fltPay').innerHTML = '<option value="">Toda forma de pagamento</option><option value="account"' + (filters.pay === 'account' ? ' selected' : '') + '>Conta / débito / Pix</option>' +
      state.cards.map(function (c) { return '<option value="' + c.id + '"' + (filters.pay === c.id ? ' selected' : '') + '>Cartão ' + esc(c.name) + '</option>'; }).join('');
    $('fltPay').style.display = state.cards.length ? '' : 'none';
    $('fltPay').classList.toggle('active', !!filters.pay);
    $$('#typeChips .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.type === filters.type); });

    var q = P.norm(filters.q).trim();
    var list = txs.filter(function (t) {
      if (filters.type !== 'all' && t.type !== filters.type) return false;
      if (filters.cat && t.category !== filters.cat) return false;
      if (filters.merchant && P.merchantKey(t.desc) !== filters.merchant) return false;
      if (filters.pay === 'account' && t.card) return false;
      if (filters.pay && filters.pay !== 'account' && t.card !== filters.pay) return false;
      if (q && P.norm(t.desc + ' ' + t.category + ' ' + (t.bank || '')).indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return b.date - a.date; });

    var sOut = 0, sIn = 0;
    list.forEach(function (t) { if (t.type === 'income') sIn += t.amount; else sOut += t.amount; });
    var active = filters.cat || filters.merchant || filters.pay || q || filters.type !== 'all';
    $('clearFilters').style.display = active ? '' : 'none';
    $('filterSum').innerHTML = '<b>' + list.length + '</b> lançamento' + (list.length === 1 ? '' : 's') +
      (sOut ? ' · gastos <b>' + money(sOut) + '</b>' : '') + (sIn ? ' · entradas <b>' + money(sIn) + '</b>' : '');

    if (!list.length) { $('fullList').innerHTML = '<div class="card empty">Nada encontrado neste mês com esses filtros.</div>'; return; }
    var html = '', lastDay = '', buf = [], dayOut = 0;
    function flush() {
      if (!buf.length) return;
      html += '<div class="day"><span>' + lastDay + '</span><span>' + (dayOut ? '− ' + money(dayOut) : '') + '</span></div><div class="card list-card">' + buf.join('') + '</div>';
      buf = []; dayOut = 0;
    }
    list.forEach(function (t) {
      var day = new Date(t.date).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
      if (day !== lastDay) { flush(); lastDay = day; }
      buf.push(txRow(t));
      if (t.type === 'expense') dayOut += t.amount;
    });
    flush();
    $('fullList').innerHTML = html;
    bindRows($('fullList'));
  }

  /* ---------- Relatórios ---------- */
  function renderReports(txs, out, inc) {
    renderDonut($('repDonut'), txs);
    renderDaily(txs);

    // Tabela por categoria
    var by = {};
    txs.forEach(function (t) {
      if (t.type !== 'expense') return;
      var o = by[t.category] || (by[t.category] = { n: 0, v: 0 });
      o.n++; o.v += t.amount;
    });
    var rows = Object.keys(by).sort(function (a, b) { return by[b].v - by[a].v; });
    $('catTable').innerHTML = rows.length ? '<table><thead><tr><th>CATEGORIA</th><th class="r">QTD</th><th class="r">TOTAL</th><th class="r">%</th></tr></thead><tbody>' +
      rows.map(function (c) {
        var p = pct(by[c].v, out);
        return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'expense', true) + '<span>' + esc(c) + '</span></div></td><td class="r">' + by[c].n +
          '</td><td class="r">' + money(by[c].v) + '</td><td class="r"><span class="pct-bar"><i style="width:' + p + '%;background:' + catInfo(c).c + '"></i></span>' + pctStr(by[c].v, out) + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td>Total</td><td class="r">' + rows.reduce(function (s, c) { return s + by[c].n; }, 0) + '</td><td class="r">' + money(out) + '</td><td class="r">100%</td></tr></tfoot></table>'
      : '<div class="empty">Sem gastos neste mês.</div>';
    $$('#catTable tbody tr').forEach(function (tr) { tr.onclick = function () { openList({ type: 'expense', cat: tr.dataset.cat }); }; });

    // Estabelecimentos
    var m = {};
    txs.forEach(function (t) {
      if (t.type !== 'expense') return;
      var k = P.merchantKey(t.desc) || P.norm(t.category);
      var o = m[k] || (m[k] = { label: t.desc || t.category, cat: t.category, n: 0, v: 0 });
      o.n++; o.v += t.amount;
    });
    var mk = Object.keys(m).sort(function (a, b) { return m[b].v - m[a].v; }).slice(0, 15);
    $('merchantTable').innerHTML = mk.length ? '<table><thead><tr><th>ESTABELECIMENTO</th><th>CATEGORIA</th><th class="r">QTD</th><th class="r">TOTAL</th></tr></thead><tbody>' +
      mk.map(function (k) {
        var o = m[k];
        return '<tr data-k="' + esc(k) + '"><td><div class="name">' + catIco(o.cat, 'expense', true) + '<span>' + esc(o.label) + '</span></div></td><td class="muted-s">' + esc(o.cat) +
          '</td><td class="r">' + o.n + '</td><td class="r">' + money(o.v) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">Sem gastos neste mês.</div>';
    $$('#merchantTable tbody tr').forEach(function (tr) {
      tr.onclick = function () { openList({ type: 'expense', merchant: tr.dataset.k, merchantLabel: m[tr.dataset.k].label }); };
    });

    // Entradas
    var bi = {};
    txs.forEach(function (t) {
      if (t.type !== 'income') return;
      var o = bi[t.category] || (bi[t.category] = { n: 0, v: 0 });
      o.n++; o.v += t.amount;
    });
    var ir = Object.keys(bi).sort(function (a, b) { return bi[b].v - bi[a].v; });
    $('incomeTable').innerHTML = ir.length ? '<table><thead><tr><th>CATEGORIA</th><th class="r">QTD</th><th class="r">TOTAL</th><th class="r">%</th></tr></thead><tbody>' +
      ir.map(function (c) {
        return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'income', true) + '<span>' + esc(c) + '</span></div></td><td class="r">' + bi[c].n +
          '</td><td class="r">' + money(bi[c].v) + '</td><td class="r">' + pctStr(bi[c].v, inc) + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td>Total</td><td></td><td class="r">' + money(inc) + '</td><td class="r">100%</td></tr></tfoot></table>'
      : '<div class="empty">Sem entradas neste mês.</div>';
    $$('#incomeTable tbody tr').forEach(function (tr) { tr.onclick = function () { openList({ type: 'income', cat: tr.dataset.cat }); }; });
  }

  function renderDaily(txs) {
    var days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    var vals = []; for (var i = 0; i < days; i++) vals.push(0);
    txs.forEach(function (t) { if (t.type === 'expense') vals[new Date(t.date).getDate() - 1] += t.amount; });
    var max = Math.max.apply(null, vals);
    var el = $('dailyChart');
    if (!max) { el.innerHTML = '<div class="empty">Sem gastos neste mês.</div>'; $('dailyAvg').textContent = ''; return; }
    var now = new Date(), isCur = sameMonth(now, cursor);
    var elapsed = isCur ? now.getDate() : days;
    var total = vals.reduce(function (a, b) { return a + b; }, 0);
    $('dailyAvg').textContent = 'média ' + money(total / elapsed) + '/dia';
    var step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
    var cols = vals.map(function (v, i) {
      var h = v / top * 100;
      var lbl = (i === 0 || (i + 1) % 5 === 0) ? '<b>' + (i + 1) + '</b>' : '';
      return '<div class="col' + (isCur && i + 1 === now.getDate() ? ' today' : '') + '" data-i="' + i + '"><i style="height:' + h + '%"></i>' + lbl + '</div>';
    }).join('');
    el.innerHTML = '<div class="daily"><div class="gl" style="top:0"><span>' + moneyShort(top) + '</span></div>' +
      '<div class="gl" style="top:calc((100% - 20px) / 2)"><span>' + moneyShort(top / 2) + '</span></div><div class="base"></div>' + cols + '</div>';
    $$('.col', el).forEach(function (c) {
      var i = +c.dataset.i;
      function t(ev) {
        var d = new Date(cursor.getFullYear(), cursor.getMonth(), i + 1);
        showTip(ev, '<b>' + money(vals[i]) + '</b><span>' + d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + '</span>');
      }
      c.addEventListener('pointermove', t);
      c.addEventListener('click', t);
      c.addEventListener('pointerleave', hideTip);
    });
  }

  /* ---------- Ajustes ---------- */
  function renderSettings() {
    renderSetupCard($('permCard'), false);
    $('budgetInput').value = state.budget ? state.budget.toFixed(2).replace('.', ',') : '';
    $('bankTags').innerHTML = P.BANKS.map(function (b) { return '<span class="tag">' + esc(b) + '</span>'; }).join('');
    $('acceptedApps').innerHTML = state.acceptedApps.length
      ? '<p class="muted" style="margin-top:6px">Outros apps aceitos (toque para remover):</p><div class="tags">' + state.acceptedApps.map(function (p) {
        return '<span class="tag x" data-pkg="' + esc(p) + '">' + esc(p) + ' ✕</span>';
      }).join('') + '</div>' : '';
    $$('[data-pkg]', $('acceptedApps')).forEach(function (el) {
      el.onclick = function () {
        if (!confirm('Parar de aceitar notificações de ' + el.dataset.pkg + '?')) return;
        state.acceptedApps = state.acceptedApps.filter(function (p) { return p !== el.dataset.pkg; });
        save(); render();
      };
    });

    // Regras aprendidas
    var keys = Object.keys(state.rules);
    $('rulesList').innerHTML = keys.length ? keys.sort().map(function (k) {
      var type = k.indexOf('income:') === 0 ? 'income' : 'expense';
      var label = state.ruleLabels[k] || k.replace(/^(expense|income):/, '');
      return '<div class="item">' + catIco(state.rules[k], type, true) + '<div class="grow"><b>' + esc(label) + '</b><div class="txt">sempre em ' + esc(state.rules[k]) +
        (type === 'income' ? ' (entrada)' : '') + '</div></div><button class="x-btn" data-k="' + esc(k) + '" aria-label="Esquecer">' + svgIcon('undo') + '</button></div>';
    }).join('') : '<div class="empty">Nenhuma ainda. Toque num lançamento e troque a categoria.</div>';
    $$('[data-k]', $('rulesList')).forEach(function (b) {
      b.onclick = function () {
        delete state.rules[b.dataset.k]; delete state.ruleLabels[b.dataset.k];
        save(); render(); toast('Regra removida');
      };
    });

    // Histórico de importações
    var imps = state.imports.slice(-5).reverse();
    $('importHistory').innerHTML = imps.length ? '<p class="muted" style="margin:14px 0 2px">Importações recentes</p>' + imps.map(function (im) {
      return '<div class="item"><div class="grow"><b>' + esc(im.file) + '</b><div class="txt">' + im.count + ' lançamentos · ' + new Date(im.at).toLocaleDateString('pt-BR') +
        '</div></div><button class="btn ghost" style="padding:7px 10px;font-size:12px" data-undo="' + im.id + '">Desfazer</button></div>';
    }).join('') : '';
    $$('[data-undo]', $('importHistory')).forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.undo, im = state.imports.find(function (x) { return x.id === id; });
        if (!confirm('Remover os ' + im.count + ' lançamentos importados de "' + im.file + '"?')) return;
        state.transactions = state.transactions.filter(function (t) { return t.batch !== id; });
        state.imports = state.imports.filter(function (x) { return x.id !== id; });
        save(); render(); toast('Importação desfeita');
      };
    });

    // Não registradas
    var ig = state.ignored.slice(0, 30);
    $('ignoredList').innerHTML = ig.length ? ig.map(function (n, i) {
      return '<div class="item"><div class="grow"><div><b>' + esc(n.app || n.pkg) + '</b> · <span class="why">' + esc(n.reason) + '</span></div>' +
        '<div class="txt">' + esc(((n.title ? n.title + ' — ' : '') + n.text).slice(0, 180)) + '</div>' +
        '<div class="acts"><button class="btn ghost" data-a="add" data-i="' + i + '">Lançar</button>' +
        (n.unknownApp ? '<button class="btn ghost" data-a="accept" data-i="' + i + '">Sempre aceitar este app</button>' : '') + '</div></div></div>';
    }).join('') : '<div class="empty">Nenhuma por enquanto.</div>';
    $$('button[data-a]', $('ignoredList')).forEach(function (b) {
      b.onclick = function () {
        var n = ig[+b.dataset.i];
        if (b.dataset.a === 'accept') {
          if (state.acceptedApps.indexOf(n.pkg) < 0) state.acceptedApps.push(n.pkg);
          var again = state.ignored.filter(function (x) { return x.pkg === n.pkg; });
          state.ignored = state.ignored.filter(function (x) { return x.pkg !== n.pkg; });
          var count = 0;
          again.forEach(function (x) {
            var r = P.parseNotification(x, { acceptedApps: state.acceptedApps, rules: state.rules });
            if (r.ok) { r.tx.id = uid(); r.tx.nid = x.id; r.tx.pkg = x.pkg; state.transactions.push(r.tx); count++; }
            else state.ignored.push(Object.assign({}, x, { reason: r.reason, unknownApp: false }));
          });
          save(); render();
          toast(count ? count + ' lançamento(s) recuperado(s)' : 'App aceito');
        } else {
          var m = (n.title + ' ' + n.text).match(/R\s?\$\s?([\d.]+(?:,\d{1,2})?)/);
          openSheet(null, { amount: m ? P.parseBRL(m[1]) : '', desc: '', date: n.time, raw: (n.title ? n.title + ' — ' : '') + n.text, fromIgnored: n.id });
        }
      };
    });

    $('testBank').innerHTML = [['com.nu.production', 'Nubank'], ['br.com.intermedium', 'Inter'], ['com.c6bank.app', 'C6 Bank'], ['com.picpay', 'PicPay'],
      ['com.itau', 'Itaú'], ['com.bradesco', 'Bradesco'], ['br.com.bb.android', 'Banco do Brasil'], ['br.com.gabba.Caixa', 'Caixa'],
      ['com.mercadopago.wallet', 'Mercado Pago'], ['com.santander.app', 'Santander']].map(function (o) {
      return '<option value="' + o[0] + '">' + o[1] + '</option>';
    }).join('');
    $('version').textContent = 'Versão ' + bridge.appVersion() + ' · dados salvos só neste aparelho';
  }

  /* ================= Sheet de lançamento ================= */
  var editing = null, formType = 'expense', sheetCat = '', origCat = '', userPickedCat = false;

  function renderCatGrid() {
    var list = formType === 'income' ? P.INCOME_CATEGORIES : P.EXPENSE_CATEGORIES;
    if (list.indexOf(sheetCat) < 0) sheetCat = list[list.length - 1];
    $('fCatGrid').innerHTML = list.map(function (c) {
      return '<button type="button" class="cat-opt' + (c === sheetCat ? ' on' : '') + '" data-c="' + esc(c) + '">' + catIco(c, formType) + '<span>' + esc(c) + '</span></button>';
    }).join('');
    $$('.cat-opt', $('fCatGrid')).forEach(function (b) {
      b.onclick = function () { sheetCat = b.dataset.c; userPickedCat = true; renderCatGrid(); updateRuleText(); };
    });
  }
  function updateRuleText() {
    var desc = $('fDesc').value.trim();
    var show = !!desc && sheetCat !== origCat;
    $('ruleWrap').style.display = show ? '' : 'none';
    if (show) $('ruleText').innerHTML = 'Sempre lançar <b>“' + esc(desc) + '”</b> em <b>' + esc(sheetCat) + '</b>';
  }
  function setFormType(t) {
    formType = t;
    $$('#typeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === t); });
    if (!userPickedCat) { sheetCat = P.guessCategory($('fDesc').value, '', t, state.rules); origCat = sheetCat; }
    renderCatGrid(); updateRuleText();
  }
  function openSheet(tx, prefill) {
    editing = tx || null;
    prefill = prefill || {};
    var t = tx || { type: 'expense', amount: prefill.amount || '', desc: prefill.desc || '', category: '', date: prefill.date || Date.now(), raw: prefill.raw || '' };
    $('sheetTitle').textContent = tx ? 'Editar lançamento' : 'Novo lançamento';
    $('fAmount').value = t.amount ? Number(t.amount).toFixed(2).replace('.', ',') : '';
    $('fDesc').value = t.desc || '';
    $('fDate').value = toInputDate(t.date);
    $('fRaw').textContent = t.raw ? 'Original: ' + t.raw : '';
    $('delBtn').style.display = tx ? '' : 'none';
    $('fRule').checked = true;
    userPickedCat = !!tx;
    sheetCat = tx ? tx.category : P.guessCategory(t.desc, t.raw || '', t.type, state.rules);
    origCat = sheetCat;
    formType = t.type;
    $$('#typeSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === t.type); });
    renderCatGrid(); updateRuleText();
    $('fPay').innerHTML = '<option value="">Conta / débito / Pix / dinheiro</option>' + state.cards.map(function (c) {
      return '<option value="' + c.id + '">Cartão ' + esc(c.name) + (c.last4 ? ' •' + esc(c.last4) : '') + '</option>';
    }).join('');
    $('fPay').value = (tx && tx.card && cardById(tx.card)) ? tx.card : '';
    $('fInst').innerHTML = '<option value="1">À vista</option>' + Array.apply(null, Array(23)).map(function (_, i) { return '<option value="' + (i + 2) + '">' + (i + 2) + 'x</option>'; }).join('');
    $('fInst').value = String((tx && tx.installments) || 1);
    updatePayRow();
    $('txForm').dataset.fromIgnored = prefill.fromIgnored || '';
    $('sheetBg').classList.add('open');
    if (!tx) setTimeout(function () { $('fAmount').focus(); }, 150);
  }
  function closeSheet() { $('sheetBg').classList.remove('open'); editing = null; }
  function updatePayRow() {
    $('payRow').style.display = state.cards.length ? '' : 'none';
    $('instWrap').style.visibility = $('fPay').value && formType === 'expense' && !(editing && editing.parcel) ? 'visible' : 'hidden';
  }
  $('fPay').addEventListener('change', updatePayRow);
  $('typeSeg').addEventListener('click', updatePayRow);

  $('typeSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setFormType(b.dataset.type); });
  $('fDesc').addEventListener('input', function () {
    if (!userPickedCat) { sheetCat = P.guessCategory($('fDesc').value, '', formType, state.rules); origCat = sheetCat; renderCatGrid(); }
    updateRuleText();
  });
  $('sheetBg').addEventListener('click', function (e) { if (e.target === $('sheetBg')) closeSheet(); });
  $('txForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var amount = P.parseBRL($('fAmount').value);
    if (!(amount > 0)) { toast('Informe um valor válido'); return; }
    var data = {
      type: formType, amount: Math.round(amount * 100) / 100,
      desc: $('fDesc').value.trim(), category: sheetCat,
      date: fromInputDate($('fDate').value, editing ? editing.date : null)
    };
    var learn = $('ruleWrap').style.display !== 'none' && $('fRule').checked && data.desc;
    var payCard = $('fPay').value;
    var inst = payCard && formType === 'expense' ? +$('fInst').value || 1 : 1;
    var msg;
    if (editing) {
      Object.assign(editing, data);
      if (payCard) { editing.card = payCard; editing.credit = true; if (!editing.parcel) editing.installments = inst; }
      else { delete editing.card; delete editing.credit; delete editing.installments; delete editing.invoiceKey; }
      if (editing.installments <= 1) delete editing.installments;
      msg = 'Lançamento atualizado';
    }
    else {
      data.id = uid(); data.source = 'manual';
      if (payCard) { data.card = payCard; data.credit = true; if (inst > 1) data.installments = inst; }
      state.transactions.push(data);
      var fromIg = $('txForm').dataset.fromIgnored;
      if (fromIg) state.ignored = state.ignored.filter(function (x) { return x.id !== fromIg; });
      msg = 'Lançamento adicionado';
      cursor = new Date(data.date); cursor.setDate(1);
    }
    if (learn) {
      var key = data.type + ':' + P.merchantKey(data.desc);
      state.rules[key] = data.category;
      state.ruleLabels[key] = data.desc;
      var n = 0;
      state.transactions.forEach(function (t) {
        if (t.type === data.type && P.merchantKey(t.desc) === P.merchantKey(data.desc) && t.category !== data.category) { t.category = data.category; n++; }
      });
      msg = 'Aprendido: “' + data.desc + '” → ' + data.category + (n ? ' (' + n + ' outros atualizados)' : '');
    }
    save(); closeSheet(); render(); toast(msg);
  });
  $('delBtn').addEventListener('click', function () {
    if (!editing || !confirm('Excluir este lançamento?')) return;
    var id = editing.id;
    state.transactions = state.transactions.filter(function (t) { return t.id !== id; });
    save(); closeSheet(); render(); toast('Lançamento excluído');
  });

  /* ================= Importação de extrato ================= */
  var pendingImport = null;
  function bindImportInputs(scope) {
    $$('.importInput', scope).forEach(function (inp) {
      inp.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            var text = I.decode(rd.result);
            pendingImport = { parsed: I.parseFile(text, f.name), file: f.name };
            $('impInvert').checked = false; $('impSkipBills').checked = true;
            var guess = '';
            if (pendingImport.parsed.kind === 'card' && state.cards.length) {
              var byBank = state.cards.filter(function (c) { return pendingImport.parsed.bank && P.norm(pendingImport.parsed.bank).indexOf(P.norm(c.bank)) >= 0; });
              guess = (byBank[0] || state.cards[0]).id;
            }
            fillImpCard(guess);
            renderImportPreview();
            $('importBg').classList.add('open');
          } catch (err) { toast(err.message || 'Não consegui ler esse arquivo'); }
        };
        rd.onerror = function () { toast('Não consegui abrir o arquivo'); };
        rd.readAsArrayBuffer(f);
        e.target.value = '';
      };
    });
  }
  function fillImpCard(selected) {
    $('impCard').innerHTML = '<option value="">Nenhum (extrato da conta)</option>' + state.cards.map(function (c) {
      return '<option value="' + c.id + '">Cartão ' + esc(c.name) + (c.last4 ? ' •' + esc(c.last4) : '') + '</option>';
    }).join('') + '<option value="__new">+ Cadastrar novo cartão…</option>';
    $('impCard').value = selected || '';
  }
  $('impCard').addEventListener('change', function () {
    if ($('impCard').value === '__new') {
      $('impCard').value = '';
      openCardSheet(null, function (c) { fillImpCard(c.id); renderImportPreview(); });
      return;
    }
    renderImportPreview();
  });
  function computeImport() {
    var res = I.toTransactions(pendingImport.parsed, { invert: $('impInvert').checked, skipBills: $('impSkipBills').checked, rules: state.rules });
    var ids = {}; state.transactions.forEach(function (t) { if (t.importId) ids[t.importId] = true; });
    var card = cardById($('impCard').value);
    if (card) {
      // Uma fatura exportada = uma fatura do cartão: todas as linhas vão para a fatura da compra mais recente
      var stmtKey = null;
      if (pendingImport.parsed.kind === 'card') {
        var maxD = 0;
        res.transactions.forEach(function (t) { if (!t.parcel || t.parcel.k === 1) maxD = Math.max(maxD, t.date); });
        if (!maxD) res.transactions.forEach(function (t) { maxD = Math.max(maxD, t.date); });
        stmtKey = C.invoiceKeyFor(card, maxD);
      }
      res.transactions.forEach(function (t) {
        t.card = card.id; t.credit = true; t.bank = card.name;
        if (stmtKey) t.invoiceKey = stmtKey;
      });
    }
    var used = {};
    var fresh = [], dups = 0;
    res.transactions.forEach(function (t) {
      if (ids[t.importId]) { dups++; return; }
      if (t.parcel) {
        // Parcela de uma compra parcelada que já foi registrada pela notificação ou à mão
        var whole = state.transactions.find(function (x) {
          return x.type === t.type && (x.installments || 1) === t.parcel.n && (!card || !x.card || x.card === card.id) &&
            Math.abs(x.amount - t.amount * t.parcel.n) <= 0.02 * t.parcel.n + 0.01;
        });
        if (whole) { dups++; return; }
      }
      var match = state.transactions.find(function (x) {
        return !used[x.id] && !x.importId && x.type === t.type && Math.abs(x.amount - t.amount) < 0.005 && sameDay(x.date, t.date);
      });
      if (match) { used[match.id] = true; dups++; return; }
      fresh.push(t);
    });
    return { fresh: fresh, dups: dups, skipped: res.skipped };
  }
  function renderImportPreview() {
    var c = computeImport(), p = pendingImport.parsed;
    var out = 0, inc = 0, nOut = 0, nIn = 0, min = Infinity, max = -Infinity;
    c.fresh.forEach(function (t) {
      if (t.type === 'expense') { out += t.amount; nOut++; } else { inc += t.amount; nIn++; }
      min = Math.min(min, t.date); max = Math.max(max, t.date);
    });
    var period = c.fresh.length ? new Date(min).toLocaleDateString('pt-BR') + ' a ' + new Date(max).toLocaleDateString('pt-BR') : '—';
    var sample = c.fresh.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 40).map(function (t) {
      t.id = t.id || 'prev'; return txRow(t);
    }).join('');
    $('importPreview').innerHTML = '<p class="muted"><b style="color:var(--ink)">' + esc(pendingImport.file) + '</b> · ' + p.format + (p.kind === 'card' ? ' · fatura de cartão' : ' · extrato de conta') + '<br>Período: ' + period + '</p>' +
      '<div class="imp-stats"><div><small>GASTOS NOVOS</small><b class="out">' + nOut + ' · ' + money(out) + '</b></div><div><small>ENTRADAS NOVAS</small><b class="in">' + nIn + ' · ' + money(inc) + '</b></div>' +
      '<div><small>JÁ EXISTIAM</small><b>' + c.dups + '</b></div><div><small>IGNORADOS</small><b>' + c.skipped + '</b></div></div>' +
      (sample ? '<div class="imp-list">' + sample + '</div>' : '<div class="empty">Nada novo para importar.</div>') +
      (p.kind === 'card' && !$('impCard').value ? '<p class="result bad" style="margin:0 0 12px">Parece uma <b>fatura de cartão</b>. Escolha o cartão abaixo (ou cadastre um) para ver a fatura e o limite.</p>' : '');
    $('impConfirm').textContent = c.fresh.length ? 'Importar ' + c.fresh.length + ' lançamentos' : 'Fechar';
    $('impConfirm').dataset.n = c.fresh.length;
  }
  function closeImport() { $('importBg').classList.remove('open'); pendingImport = null; }
  $('impInvert').onchange = renderImportPreview;
  $('impSkipBills').onchange = renderImportPreview;
  $('impCancel').onclick = closeImport;
  $('importBg').addEventListener('click', function (e) { if (e.target === $('importBg')) closeImport(); });
  $('impConfirm').onclick = function () {
    if (!pendingImport) return;
    var c = computeImport();
    if (!c.fresh.length) { closeImport(); return; }
    var batch = uid(), latest = 0;
    c.fresh.forEach(function (t) { t.id = uid(); t.batch = batch; state.transactions.push(t); latest = Math.max(latest, t.date); });
    state.imports.push({ id: batch, file: pendingImport.file, at: Date.now(), count: c.fresh.length });
    save();
    var n = c.fresh.length;
    closeImport();
    cursor = new Date(latest); cursor.setDate(1);
    go('home');
    toast(n + ' lançamentos importados');
  };
  bindImportInputs(document);

  /* ================= Cartões de crédito ================= */
  var CARD_COLORS = ['#7C3AED', '#0E7490', '#EA580C', '#BE185D', '#15803D', '#1D4ED8', '#B91C1C', '#334155'];
  var selCard = null, invKey = null;
  var STATUS_TXT = { open: 'Aberta', closed: 'Fechada', late: 'Vencida', paid: 'Paga' };

  function dm(d) { return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); }
  function invLabel(card, k) {
    var d = C.dueDate(card, k), m = d.toLocaleDateString('pt-BR', { month: 'long' });
    return m.charAt(0).toUpperCase() + m.slice(1) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function ccHTML(c, opts) {
    opts = opts || {};
    var u = C.usage(c, state.transactions);
    var pctUsed = c.limit ? Math.min(100, u.used / c.limit * 100) : 0;
    return '<' + (opts.tag || 'button') + ' class="cc' + (opts.sel ? ' sel' : '') + '" data-card="' + c.id + '" style="background:linear-gradient(135deg,' + c.color + ' 0%,' + c.color + 'CC 45%,#0A0E14 135%)">' +
      '<div class="cc-top"><div><div class="cc-bank">' + esc(c.bank || 'Cartão') + '</div><div class="cc-name">' + esc(c.name || 'Meu cartão') + '</div></div><span class="chip-ic"></span></div>' +
      '<div class="cc-num">•••• •••• •••• ' + esc(c.last4 || '••••') + '</div>' +
      '<div class="cc-bottom"><div><small>DISPONÍVEL</small><b>' + money(u.available) + '</b></div><div style="text-align:right"><small>LIMITE</small><b>' + money(c.limit) + '</b></div></div>' +
      '<div class="cc-bar"><i style="width:' + pctUsed + '%"></i></div></' + (opts.tag || 'button') + '>';
  }

  function renderHomeCards() {
    var el = $('homeCards');
    if (!state.cards.length) {
      var loose = state.transactions.filter(function (t) { return t.credit && !t.card; }).length;
      el.innerHTML = '<div class="cta-import" style="border:0;padding:0"><span class="big">' + '<svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg>' +
        '</span><div style="flex:1"><b>Cartão de crédito</b><p>Cadastre seu cartão para ver a fatura de cada mês, o limite disponível e as parcelas.' +
        (loose ? ' Já há <b style="color:var(--ink)">' + loose + ' compras no crédito</b> esperando um cartão.' : '') + '</p><button class="btn ghost" id="homeAddCard">Cadastrar cartão</button></div></div>';
      $('homeAddCard').onclick = function () { openCardSheet(null); };
      return;
    }
    el.innerHTML = '<div class="card-h"><h2>Cartões de crédito</h2><button class="link" data-go2="cards">Ver faturas</button></div>' + state.cards.map(function (c) {
      var k = C.currentKey(c), inv = C.invoices(c, state.transactions)[k], u = C.usage(c, state.transactions);
      return '<div class="home-cc" data-card="' + c.id + '"><span class="sw" style="background:linear-gradient(135deg,' + c.color + ',#0A0E14)"></span>' +
        '<div class="mid"><div><b>' + esc(c.name) + '</b></div><div>Fatura de ' + invLabel(c, k).toLowerCase() + ' · fecha ' + dm(C.closeDate(c, k)) + ' · vence ' + dm(C.dueDate(c, k)) + '</div></div>' +
        '<div class="r"><b>' + money(inv ? inv.total : 0) + '</b><small>disp. ' + money(u.available) + '</small></div></div>';
    }).join('');
    $$('[data-go2]', el).forEach(function (b) { b.onclick = function () { go('cards'); }; });
    $$('.home-cc', el).forEach(function (r) { r.onclick = function () { selCard = r.dataset.card; invKey = null; go('cards'); }; });
  }

  function renderCards() {
    var strip = $('ccStrip'), det = $('ccDetail');
    if (!selCard || !cardById(selCard)) selCard = state.cards.length ? state.cards[0].id : null;
    strip.innerHTML = state.cards.map(function (c) { return ccHTML(c, { sel: c.id === selCard }); }).join('') +
      '<button class="cc-add" id="ccAdd"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Adicionar cartão</button>';
    $$('.cc', strip).forEach(function (b) { b.onclick = function () { selCard = b.dataset.card; invKey = null; renderCards(); }; });
    $('ccAdd').onclick = function () { openCardSheet(null); };

    var card = cardById(selCard);
    if (!card) {
      det.innerHTML = '<div class="card empty">Nenhum cartão cadastrado ainda.<br>Toque em <b>Adicionar cartão</b> para começar.</div>';
      return;
    }
    var now = Date.now(), cur = C.currentKey(card, now);
    if (!invKey) invKey = cur;
    var invs = C.invoices(card, state.transactions);
    var inv = invs[invKey] || { total: 0, items: [] };
    var st = C.status(card, invKey, now);
    var u = C.usage(card, state.transactions, now);
    var loose = state.transactions.filter(function (t) { return t.credit && !t.card; });

    // Limite
    var html = '<div class="grid"><div class="card"><div class="card-h"><h2>Limite</h2><button class="link" id="ccEdit">Editar cartão</button></div>' +
      '<div class="bar ' + (u.used > card.limit ? 'over' : u.used / card.limit >= .8 ? 'near' : '') + '"><i style="width:' + Math.min(100, card.limit ? u.used / card.limit * 100 : 0) + '%"></i></div>' +
      '<div class="limit-meter"><div><small>TOTAL</small><b>' + money(card.limit) + '</b></div><div><small>USADO</small><b class="out">' + money(u.used) + '</b></div><div><small>DISPONÍVEL</small><b class="in">' + money(u.available) + '</b></div></div>' +
      '<p class="muted" style="margin:10px 0 0">Usado = faturas não pagas + parcelas futuras. Faturas vencidas contam como pagas; marque "não paga" se for o caso.</p>' +
      (loose.length ? '<div class="result bad" style="margin-top:10px">' + loose.length + ' compra(s) no crédito sem cartão definido. <button class="link" id="ccAdopt">Vincular a este cartão</button></div>' : '') + '</div>';

    // Faturas por mês
    var keys = [];
    for (var i = -6; i <= 3; i++) keys.push(C.addMonths(cur, i));
    var maxV = Math.max.apply(null, keys.map(function (k) { return invs[k] ? Math.max(0, invs[k].total) : 0; }).concat([1]));
    html += '<div class="card"><div class="card-h"><h2>Faturas por mês</h2><span class="muted-s">toque para abrir</span></div><div class="inv-chart"><div class="base"></div>' +
      keys.map(function (k) {
        var v = invs[k] ? Math.max(0, invs[k].total) : 0;
        var lbl = C.dueDate(card, k).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
        return '<div class="col' + (k === invKey ? ' sel' : '') + (k > cur ? ' future' : '') + '" data-k="' + k + '"><i style="height:' + (v / maxV * 100) + '%"></i><b>' + lbl + '</b></div>';
      }).join('') + '</div><p class="muted" style="margin:6px 0 0">Listrado = faturas futuras (parcelas já lançadas).</p></div>';

    // Fatura selecionada
    var items = inv.items.slice().sort(function (a, b) { return b.tx.date - a.tx.date; });
    var byCat = {};
    items.forEach(function (it) { if (it.amount > 0) byCat[it.tx.category] = (byCat[it.tx.category] || 0) + it.amount; });
    html += '<div class="card span2"><div class="inv-nav"><button class="icon-btn" id="invPrev" aria-label="Fatura anterior"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg></button>' +
      '<h2>Fatura de ' + invLabel(card, invKey) + '</h2><button class="icon-btn" id="invNext" aria-label="Próxima fatura"><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></button></div>' +
      '<div class="inv-total"><span class="pill ' + st + '">' + STATUS_TXT[st] + '</span><br><strong>' + money(inv.total) + '</strong></div>' +
      '<div class="inv-dates"><span>Fecha em <b style="color:var(--ink)">' + dm(C.closeDate(card, invKey)) + '</b></span><span>Vence em <b style="color:var(--ink)">' + dm(C.dueDate(card, invKey)) + '</b></span><span>' + items.length + ' lançamento' + (items.length === 1 ? '' : 's') + '</span></div>' +
      (st !== 'open' ? '<div class="inv-actions"><button class="btn ' + (st === 'paid' ? 'ghost' : '') + '" id="invPay">' + (st === 'paid' ? 'Marcar como não paga' : 'Marcar como paga') + '</button></div>' : '') +
      (Object.keys(byCat).length ? '<div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>CATEGORIA</th><th class="r">TOTAL</th><th class="r">%</th></tr></thead><tbody>' +
        Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; }).map(function (c) {
          return '<tr data-cat="' + esc(c) + '"><td><div class="name">' + catIco(c, 'expense', true) + '<span>' + esc(c) + '</span></div></td><td class="r">' + money(byCat[c]) + '</td><td class="r">' + pctStr(byCat[c], inv.total) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '') +
      '<div style="margin-top:8px">' + (items.length ? items.map(function (it) {
        var t = it.tx, lbl = it.n > 1 ? ' · parcela ' + it.k + '/' + it.n : (t.parcel ? ' · parcela ' + t.parcel.k + '/' + t.parcel.n : '');
        return '<div class="tx" data-id="' + t.id + '">' + catIco(t.category, t.type) + '<div class="mid"><div class="d">' + esc(t.desc || t.category) + '</div><div class="s">' +
          esc(t.category) + ' · ' + dm(new Date(t.date)) + lbl + '</div></div><div class="amt ' + (it.amount < 0 ? 'in' : 'out') + '">' + (it.amount < 0 ? '+ ' : '') + money(Math.abs(it.amount)) + '</div></div>';
      }).join('') : '<div class="empty">Nenhuma compra nesta fatura.</div>') + '</div></div></div>';

    det.innerHTML = html;
    $('ccEdit').onclick = function () { openCardSheet(card); };
    if ($('ccAdopt')) $('ccAdopt').onclick = function () {
      if (!confirm('Vincular ' + loose.length + ' compra(s) no crédito ao cartão ' + card.name + '?')) return;
      loose.forEach(function (t) { t.card = card.id; });
      save(); render(); toast('Compras vinculadas');
    };
    $('invPrev').onclick = function () { invKey = C.addMonths(invKey, -1); renderCards(); };
    $('invNext').onclick = function () { invKey = C.addMonths(invKey, 1); renderCards(); };
    if ($('invPay')) $('invPay').onclick = function () {
      card.paid = card.paid || {};
      card.paid[invKey] = st !== 'paid';
      save(); render(); toast(card.paid[invKey] ? 'Fatura marcada como paga' : 'Fatura marcada como não paga');
    };
    $$('.inv-chart .col', det).forEach(function (c) {
      var k = c.dataset.k;
      c.onclick = function () { invKey = k; renderCards(); };
      c.addEventListener('pointermove', function (ev) {
        showTip(ev, '<b>' + money(invs[k] ? invs[k].total : 0) + '</b><span>Fatura de ' + invLabel(card, k).toLowerCase() + ' · ' + STATUS_TXT[C.status(card, k, now)].toLowerCase() + '</span>');
      });
      c.addEventListener('pointerleave', hideTip);
    });
    $$('tbody tr', det).forEach(function (tr) { tr.onclick = function () { openList({ type: 'expense', cat: tr.dataset.cat, pay: card.id }); }; });
    bindRows(det);
  }

  /* ---------- Cadastro de cartão ---------- */
  var editingCard = null, cardAfter = null, cardColor = CARD_COLORS[0];
  function cardFromForm() {
    return {
      name: $('cName').value.trim(), bank: $('cBank').value, last4: $('cLast4').value.replace(/\D/g, '').slice(0, 4),
      limit: P.parseBRL($('cLimit').value) || 0, closeDay: +$('cClose').value || 0, dueDay: +$('cDue').value || 0, color: cardColor
    };
  }
  function updateCardPreview() {
    var f = cardFromForm(); f.id = 'preview'; f.paid = {};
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
    $('cardBg').classList.add('open');
  }
  function closeCardSheet() { $('cardBg').classList.remove('open'); editingCard = null; cardAfter = null; }
  ['cName', 'cBank', 'cLast4', 'cLimit'].forEach(function (id) { $(id).addEventListener('input', updateCardPreview); $(id).addEventListener('change', updateCardPreview); });
  $('cardBg').addEventListener('click', function (e) { if (e.target === $('cardBg')) closeCardSheet(); });
  $('cardForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = cardFromForm();
    if (!f.name) { toast('Dê um nome ao cartão'); return; }
    if (!(f.limit > 0)) { toast('Informe o limite'); return; }
    if (!(f.closeDay >= 1 && f.closeDay <= 31) || !(f.dueDay >= 1 && f.dueDay <= 31)) { toast('Dias de fechamento e vencimento: de 1 a 31'); return; }
    var card;
    if (editingCard) { card = Object.assign(editingCard, f); }
    else { card = Object.assign({ id: uid(), paid: {} }, f); state.cards.push(card); }
    var linked = 0;
    state.transactions.forEach(function (t) { var had = t.card; linkCard(t); if (!had && t.card) linked++; });
    save();
    var after = cardAfter;
    closeCardSheet();
    selCard = card.id; invKey = null;
    render();
    toast('Cartão salvo' + (linked ? ' · ' + linked + ' compra(s) vinculada(s)' : ''));
    if (after) after(card);
  });
  $('cDel').addEventListener('click', function () {
    if (!editingCard || !confirm('Excluir o cartão ' + editingCard.name + '? As compras continuam lançadas, só deixam de estar ligadas a ele.')) return;
    var id = editingCard.id;
    state.cards = state.cards.filter(function (c) { return c.id !== id; });
    state.transactions.forEach(function (t) { if (t.card === id) { delete t.card; delete t.invoiceKey; } });
    save(); closeCardSheet(); selCard = null; render(); toast('Cartão excluído');
  });

  /* ================= Navegação ================= */
  function go(v) {
    view = v;
    $$('.view').forEach(function (s) { s.classList.toggle('active', s.id === 'view-' + v); });
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.go === v); });
    $('addBtn').style.display = v === 'settings' ? 'none' : '';
    window.scrollTo(0, 0);
    render();
  }
  $$('[data-go]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.go === 'list' && !b.classList.contains('tab')) filters = { type: 'all', cat: '', merchant: '', q: '' };
      go(b.dataset.go);
    });
  });
  $('prevMonth').onclick = function () { cursor.setMonth(cursor.getMonth() - 1); render(); };
  $('nextMonth').onclick = function () { cursor.setMonth(cursor.getMonth() + 1); render(); };
  $('addBtn').onclick = function () { openSheet(null); };
  $('search').addEventListener('input', function () { filters.q = $('search').value; render(); });
  $('fltCat').addEventListener('change', function () { filters.cat = $('fltCat').value; render(); });
  $('fltMerchant').addEventListener('change', function () { filters.merchant = $('fltMerchant').value; render(); });
  $('fltPay').addEventListener('change', function () { filters.pay = $('fltPay').value; render(); });
  $('clearFilters').onclick = function () { filters = { type: 'all', cat: '', merchant: '', q: '' }; $('search').value = ''; render(); };
  $('typeChips').addEventListener('click', function (e) { var b = e.target.closest('.chip'); if (b) { filters.type = b.dataset.type; render(); } });
  document.addEventListener('pointerdown', function (e) { if (!e.target.closest('.donut, .daily')) hideTip(); });
  window.handleBack = function () {
    if ($('cardBg').classList.contains('open')) { closeCardSheet(); return true; }
    if ($('importBg').classList.contains('open')) { closeImport(); return true; }
    if ($('sheetBg').classList.contains('open')) { closeSheet(); return true; }
    if (view !== 'home') { go('home'); return true; }
    return false;
  };

  /* ================= Ajustes: ações ================= */
  $('saveBudget').onclick = function () {
    var v = P.parseBRL($('budgetInput').value);
    state.budget = v > 0 ? v : 0;
    save(); toast(state.budget ? 'Orçamento salvo: ' + money(state.budget) : 'Orçamento removido');
  };
  $('clearIgnored').onclick = function () { state.ignored = []; save(); render(); };
  $('runTest').onclick = function () {
    var text = $('testText').value.trim();
    if (!text) return;
    var r = P.parseNotification({ pkg: $('testBank').value, app: 'teste', title: '', text: text, time: Date.now() }, { rules: state.rules });
    var el = $('testResult');
    if (r.ok) {
      el.className = 'result';
      el.innerHTML = 'Seria registrado como <b>' + (r.tx.type === 'income' ? 'entrada' : 'gasto') + '</b> de <b>' + money(r.tx.amount) +
        '</b><br>Estabelecimento: <b>' + esc(r.tx.desc) + '</b> · Categoria: <b>' + esc(r.tx.category) + '</b>';
    } else {
      el.className = 'result bad';
      el.innerHTML = 'Não seria registrado: ' + esc(r.reason);
    }
  };
  function stamp() { return new Date().toISOString().slice(0, 10); }
  $('exportCsv').onclick = function () {
    var rows = [['Data', 'Tipo', 'Valor', 'Estabelecimento', 'Categoria', 'Banco', 'Origem']];
    state.transactions.slice().sort(function (a, b) { return a.date - b.date; }).forEach(function (t) {
      rows.push([new Date(t.date).toLocaleString('pt-BR'), t.type === 'income' ? 'Entrada' : 'Gasto', t.amount.toFixed(2).replace('.', ','),
        t.desc || '', t.category, t.bank || '', { auto: 'Notificação', import: 'Extrato' }[t.source] || 'Manual']);
    });
    var csv = rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
    if (!bridge.shareFile('gastos-' + stamp() + '.csv', csv, 'text/csv')) toast('Não foi possível exportar');
  };
  $('exportBackup').onclick = function () {
    if (!bridge.shareFile('backup-gastos-' + stamp() + '.json', JSON.stringify(state), 'application/json')) toast('Não foi possível exportar');
  };
  $('importBackup').onchange = function (e) {
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var data = JSON.parse(rd.result);
        if (!Array.isArray(data.transactions)) throw new Error('inválido');
        if (!confirm('Restaurar backup com ' + data.transactions.length + ' lançamentos? Os dados atuais serão substituídos.')) return;
        state = Object.assign(emptyState(), data);
        save(); render(); toast('Backup restaurado');
      } catch (err) { toast('Arquivo de backup inválido'); }
    };
    rd.readAsText(f);
    e.target.value = '';
  };

  /* ================= Eventos do Android ================= */
  window.onNativeEvent = function (type) {
    var n = processPending();
    if (n && type === 'new') toast(n === 1 ? 'Novo lançamento registrado' : n + ' novos lançamentos');
    render();
  };

  /* ================= Dados de exemplo (só no navegador) ================= */
  function seedDemo() {
    localStorage.setItem('cg-demo3', '1');
    var now = new Date(), y = now.getFullYear(), m = now.getMonth();
    function at(dOff, h) { var d = new Date(y, m, Math.max(1, now.getDate() - dOff), h || 12); return d.getTime(); }
    var s = [
      ['com.nu.production', 'Compra de R$ 32,90 APROVADA em PADARIA BELLA VISTA.', 0, 8],
      ['br.com.intermedium', 'Compra de R$ 89,90 aprovada em IFOOD *RESTAURANTE.', 1, 20],
      ['com.c6bank.app', 'Compra aprovada de R$ 18,40 em UBER *TRIP.', 1, 9],
      ['com.c6bank.app', 'Compra aprovada de R$ 24,10 em UBER *TRIP.', 3, 18],
      ['com.itau', 'Compra aprovada de R$ 210,35 em POSTO SHELL.', 2, 17],
      ['br.com.bb.android', 'Pix recebido: R$ 3.200,00 de EMPRESA EXEMPLO LTDA', 5, 9],
      ['com.nu.production', 'Compra de R$ 412,77 APROVADA em SUPERMERCADO BOM PRECO.', 4, 11],
      ['com.nu.production', 'Compra de R$ 96,30 APROVADA em ATACADAO.', 9, 16],
      ['com.nu.production', 'Compra de R$ 39,90 APROVADA em NETFLIX.COM.', 6, 3],
      ['com.nu.production', 'Compra de R$ 21,90 APROVADA em SPOTIFY.', 7, 3],
      ['com.picpay', 'Você enviou um Pix de R$ 60,00 para Ana Souza.', 7, 14],
      ['com.mercadopago.wallet', 'Pagamento de R$ 47,50 aprovado em DROGASIL', 8, 10],
      ['com.nu.production', 'Compra de R$ 159,90 APROVADA em RENNER.', 10, 15],
      ['com.bradesco', 'Pagamento de R$ 180,35 realizado para ENEL DISTRIBUICAO.', 11, 9],
      ['com.nu.production', 'Compra de R$ 58,00 APROVADA em CINEMARK.', 12, 21],
      ['com.nu.production', 'Compra de R$ 45,00 APROVADA em PIZZARIA NAPOLI.', 13, 21],
      ['com.nu.production', 'Estorno de R$ 25,90 de AMAZON recebido.', 2, 10]
    ];
    s.forEach(function (x, i) {
      var r = P.parseNotification({ pkg: x[0], app: x[0], title: '', text: x[1], time: at(x[2], x[3]) });
      if (r.ok) { r.tx.id = uid(); state.transactions.push(r.tx); }
    });
    var pc = P.parseNotification({ pkg: 'com.nu.production', app: 'Nubank', title: '', time: at(6, 19),
      text: 'Compra parcelada de R$ 1.199,00 em 6x APROVADA em MAGAZINE LUIZA para o cartão com final 1234.' });
    if (pc.ok) { pc.tx.id = uid(); state.transactions.push(pc.tx); }
    state.cards = [{ id: 'demo-nu', name: 'Nubank', bank: 'Nubank', last4: '1234', limit: 6000, closeDay: 3, dueDay: 10, color: '#7C3AED', paid: {} }];
    state.transactions.forEach(linkCard);
    state.budget = 2000;
    state.ignored = [{ id: 'demo1', pkg: 'com.nu.production', app: 'Nubank', title: 'Fatura fechada', text: 'Sua fatura fechou no valor de R$ 1.234,56.', time: now.getTime(), reason: 'fatura do cartão (as compras já são registradas uma a uma)' }];
    save();
  }

  processPending();
  render();
})();
