/* Lê extratos bancários (OFX ou CSV) e transforma em lançamentos. */
(function (root) {
  'use strict';
  var P = (typeof module !== 'undefined' && module.exports) ? require('./parser.js') : root.GastosParser;

  /** Decodifica bytes tentando UTF-8 e caindo para Windows-1252 (comum em OFX de bancos). */
  function decode(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); } catch (e) { /* segue */ }
    try { return new TextDecoder('windows-1252').decode(bytes); } catch (e) { return new TextDecoder('latin1').decode(bytes); }
  }

  /* ---------------- OFX ---------------- */
  function ofxTag(block, tag) {
    var m = block.match(new RegExp('<' + tag + '>([^<\\r\\n]*)', 'i'));
    return m ? m[1].trim() : '';
  }
  function ofxDate(s) {
    var m = String(s).match(/^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/);
    if (!m) return NaN;
    var hasTime = m[4] && !(m[4] === '00' && (m[5] || '00') === '00');
    return new Date(+m[1], +m[2] - 1, +m[3], hasTime ? +m[4] : 12, hasTime ? +(m[5] || 0) : 0).getTime();
  }
  function parseOFX(text) {
    var bank = ofxTag(text, 'ORG') || '';
    var isCard = /<CCSTMTRS>/i.test(text);
    var blocks = text.split(/<STMTTRN>/i).slice(1);
    var lb = text.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)[\s\S]*?<DTASOF>([^<\r\n]+)/i);
    var bal = lb && !isCard ? { value: parseFloat(lb[1].trim().replace(',', '.')), date: ofxDate(lb[2].trim()) } : null;
    return {
      kind: isCard ? 'card' : 'account',
      balance: bal && isFinite(bal.value) && isFinite(bal.date) ? bal : null,
      bank: bank,
      rows: blocks.map(function (b) {
        b = b.split(/<\/STMTTRN>/i)[0];
        var amt = parseFloat(ofxTag(b, 'TRNAMT').replace(',', '.'));
        var name = ofxTag(b, 'NAME'), memo = ofxTag(b, 'MEMO');
        return {
          date: ofxDate(ofxTag(b, 'DTPOSTED')),
          amount: amt,
          desc: memo && name && memo.indexOf(name) < 0 ? name + ' - ' + memo : (memo || name),
          id: ofxTag(b, 'FITID')
        };
      }).filter(function (r) { return isFinite(r.amount) && isFinite(r.date); })
    };
  }

  /* ---------------- CSV ---------------- */
  function splitCSVLine(line, sep) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === sep) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function csvDate(s) {
    s = String(s).trim();
    var m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (m) {
      var y = +m[3]; if (y < 100) y += 2000;
      return new Date(y, +m[2] - 1, +m[1], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0).getTime();
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0).getTime();
    return NaN;
  }
  function csvAmount(s) {
    s = String(s).replace(/R\$|\s/g, '');
    if (!s) return NaN;
    var neg = /^-|^\(.*\)$|-$|D$/i.test(s);
    s = s.replace(/[()\-+DC]/gi, '');
    var v;
    if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) {
      v = s.lastIndexOf(',') > s.lastIndexOf('.') ? parseFloat(s.replace(/\./g, '').replace(',', '.')) : parseFloat(s.replace(/,/g, ''));
    } else if (s.indexOf(',') >= 0) v = parseFloat(s.replace(',', '.'));
    else v = parseFloat(s);
    return neg ? -v : v;
  }
  function findCol(headers, tests, exclude) {
    exclude = exclude || [];
    for (var t = 0; t < tests.length; t++) {
      for (var i = 0; i < headers.length; i++) {
        if (exclude.indexOf(i) < 0 && tests[t].test(headers[i])) return i;
      }
    }
    return -1;
  }
  function parseCSV(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
    var sep = (text.split(';').length > text.split(',').length) ? ';' : ',';
    // Acha a linha de cabeçalho (bancos às vezes colocam informações antes)
    var hIdx = -1, H = [];
    for (var i = 0; i < Math.min(lines.length, 30); i++) {
      var cells = splitCSVLine(lines[i], sep).map(function (c) { return P.norm(c); });
      if (cells.some(function (c) { return /^data|date/.test(c); }) && cells.some(function (c) { return /valor|amount|value|quantia/.test(c); })) {
        hIdx = i; H = cells; break;
      }
    }
    if (hIdx < 0) throw new Error('Não encontrei as colunas de data e valor no arquivo.');
    var cDate = findCol(H, [/^data$|^date$/, /^data|date/]);
    var cAmt = findCol(H, [/^valor$|^amount$|^value$/, /valor|amount|value|quantia/]);
    var used = [cDate, cAmt];
    var cDesc = findCol(H, [/descri/, /^title$|titulo/, /estabelecimento/, /historico/, /memo|nome/, /lancamento$/], used);
    var cHist = findCol(H, [/historico/, /^tipo/, /lancamento$/], used.concat([cDesc]));
    var cType = findCol(H, [/^d\/c$|^c\/d$|debito.?credito|natureza/], used);
    var cBal = findCol(H, [/^saldo$/, /^saldo/], used.concat([cDesc, cHist]));
    var isNubankCard = H.indexOf('title') >= 0 && H.indexOf('amount') >= 0;
    var rows = [];
    for (var r = hIdx + 1; r < lines.length; r++) {
      var c = splitCSVLine(lines[r], sep);
      var date = csvDate(c[cDate] || ''), amount = csvAmount(c[cAmt] || '');
      if (!isFinite(date) || !isFinite(amount) || amount === 0) continue;
      if (cType >= 0 && /^d/i.test(c[cType] || '') && amount > 0) amount = -amount;
      var desc = (c[cDesc] || '').trim(), hist = cHist >= 0 ? (c[cHist] || '').trim() : '';
      var row = { date: date, amount: amount, desc: hist && desc ? hist + ' - ' + desc : (desc || hist), id: '' };
      if (cBal >= 0) { var b = csvAmount(c[cBal] || ''); if (isFinite(b)) row.balance = b; }
      rows.push(row);
    }
    var neg = rows.filter(function (x) { return x.amount < 0; }).length;
    // Fatura de cartão: compras vêm positivas. Extrato de conta: gastos vêm negativos.
    var kind = isNubankCard || (rows.length && neg / rows.length < 0.2) ? 'card' : 'account';
    return { kind: kind, bank: '', rows: rows, balance: kind === 'account' ? csvBalance(lines.slice(0, hIdx), rows, sep) : null };
  }
  /** Saldo final da conta: linha "Saldo" antes do cabeçalho, ou a coluna Saldo do lançamento mais recente. */
  function csvBalance(pre, rows, sep) {
    if (!rows.length) return null;
    var maxD = Math.max.apply(null, rows.map(function (r) { return r.date; }));
    var fromHeader = null;
    pre.forEach(function (l) {
      var c = splitCSVLine(l, sep);
      if (c.length >= 2 && /^saldo/.test(P.norm(c[0]))) { var v = csvAmount(c[1]); if (isFinite(v)) fromHeader = v; }
    });
    if (fromHeader != null) return { value: fromHeader, date: maxD };
    var withBal = rows.filter(function (r) { return r.balance != null && r.date === maxD; });
    if (!withBal.length) return null;
    var desc = rows[0].date >= rows[rows.length - 1].date; // arquivo do mais novo para o mais antigo?
    return { value: (desc ? withBal[0] : withBal[withBal.length - 1]).balance, date: maxD };
  }

  /* ---------------- Interpretação ---------------- */
  var BILL_RE = /pagamento (de |da )?fatura|fatura (paga|cartao)|pagamento recebido|pgto fatura|pag fatura|pagto cartao|pagamento cartao/;
  var INVEST_RE = /aplicacao|resgate|rdb|cdb|poupanca|investimento|tesouro|caixinha|guardad/;
  var PREFIX_RE = /^(pix (enviado|recebido) devolvido|compra (no |com )?(cartao de )?(debito|credito)( via nupay)?|compra|pix enviado|pix recebido|transferencia (enviada|recebida)( pelo pix)?|transferencia (pix )?(enviada|recebida)|pagamento (de boleto )?(efetuado|realizado)?|pagamento|pix (enviado|recebido) para|debito automatico|deb\.? autom\.?|pix|ted|doc|compra internacional|saque)\s*[-:]?\s*/i;

  // Prefixos de maquininhas/intermediadores: "MP *LOJA", "PG *LOJA", "DL*99"...
  var MERCHANT_PREFIX = /^(mp|pg|pag|pagseguro|dl|ec|ifd|sumup|pp|stone|ton|mercpago|zp|cielo|pagbank)\s*\*\s*/i;
  /**
   * Compras no cartão vêm com nome em largura fixa: 22 letras de nome, 13 de cidade e o país.
   * "Primos Barbearia Ltda Palmas       Bra" -> "Primos Barbearia Ltda"
   */
  function stripLocation(s) {
    if (s.length >= 34 && /\s{2,}[A-Za-z]{2,3}\s*$/.test(s)) return s.slice(0, 22).trim();
    return s.replace(/\s{2,}\S.*\s{2,}[A-Za-z]{2,3}\s*$/, '').trim();
  }
  function cleanDesc(raw) {
    var parts = String(raw || '').trim().split(/\s+-\s+/);
    var first = P.norm(parts[0]).replace(/\s+/g, ' ').trim();
    var s;
    // Se a primeira parte é só o tipo da operação, o nome vem depois
    if (parts.length > 1 && PREFIX_RE.test(first) && first.replace(PREFIX_RE, '').trim() === '') s = parts[1];
    else s = parts[0].replace(PREFIX_RE, '') || parts[0];
    s = stripLocation(s.trim()).replace(MERCHANT_PREFIX, '').replace(/^\d{6,}\s*/, '').replace(/\s+/g, ' ');
    s = s.replace(/\s*\*\s*/g, ' ').replace(/[•*]{2,}.*$/, '').replace(/\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g, '').replace(/(\s+\d+)+$/, '').trim();
    if (s.length > 40) s = s.slice(0, 40).trim();
    if (s && (s === s.toUpperCase() || s === s.toLowerCase()) && /[A-Za-z]/.test(s)) s = s.toLowerCase().replace(/(^|[\s\-\/.])([a-zà-ú])/g, function (m, a, b) { return a + b.toUpperCase(); });
    return s || 'Sem descrição';
  }

  /**
   * Converte o resultado bruto em lançamentos.
   * opts: { invert, skipBills, rules }
   */
  /**
   * Pix devolvido: se acharmos o lançamento original (mesmo valor, sinal oposto, mesma pessoa/empresa),
   * os dois se anulam e nenhum entra. Sem o original (devolução parcial), vira estorno.
   */
  function pairRefunds(rows) {
    var cancel = {};
    rows.forEach(function (r, i) {
      if (!/devolvid/.test(P.norm(r.desc))) return;
      var who = P.merchantKey(cleanDesc(r.desc)), best = -1, bestGap = Infinity;
      rows.forEach(function (o, j) {
        if (j === i || cancel[j] || /devolvid/.test(P.norm(o.desc))) return;
        if (Math.abs(o.amount + r.amount) > 0.005) return;
        if (P.merchantKey(cleanDesc(o.desc)) !== who) return;
        var gap = r.date - o.date;
        if (gap < -86400000) return; // o original não pode ser depois da devolução
        if (Math.abs(gap) < bestGap) { bestGap = Math.abs(gap); best = j; }
      });
      if (best >= 0) { cancel[i] = true; cancel[best] = true; }
    });
    return cancel;
  }

  function toTransactions(parsed, opts) {
    opts = opts || {};
    var out = [], skipped = 0, cancelled = 0;
    var cancel = pairRefunds(parsed.rows);
    parsed.rows.forEach(function (r, idx) {
      var full = P.norm(r.desc);
      if (cancel[idx]) { cancelled++; return; }
      if (opts.skipBills !== false && BILL_RE.test(full)) { skipped++; return; }
      // Aplicação / resgate: não é gasto nem entrada, é dinheiro guardado (ou tirado) da reserva
      if (parsed.kind !== 'card' && INVEST_RE.test(full)) {
        var outOfAccount = opts.invert ? r.amount > 0 : r.amount < 0;
        out.push({
          type: 'saving', dir: outOfAccount ? 1 : -1,
          amount: Math.round(Math.abs(r.amount) * 100) / 100,
          desc: /porq/.test(full) ? 'Meu Porquinho' : cleanDesc(r.desc),
          category: 'Reserva de emergência',
          date: r.date, bank: parsed.bank || 'Extrato', source: 'import',
          importId: r.id ? 'ofx:' + r.id : 'csv:' + r.date + ':' + r.amount + ':' + P.norm(r.desc).slice(0, 40),
          raw: String(r.desc).slice(0, 200)
        });
        return;
      }
      var expenseIsPositive = parsed.kind === 'card';
      if (opts.invert) expenseIsPositive = !expenseIsPositive;
      var isExpense = expenseIsPositive ? r.amount > 0 : r.amount < 0;
      var type = isExpense ? 'expense' : 'income';
      var pm = String(r.desc).match(/parcela\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i) || String(r.desc).match(/\s(\d{1,2})\/(\d{1,2})\s*$/);
      var rawDesc = String(r.desc).replace(/\s*-?\s*parcela\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}/i, '').replace(/\s\d{1,2}\/\d{1,2}\s*$/, '');
      var desc = cleanDesc(rawDesc);
      var person = /pix|transferencia|ted|doc/.test(full) && !/compra/.test(full);
      var extra = {};
      if (parsed.kind === 'card') extra.credit = true;
      if (pm && +pm[2] > 1 && +pm[1] <= +pm[2]) extra.parcel = { k: +pm[1], n: +pm[2] };
      out.push({
        type: type,
        amount: Math.round(Math.abs(r.amount) * 100) / 100,
        desc: desc,
        category: /devolvid/.test(full) && type === 'income' ? 'Estorno' : P.guessCategory(desc, r.desc, type, opts.rules, person),
        date: r.date,
        bank: parsed.bank || 'Extrato',
        source: 'import',
        importId: r.id ? 'ofx:' + r.id : 'csv:' + r.date + ':' + r.amount + ':' + P.norm(r.desc).slice(0, 40),
        raw: String(r.desc).slice(0, 200),
        credit: extra.credit,
        parcel: extra.parcel
      });
      if (!extra.credit) delete out[out.length - 1].credit;
      if (!extra.parcel) delete out[out.length - 1].parcel;
    });
    return { transactions: out, skipped: skipped, cancelled: cancelled };
  }

  function parseFile(text, fileName) {
    var isOFX = /\.ofx$|\.qfx$/i.test(fileName || '') || /<OFX>|OFXHEADER/i.test(text.slice(0, 2000));
    var parsed = isOFX ? parseOFX(text) : parseCSV(text);
    parsed.format = isOFX ? 'OFX' : 'CSV';
    if (!parsed.rows.length) throw new Error('Nenhum lançamento encontrado no arquivo.');
    return parsed;
  }

  var api = { decode: decode, parseFile: parseFile, parseOFX: parseOFX, parseCSV: parseCSV, toTransactions: toTransactions, cleanDesc: cleanDesc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GastosImporter = api;
})(this);
