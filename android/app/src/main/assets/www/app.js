(function () {
  'use strict';
  var P = window.GastosParser;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Ponte com o Android (ou modo demonstração no navegador) ---------- */
  var native = typeof window.Android !== 'undefined';
  var bridge = native ? window.Android : {
    loadData: function () { return localStorage.getItem('cg-data'); },
    saveData: function (s) { localStorage.setItem('cg-data', s); return true; },
    takePending: function () { return '[]'; },
    isListenerEnabled: function () { return false; },
    openListenerSettings: function () { toast('Disponível só no app Android'); },
    openAppSettings: function () { toast('Disponível só no app Android'); },
    openBatterySettings: function () { toast('Disponível só no app Android'); },
    appVersion: function () { return 'demo'; },
    shareFile: function (name, content, mime) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([content], { type: mime }));
      a.download = name; a.click();
      return true;
    }
  };

  /* ---------- Estado ---------- */
  var state = { version: 1, transactions: [], ignored: [], rules: {}, acceptedApps: [], budget: 0 };
  try {
    var raw = bridge.loadData();
    if (raw) state = Object.assign(state, JSON.parse(raw));
  } catch (e) { /* mantém estado vazio */ }
  if (!native && !state.transactions.length && !localStorage.getItem('cg-demo')) seedDemo();

  function save() { bridge.saveData(JSON.stringify(state)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  var view = 'home';
  var cursor = new Date(); cursor.setDate(1);
  var listType = 'all';
  var editing = null;
  var formType = 'expense';

  /* ---------- Utilidades ---------- */
  var fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function money(v) { return fmt.format(v || 0); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sameMonth(ts, d) { var x = new Date(ts); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth(); }
  function monthTx() { return state.transactions.filter(function (t) { return sameMonth(t.date, cursor); }); }
  function toInputDate(ts) { var d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function fromInputDate(s, keepTs) {
    var parts = s.split('-'); var d = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    var k = keepTs ? new Date(keepTs) : new Date();
    d.setHours(k.getHours(), k.getMinutes(), k.getSeconds());
    return d.getTime();
  }
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  var CAT_STYLE = {
    'Alimentação': ['🍔', '#FDE8D7'], 'Mercado': ['🛒', '#E3F1DF'], 'Transporte': ['🚗', '#DDEBFA'],
    'Combustível': ['⛽', '#FBE4E4'], 'Saúde': ['💊', '#E5F4F1'], 'Contas': ['💡', '#FFF3C9'],
    'Assinaturas': ['📺', '#EDE4FA'], 'Compras': ['🛍️', '#FAE3EF'], 'Lazer': ['🎬', '#E2F0FB'],
    'Educação': ['📚', '#EFEBDF'], 'Pix/Transferência': ['↗️', '#E6ECEB'], 'Outros': ['•', '#EEEDE8'],
    'Salário': ['💰', '#DCF5E3'], 'Estorno': ['↩️', '#DCF5E3'], 'Rendimentos': ['📈', '#DCF5E3']
  };
  function catIco(c) { var s = CAT_STYLE[c] || CAT_STYLE['Outros']; return '<span class="ico" style="background:' + s[1] + '">' + s[0] + '</span>'; }

  /* ---------- Processa notificações capturadas ---------- */
  function processPending() {
    var items;
    try { items = JSON.parse(bridge.takePending() || '[]'); } catch (e) { items = []; }
    if (!items.length) return 0;
    var added = 0;
    items.forEach(function (n) {
      if (state.transactions.some(function (t) { return t.nid === n.id; })) return;
      var r = P.parseNotification(n, { acceptedApps: state.acceptedApps, rules: state.rules });
      if (!r.ok) {
        // Ignora conversas de apps desconhecidos sem guardar (privacidade), exceto se parecer transação
        if (r.unknownApp && !/compra|pix|pagamento|transfer|debito|credito|recebe/.test(P.norm(n.title + ' ' + n.text))) return;
        state.ignored.unshift({ id: n.id, pkg: n.pkg, app: n.app, title: n.title, text: n.text, time: n.time, reason: r.reason, unknownApp: !!r.unknownApp });
        return;
      }
      var tx = r.tx;
      // Duplicata: mesmo valor e tipo em até 3 minutos (ex.: banco manda 2 avisos da mesma compra)
      var dup = state.transactions.some(function (t) {
        return t.source === 'auto' && t.type === tx.type && Math.abs(t.amount - tx.amount) < 0.005 && Math.abs(t.date - tx.date) < 180000;
      });
      if (dup) return;
      tx.id = uid(); tx.nid = n.id; tx.pkg = n.pkg;
      state.transactions.push(tx);
      added++;
    });
    state.ignored = state.ignored.slice(0, 100);
    save();
    return added;
  }

  /* ---------- Render ---------- */
  function render() {
    var mName = cursor.toLocaleDateString('pt-BR', { month: 'long' });
    var label = mName.charAt(0).toUpperCase() + mName.slice(1) + ' ' + cursor.getFullYear();
    $('monthLabel').textContent = label;
    var txs = monthTx();
    var inc = 0, out = 0;
    txs.forEach(function (t) { if (t.type === 'income') inc += t.amount; else out += t.amount; });
    $('totalIn').textContent = money(inc);
    $('totalOut').textContent = money(out);
    $('balance').textContent = money(inc - out);

    if (view === 'home') renderHome(txs, out);
    if (view === 'list') renderList(txs);
    if (view === 'settings') renderSettings();
  }

  function renderSetupCard(targetId, compact) {
    var on = bridge.isListenerEnabled();
    var el = $(targetId);
    if (on && compact) { el.innerHTML = ''; return; }
    if (on) {
      el.className = 'card';
      el.innerHTML = '<div class="status"><span class="dot ok"></span><div><b>Registro automático ativo</b><div class="muted" style="margin:0">Compras e Pix dos seus bancos são anotados sozinhos.</div></div></div>' +
        '<p class="muted" style="margin-top:10px">Se parar de registrar, desative a economia de bateria para este app.</p>' +
        '<button class="btn ghost" id="batBtn">Ajustar bateria</button>';
      $('batBtn').onclick = function () { bridge.openBatterySettings(); };
      return;
    }
    el.className = 'card setup';
    el.innerHTML = '<h2>Ative o registro automático</h2>' +
      (native ? '' : '<p class="muted"><b>Você está vendo a demonstração no navegador.</b> No app Android os gastos são anotados pelas notificações do banco.</p>') +
      '<ol>' +
      '<li>Toque em <b>Permitir acesso</b> e ative <b>Controle de Gastos</b>.</li>' +
      '<li>Se aparecer <i>"Configuração restrita"</i>: toque em <b>Abrir info do app</b>, depois no menu <b>⋮</b> → <b>Permitir configurações restritas</b>, e volte ao passo 1.</li>' +
      '<li>Deixe as notificações do app do seu banco ligadas.</li>' +
      '</ol>' +
      '<div class="row"><button class="btn" id="permBtn">Permitir acesso</button><button class="btn ghost" id="infoBtn">Abrir info do app</button></div>';
    $('permBtn').onclick = function () { bridge.openListenerSettings(); };
    $('infoBtn').onclick = function () { bridge.openAppSettings(); };
  }

  function renderHome(txs, out) {
    renderSetupCard('setupCard', true);

    var b = state.budget;
    var bc = $('budgetCard');
    if (b > 0) {
      var pct = Math.min(100, out / b * 100);
      var cls = out > b ? 'over' : pct >= 80 ? 'near' : '';
      var rest = b - out;
      bc.style.display = '';
      bc.innerHTML = '<div class="card-h"><h2>Orçamento do mês</h2><span class="muted" style="margin:0">' + Math.round(out / b * 100) + '%</span></div>' +
        '<div class="bar ' + cls + '"><i style="width:' + pct + '%"></i></div>' +
        '<div class="budget-meta"><span>' + money(out) + ' de ' + money(b) + '</span><span>' +
        (rest >= 0 ? 'Restam ' + money(rest) : '<b style="color:var(--out)">Passou ' + money(-rest) + '</b>') + '</span></div>';
    } else {
      bc.style.display = 'none';
    }

    var byCat = {};
    txs.forEach(function (t) { if (t.type === 'expense') byCat[t.category] = (byCat[t.category] || 0) + t.amount; });
    var cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
    var max = cats.length ? byCat[cats[0]] : 1;
    $('catList').innerHTML = cats.length ? cats.map(function (c) {
      return '<div class="cat">' + catIco(c) + '<span class="name">' + esc(c) + '</span><span class="val">' + money(byCat[c]) + '</span>' +
        '<div class="bar"><i style="width:' + (byCat[c] / max * 100) + '%"></i></div></div>';
    }).join('') : '<div class="empty">Nenhum gasto neste mês ainda.</div>';

    var recent = txs.slice().sort(function (a, b) { return b.date - a.date; }).slice(0, 6);
    $('recentList').innerHTML = recent.length ? recent.map(txRow).join('') : '<div class="empty">Seus lançamentos aparecem aqui.<br>Toque em <b>+</b> para adicionar um manualmente.</div>';
    bindRows($('recentList'));
  }

  function txRow(t) {
    var d = new Date(t.date);
    var sub = esc(t.category) + ' · ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' +
      d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + (t.bank ? ' · ' + esc(t.bank) : '');
    return '<div class="tx" data-id="' + t.id + '">' + catIco(t.category) +
      '<div class="mid"><div class="d">' + esc(t.desc || t.category) + (t.source === 'auto' ? '<span class="auto">auto</span>' : '') + '</div><div class="s">' + sub + '</div></div>' +
      '<div class="amt ' + (t.type === 'income' ? 'in' : 'out') + '">' + (t.type === 'income' ? '+ ' : '− ') + money(t.amount) + '</div></div>';
  }
  function bindRows(el) {
    el.querySelectorAll('.tx').forEach(function (r) {
      r.onclick = function () { openSheet(state.transactions.find(function (t) { return t.id === r.dataset.id; })); };
    });
  }

  function renderList(txs) {
    var q = P.norm($('search').value).trim();
    var list = txs.filter(function (t) {
      if (listType !== 'all' && t.type !== listType) return false;
      if (q && P.norm(t.desc + ' ' + t.category + ' ' + (t.bank || '')).indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return b.date - a.date; });
    if (!list.length) { $('fullList').innerHTML = '<div class="card empty">Nada encontrado neste mês.</div>'; return; }
    var html = '', lastDay = '', buf = [];
    function flush() { if (buf.length) html += '<div class="card list-card">' + buf.join('') + '</div>'; buf = []; }
    list.forEach(function (t) {
      var day = new Date(t.date).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
      if (day !== lastDay) { flush(); html += '<div class="day">' + day + '</div>'; lastDay = day; }
      buf.push(txRow(t));
    });
    flush();
    $('fullList').innerHTML = html;
    bindRows($('fullList'));
  }

  function renderSettings() {
    renderSetupCard('permCard', false);
    $('budgetInput').value = state.budget ? state.budget.toFixed(2).replace('.', ',') : '';
    $('bankTags').innerHTML = P.BANKS.map(function (b) { return '<span class="tag">' + esc(b) + '</span>'; }).join('');
    $('acceptedApps').innerHTML = state.acceptedApps.length
      ? '<p class="muted" style="margin-top:6px">Outros apps aceitos:</p><div class="tags">' + state.acceptedApps.map(function (p) {
        return '<span class="tag" data-pkg="' + esc(p) + '">' + esc(p) + ' ✕</span>';
      }).join('') + '</div>' : '';
    $('acceptedApps').querySelectorAll('[data-pkg]').forEach(function (el) {
      el.onclick = function () {
        if (!confirm('Parar de aceitar notificações de ' + el.dataset.pkg + '?')) return;
        state.acceptedApps = state.acceptedApps.filter(function (p) { return p !== el.dataset.pkg; });
        save(); render();
      };
    });

    var ig = state.ignored.slice(0, 30);
    $('ignoredList').innerHTML = ig.length ? ig.map(function (n, i) {
      return '<div class="ign"><div><b>' + esc(n.app || n.pkg) + '</b> · <span class="why">' + esc(n.reason) + '</span></div>' +
        '<div class="txt">' + esc((n.title ? n.title + ' — ' : '') + n.text).slice(0, 180) + '</div>' +
        '<div class="acts"><button class="btn ghost" data-act="add" data-i="' + i + '">Lançar</button>' +
        (n.unknownApp ? '<button class="btn ghost" data-act="accept" data-i="' + i + '">Sempre aceitar este app</button>' : '') +
        '</div></div>';
    }).join('') : '<div class="empty">Nenhuma por enquanto.</div>';
    $('ignoredList').querySelectorAll('button').forEach(function (b) {
      b.onclick = function () {
        var n = ig[+b.dataset.i];
        if (b.dataset.act === 'accept') {
          if (state.acceptedApps.indexOf(n.pkg) < 0) state.acceptedApps.push(n.pkg);
          // Reprocessa as ignoradas desse app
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
          openSheet(null, {
            amount: m ? P.parseBRL(m[1]) : '', desc: n.title || n.app, date: n.time, raw: (n.title ? n.title + ' — ' : '') + n.text,
            fromIgnored: n.id
          });
        }
      };
    });

    $('testBank').innerHTML = [['com.nu.production', 'Nubank'], ['br.com.intermedium', 'Inter'], ['com.c6bank.app', 'C6 Bank'],
      ['com.picpay', 'PicPay'], ['com.itau', 'Itaú'], ['com.bradesco', 'Bradesco'], ['br.com.bb.android', 'Banco do Brasil'],
      ['br.com.gabba.Caixa', 'Caixa'], ['com.mercadopago.wallet', 'Mercado Pago']].map(function (o) {
      return '<option value="' + o[0] + '">' + o[1] + '</option>';
    }).join('');
    $('version').textContent = 'Versão ' + bridge.appVersion() + ' · dados salvos só neste aparelho';
  }

  /* ---------- Sheet (adicionar / editar) ---------- */
  function fillCats(type, selected) {
    var list = type === 'income' ? P.INCOME_CATEGORIES : P.EXPENSE_CATEGORIES;
    $('fCat').innerHTML = list.map(function (c) { return '<option' + (c === selected ? ' selected' : '') + '>' + c + '</option>'; }).join('');
  }
  function setFormType(t) {
    formType = t;
    $('typeSeg').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.type === t); });
    fillCats(t, $('fCat').value);
  }
  function openSheet(tx, prefill) {
    editing = tx || null;
    prefill = prefill || {};
    var t = tx || { type: 'expense', amount: prefill.amount || '', desc: prefill.desc || '', category: '', date: prefill.date || Date.now(), raw: prefill.raw || '' };
    $('sheetTitle').textContent = tx ? 'Editar lançamento' : 'Novo lançamento';
    setFormType(t.type);
    fillCats(t.type, t.category || (tx ? '' : P.guessCategory(t.desc, t.raw || '', t.type, state.rules)));
    $('fAmount').value = t.amount ? Number(t.amount).toFixed(2).replace('.', ',') : '';
    $('fDesc').value = t.desc || '';
    $('fDate').value = toInputDate(t.date);
    $('fRaw').textContent = t.raw ? 'Notificação: ' + t.raw : '';
    $('delBtn').style.display = tx ? '' : 'none';
    $('ruleWrap').style.display = 'none';
    $('txForm').dataset.fromIgnored = prefill.fromIgnored || '';
    $('sheetBg').classList.add('open');
    if (!tx) setTimeout(function () { $('fAmount').focus(); }, 150);
  }
  function closeSheet() { $('sheetBg').classList.remove('open'); editing = null; }

  $('typeSeg').addEventListener('click', function (e) { if (e.target.dataset.type) setFormType(e.target.dataset.type); });
  $('fCat').addEventListener('change', function () {
    $('ruleWrap').style.display = editing && editing.source === 'auto' && $('fDesc').value.trim() ? '' : 'none';
  });
  $('sheetBg').addEventListener('click', function (e) { if (e.target === $('sheetBg')) closeSheet(); });
  $('txForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var amount = P.parseBRL($('fAmount').value);
    if (!(amount > 0)) { toast('Informe um valor válido'); return; }
    var data = {
      type: formType, amount: Math.round(amount * 100) / 100,
      desc: $('fDesc').value.trim(), category: $('fCat').value,
      date: fromInputDate($('fDate').value, editing ? editing.date : null)
    };
    if (editing) {
      var catChanged = editing.category !== data.category;
      Object.assign(editing, data);
      if (catChanged && $('fRule').checked && $('ruleWrap').style.display !== 'none' && data.desc) {
        var key = P.norm(data.desc).trim();
        state.rules[key] = data.category;
        state.transactions.forEach(function (t) { if (P.norm(t.desc).trim() === key && t.type === data.type) t.category = data.category; });
      }
      toast('Lançamento atualizado');
    } else {
      data.id = uid(); data.source = 'manual';
      state.transactions.push(data);
      var fromIg = $('txForm').dataset.fromIgnored;
      if (fromIg) state.ignored = state.ignored.filter(function (x) { return x.id !== fromIg; });
      toast('Lançamento adicionado');
      cursor = new Date(data.date); cursor.setDate(1);
    }
    save(); closeSheet(); render();
  });
  $('delBtn').addEventListener('click', function () {
    if (!editing || !confirm('Excluir este lançamento?')) return;
    var id = editing.id;
    state.transactions = state.transactions.filter(function (t) { return t.id !== id; });
    save(); closeSheet(); render(); toast('Lançamento excluído');
  });

  /* ---------- Navegação ---------- */
  function go(v) {
    view = v;
    document.querySelectorAll('.view').forEach(function (s) { s.classList.toggle('active', s.id === 'view-' + v); });
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.go === v); });
    $('addBtn').style.display = v === 'settings' ? 'none' : '';
    window.scrollTo(0, 0);
    render();
  }
  document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { go(b.dataset.go); }); });
  $('prevMonth').onclick = function () { cursor.setMonth(cursor.getMonth() - 1); render(); };
  $('nextMonth').onclick = function () { cursor.setMonth(cursor.getMonth() + 1); render(); };
  $('addBtn').onclick = function () { openSheet(null); };
  $('search').addEventListener('input', render);
  $('typeChips').addEventListener('click', function (e) {
    if (!e.target.dataset.type) return;
    listType = e.target.dataset.type;
    $('typeChips').querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c === e.target); });
    render();
  });
  window.handleBack = function () {
    if ($('sheetBg').classList.contains('open')) { closeSheet(); return true; }
    if (view !== 'home') { go('home'); return true; }
    return false;
  };

  /* ---------- Ajustes ---------- */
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
      el.innerHTML = '✅ Seria registrado como <b>' + (r.tx.type === 'income' ? 'entrada' : 'gasto') + '</b> de <b>' + money(r.tx.amount) +
        '</b><br>Descrição: <b>' + esc(r.tx.desc) + '</b> · Categoria: <b>' + esc(r.tx.category) + '</b>';
    } else {
      el.className = 'result bad';
      el.innerHTML = '⚠️ Não seria registrado: ' + esc(r.reason);
    }
  };
  function stamp() { return new Date().toISOString().slice(0, 10); }
  $('exportCsv').onclick = function () {
    var rows = [['Data', 'Tipo', 'Valor', 'Descrição', 'Categoria', 'Banco', 'Origem']];
    state.transactions.slice().sort(function (a, b) { return a.date - b.date; }).forEach(function (t) {
      rows.push([new Date(t.date).toLocaleString('pt-BR'), t.type === 'income' ? 'Entrada' : 'Gasto',
        t.amount.toFixed(2).replace('.', ','), t.desc || '', t.category, t.bank || '', t.source === 'auto' ? 'Automático' : 'Manual']);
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
        state = Object.assign({ version: 1, transactions: [], ignored: [], rules: {}, acceptedApps: [], budget: 0 }, data);
        save(); render(); toast('Backup restaurado');
      } catch (err) { toast('Arquivo de backup inválido'); }
    };
    rd.readAsText(f);
    e.target.value = '';
  };

  /* ---------- Eventos do Android ---------- */
  window.onNativeEvent = function (type) {
    var n = processPending();
    if (n && type === 'new') toast(n === 1 ? 'Novo lançamento registrado' : n + ' novos lançamentos');
    render();
  };

  /* ---------- Demonstração no navegador ---------- */
  function seedDemo() {
    localStorage.setItem('cg-demo', '1');
    var now = new Date();
    var samples = [
      ['com.nu.production', 'Compra aprovada', 'Compra de R$ 32,90 APROVADA em PADARIA BELLA VISTA para o cartão com final 1234.', 0],
      ['br.com.intermedium', 'Compra no crédito', 'Compra de R$ 89,90 aprovada no cartão final 5678 em IFOOD *RESTAURANTE.', 1],
      ['com.c6bank.app', 'C6 Bank', 'Compra aprovada de R$ 18,40 em UBER *TRIP no cartão final 9999.', 1],
      ['com.itau', 'Itaú', 'Compra aprovada no seu cartão final 4321 de R$ 210,35 em POSTO SHELL.', 2],
      ['br.com.bb.android', 'BB', 'Pix recebido: R$ 3.200,00 de EMPRESA EXEMPLO LTDA', 3],
      ['com.nu.production', 'Compra aprovada', 'Compra de R$ 412,77 APROVADA em SUPERMERCADO BOM PRECO para o cartão com final 1234.', 4],
      ['com.nu.production', 'Compra aprovada', 'Compra de R$ 39,90 APROVADA em NETFLIX.COM para o cartão com final 1234.', 6],
      ['com.picpay', 'PicPay', 'Você enviou um Pix de R$ 60,00 para Ana Souza.', 7],
      ['com.mercadopago.wallet', 'Mercado Pago', 'Pagamento de R$ 47,50 aprovado em DROGASIL', 8]
    ];
    samples.forEach(function (s, i) {
      var r = P.parseNotification({ pkg: s[0], app: s[0], title: s[1], text: s[2], time: now.getTime() - s[3] * 86400000 - i * 3600000 });
      if (r.ok) { r.tx.id = uid(); state.transactions.push(r.tx); }
    });
    state.budget = 2500;
    state.ignored = [{ id: 'demo1', pkg: 'com.nu.production', app: 'Nubank', title: 'Fatura fechada', text: 'Sua fatura fechou no valor de R$ 1.234,56.', time: now.getTime(), reason: 'fatura do cartão (as compras já são registradas uma a uma)' }];
    save();
  }

  processPending();
  render();
})();
