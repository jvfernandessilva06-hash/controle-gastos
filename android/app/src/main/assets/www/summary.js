/*
 * Resumo e análises do mês, em funções puras (testáveis no Node).
 * Recebem a lista de lançamentos (já filtrada pela conta escolhida no topo) e devolvem números e frases.
 */
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var P = isNode ? require('./parser.js') : root.GastosParser;

  var DAY = 864e5;
  /** O que conta nos totais: fora transferência entre contas, pagamento de fatura, reserva e o que o usuário excluiu. */
  function counted(t) { return !t.excluded && !t.xfer && !t.billPay && t.type !== 'saving' && t.type !== 'transfer'; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function monthStart(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function inRange(t, a, b) { return t.date >= a.getTime() && t.date < b.getTime(); }
  function addM(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
  function mKey(t) { return (P && P.merchantKey(t.desc || '')) || (P ? P.norm(t.category || '') : String(t.category || '').toLowerCase()); }

  /** Totais de um período [from, to): entradas, gastos, guardado, por categoria, por lugar, por dia. */
  function totals(txs, from, to) {
    var o = { inc: 0, out: 0, saved: 0, cats: {}, places: {}, days: {}, list: [] };
    txs.forEach(function (t) {
      if (!inRange(t, from, to)) return;
      if (t.type === 'saving') { o.saved += (t.dir || 1) * t.amount; return; }
      if (!counted(t)) return;
      if (t.type === 'income') { o.inc += t.amount; return; }
      if (t.type !== 'expense') return;
      o.out += t.amount; o.list.push(t);
      var c = o.cats[t.category] || (o.cats[t.category] = { name: t.category, v: 0, n: 0 }); c.v += t.amount; c.n++;
      var k = mKey(t), p = o.places[k] || (o.places[k] = { key: k, label: t.desc || t.category, cat: t.category, v: 0, n: 0 }); p.v += t.amount; p.n++;
      var d = new Date(t.date); d.setHours(0, 0, 0, 0);
      var dd = o.days[d.getTime()] || (o.days[d.getTime()] = { date: d.getTime(), v: 0, items: [] }); dd.v += t.amount; dd.items.push(t);
    });
    o.inc = r2(o.inc); o.out = r2(o.out); o.saved = r2(o.saved);
    return o;
  }
  function sortV(obj) { return Object.keys(obj).map(function (k) { obj[k].v = r2(obj[k].v); return obj[k]; }).sort(function (a, b) { return b.v - a.v; }); }

  /**
   * Resumo do mês de `month` (Date). now: para saber se o mês está em andamento (projeção, média por dia).
   */
  function monthSummary(txs, month, now) {
    now = now || Date.now();
    var from = monthStart(month), to = addM(from, 1), pFrom = addM(from, -1);
    var cur = totals(txs, from, to), prev = totals(txs, pFrom, from);
    var daysIn = new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate();
    var running = now >= from.getTime() && now < to.getTime();
    var elapsed = running ? new Date(now).getDate() : daysIn;
    var cats = sortV(cur.cats), places = sortV(cur.places), days = sortV(cur.days);
    cats.forEach(function (c) { c.pct = cur.out ? r2(c.v / cur.out * 100) : 0; });
    var byCount = places.slice().sort(function (a, b) { return b.n - a.n || b.v - a.v; });
    var biggest = cur.list.slice().sort(function (a, b) { return b.amount - a.amount; })[0] || null;
    var spentDays = Object.keys(cur.days).length;
    // Dia da semana em que mais gasta
    var wd = [0, 0, 0, 0, 0, 0, 0];
    cur.list.forEach(function (t) { wd[new Date(t.date).getDay()] += t.amount; });
    var topWd = wd.indexOf(Math.max.apply(null, wd));
    // Comparação por categoria com o mês anterior
    var names = {};
    Object.keys(cur.cats).concat(Object.keys(prev.cats)).forEach(function (n) { names[n] = true; });
    var changes = Object.keys(names).map(function (n) {
      var a = cur.cats[n] ? cur.cats[n].v : 0, b = prev.cats[n] ? prev.cats[n].v : 0;
      return { name: n, now: r2(a), before: r2(b), diff: r2(a - b), pct: b ? r2((a - b) / b * 100) : null };
    }).sort(function (x, y) { return y.diff - x.diff; });
    return {
      from: from.getTime(), running: running, daysIn: daysIn, elapsed: elapsed,
      inc: cur.inc, out: cur.out, left: r2(cur.inc - cur.out), saved: cur.saved,
      savedPct: cur.inc ? r2(cur.saved / cur.inc * 100) : 0,
      cats: cats, places: places, placesByCount: byCount, topDay: days[0] || null, biggest: biggest,
      prev: { inc: prev.inc, out: prev.out, diffPct: prev.out ? r2((cur.out - prev.out) / prev.out * 100) : null },
      up: changes.filter(function (c) { return c.diff > 0.005; }).slice(0, 3),
      down: changes.filter(function (c) { return c.diff < -0.005; }).reverse().slice(0, 3),
      avgDay: elapsed ? r2(cur.out / elapsed) : 0,
      projection: running && elapsed ? r2(cur.out / elapsed * daysIn) : null,
      noSpendDays: Math.max(0, elapsed - spentDays),
      topWeekday: cur.out ? topWd : -1, count: cur.list.length
    };
  }

  var WD = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  function brl(v) { return 'R$ ' + (Math.round(Math.abs(v) * 100) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function pct(v) { return String(Math.round(Math.abs(v) * 10) / 10).replace('.', ',') + '%'; }
  function monthName(ts) { return new Date(ts).toLocaleDateString('pt-BR', { month: 'long' }); }
  function dayLabel(ts) {
    var d = new Date(ts);
    return WD[d.getDay()] + ', ' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
  }

  /** O resumo em frases simples (com **negrito** em markdown simples). */
  function sentences(s) {
    var out = [], m = monthName(s.from);
    if (!s.inc && !s.out) return ['Nada lançado em ' + m + '.'];
    var verb = s.running ? 'Até agora, em ' + m + ' você ' : 'Em ' + m + ' você ';
    out.push(verb + (s.inc ? 'ganhou **' + brl(s.inc) + '** e ' : '') + 'gastou **' + brl(s.out) + '**' +
      (s.inc ? (s.left >= 0 ? ', sobrando **' + brl(s.left) + '**.' : ', faltando **' + brl(s.left) + '**.') : '.'));
    if (s.saved > 0) out.push('Você guardou **' + brl(s.saved) + '** na reserva' + (s.inc ? ' (' + pct(s.savedPct) + ' do que entrou).' : '.'));
    if (s.biggest) out.push('A maior compra foi **' + (s.biggest.desc || s.biggest.category) + '**, de **' + brl(s.biggest.amount) + '** (' + dayLabel(s.biggest.date) + ').');
    if (s.topDay) {
      var top = s.topDay.items.slice().sort(function (a, b) { return b.amount - a.amount; })[0];
      out.push('O dia em que você mais gastou foi **' + dayLabel(s.topDay.date) + ' (' + brl(s.topDay.v) + ')**' + (top && s.topDay.items.length > 1 ? ', com destaque para ' + (top.desc || top.category) + '.' : '.'));
    }
    if (s.cats.length) out.push('A categoria que mais pesou foi **' + s.cats[0].name + ' (' + pct(s.cats[0].pct) + ')**' + (s.cats[1] ? ', seguida de ' + s.cats[1].name + ' (' + pct(s.cats[1].pct) + ').' : '.'));
    var pl = s.places[0];
    if (pl) out.push('O lugar onde você mais gastou foi **' + pl.label + '**, com ' + pl.n + (pl.n === 1 ? ' compra' : ' compras') + ' e ' + brl(pl.v) + ' no total.');
    if (s.prev.diffPct != null && s.prev.out > 0) {
      var pm = monthName(s.from - 864e5 * 2);
      out.push(Math.abs(s.prev.diffPct) < 1 ? 'Você gastou quase o mesmo que em ' + pm + '.'
        : 'Em comparação com ' + pm + ', você gastou **' + pct(s.prev.diffPct) + (s.prev.diffPct < 0 ? ' a menos**.' : ' a mais**.'));
    }
    if (s.up[0] && s.up[0].diff >= 1) out.push('O que mais subiu: ' + s.up[0].name + ' (+' + brl(s.up[0].diff) + ').');
    if (s.down[0] && s.down[0].diff <= -1) out.push('O que mais caiu: ' + s.down[0].name + ' (−' + brl(s.down[0].diff) + ').');
    if (s.projection != null && s.elapsed >= 3 && s.elapsed < s.daysIn) out.push('No ritmo atual (' + brl(s.avgDay) + ' por dia), você vai gastar uns **' + brl(s.projection) + '** até o fim do mês.');
    if (s.topWeekday >= 0 && s.count >= 8) out.push('Você costuma gastar mais na **' + WD[s.topWeekday] + (s.topWeekday === 0 || s.topWeekday === 6 ? '' : '-feira') + '**. Ficou ' + s.noSpendDays + (s.noSpendDays === 1 ? ' dia' : ' dias') + ' sem gastar nada.');
    return out;
  }

  /**
   * Gastos fixos: o mesmo lugar em pelo menos 2 dos 3 meses antes de `month` (ou no próprio mês e no anterior),
   * com valor parecido (até 35% de diferença), ou das categorias de conta/assinatura.
   */
  var FIXED_CATS = /assinatura|contas|moradia|aluguel|internet|telefone|celular|educa|escola|faculdade|seguro|academia/;
  function fixedCosts(txs, month) {
    var from = monthStart(month), months = [addM(from, -2), addM(from, -1), from], per = {};
    txs.forEach(function (t) {
      if (t.type !== 'expense' || !counted(t) || t.parcel || t.installments > 1) return;
      var idx = -1;
      months.forEach(function (m, i) { if (inRange(t, m, addM(m, 1))) idx = i; });
      if (idx < 0) return;
      var k = mKey(t), o = per[k] || (per[k] = { key: k, label: t.desc || t.category, cat: t.category, m: [0, 0, 0] });
      o.m[idx] += t.amount;
    });
    var out = [];
    Object.keys(per).forEach(function (k) {
      var o = per[k], vals = o.m.filter(function (v) { return v > 0; });
      if (!vals.length) return;
      var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      var catFixed = FIXED_CATS.test(P ? P.norm(o.cat || '') : String(o.cat).toLowerCase());
      var repeats = vals.length >= 2 && max / min <= 1.35;
      if (!repeats && !(catFixed && vals.length >= 1 && o.m[2] > 0)) return;
      out.push({ key: k, label: o.label, cat: o.cat, value: r2(o.m[2] || o.m[1]), paidThisMonth: o.m[2] > 0, months: vals.length });
    });
    return out.sort(function (a, b) { return b.value - a.value; });
  }

  /** Lugar (estabelecimento): total no período, número de compras, valor médio, última compra e mês a mês (12 meses). */
  function placeReport(txs, key, month) {
    var from = monthStart(month), list = txs.filter(function (t) { return t.type === 'expense' && counted(t) && mKey(t) === key; });
    var months = [];
    for (var i = 11; i >= 0; i--) {
      var a = addM(from, -i), b = addM(a, 1);
      months.push({ from: a.getTime(), v: r2(list.reduce(function (s, t) { return inRange(t, a, b) ? s + t.amount : s; }, 0)) });
    }
    var total = r2(list.reduce(function (s, t) { return s + t.amount; }, 0));
    var last = list.slice().sort(function (a, b) { return b.date - a.date; })[0] || null;
    return { total: total, n: list.length, avg: list.length ? r2(total / list.length) : 0, last: last, months: months, label: last ? last.desc || last.category : key };
  }

  /** Texto do resumo para compartilhar (sem o negrito). */
  function shareText(s) {
    return 'Resumo de ' + monthName(s.from) + '\n\n' + sentences(s).map(function (x) { return '• ' + x.replace(/\*\*/g, ''); }).join('\n');
  }

  var api = { counted: counted, totals: totals, monthSummary: monthSummary, sentences: sentences, fixedCosts: fixedCosts, placeReport: placeReport, shareText: shareText, merchantKeyOf: mKey };
  if (isNode) module.exports = api;
  else root.GastosSummary = api;
})(this);
