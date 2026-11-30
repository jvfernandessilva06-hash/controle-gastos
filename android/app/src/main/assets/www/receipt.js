/* Lê o texto de um comprovante (Pix, transferência, boleto) compartilhado com o app. Funções puras. */
(function (root) {
  'use strict';
  var P = typeof module !== 'undefined' && module.exports ? require('./parser.js') : root.GastosParser;

  var MONTHS = { jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11 };
  var DEST_RE = /^(destino|destinat[aá]rio|quem recebeu|recebedor|favorecido|benefici[aá]rio|dados do recebedor|dados de quem recebeu|para|pago para|enviado para|transferido para)\b[\s:]*/i;
  var ORIG_RE = /^(origem|quem pagou|pagador|dados do pagador|dados de quem pagou|remetente|de|enviado por|pago por)\b[\s:]*/i;
  // Linhas que são rótulos/dados, não nomes de pessoa ou loja
  var NOT_NAME_RE = /^(nome|cpf|cnpj|cpf\/cnpj|institui[cç][aã]o|banco|ag[eê]ncia|conta|chave|tipo|valor|data|hor[aá]rio|id|identificador|c[oó]digo|autentica|n[uú]mero|descri[cç][aã]o|mensagem|ispb|documento|situa[cç][aã]o|status|comprovante|pix|transfer[eê]ncia)\b/i;
  var BANK_ALIASES = [
    [/nu ?pagamentos|nubank|\bnu\b/, 'Nubank'], [/banco inter|intermedium|\binter\b/, 'Inter'], [/\bc6\b/, 'C6 Bank'], [/picpay/, 'PicPay'],
    [/itau/, 'Itaú'], [/bradesco/, 'Bradesco'], [/banco do brasil|\bbb\b/, 'Banco do Brasil'], [/caixa econ|\bcaixa\b/, 'Caixa'],
    [/mercado ?pago/, 'Mercado Pago'], [/santander/, 'Santander']
  ];

  function amountsIn(s) {
    var re = /R\s?\$\s?-?\s?(\d{1,3}(?:\.\d{3})+(?:,\d{2})|\d+(?:,\d{2}))/gi, m, out = [];
    while ((m = re.exec(s))) out.push(P.parseBRL(m[1]));
    return out;
  }
  function bankIn(s) {
    var n = P.norm(s);
    for (var i = 0; i < BANK_ALIASES.length; i++) if (BANK_ALIASES[i][0].test(n)) return BANK_ALIASES[i][1];
    return null;
  }
  function looksLikeName(s) {
    s = String(s || '').trim();
    if (s.length < 3 || NOT_NAME_RE.test(s) || /r\s?\$/i.test(s)) return false;
    if (DEST_RE.test(s) || ORIG_RE.test(s)) return false;
    var letters = (s.match(/[A-Za-zÀ-ú]/g) || []).length, digits = (s.match(/\d/g) || []).length;
    return letters >= 3 && digits <= 2 && !/[•*]{2,}|@/.test(s);
  }
  function cleanName(s) {
    s = String(s || '').replace(/\s+/g, ' ').replace(/^[\s:\-–]+|[\s:\-–]+$/g, '').trim();
    if (s.length > 40) s = s.slice(0, 40).trim();
    if (s === s.toUpperCase() && /[A-Z]/.test(s)) s = s.toLowerCase().replace(/(^|[\s\-\/.])([a-zà-ú])/g, function (m, a, b) { return a + b.toUpperCase(); });
    return s;
  }

  /** Linhas da seção (ex.: "Destino") até começar a outra seção. */
  function section(lines, startRe, stopRe) {
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(startRe);
      if (!m) continue;
      var rest = lines[i].slice(m[0].length).trim(), out = rest ? [rest] : [];
      for (var j = i + 1; j < lines.length && j <= i + 10; j++) {
        if (stopRe.test(lines[j])) break;
        out.push(lines[j]);
      }
      return out;
    }
    return null;
  }
  function nameFrom(sec) {
    if (!sec) return '';
    for (var i = 0; i < sec.length; i++) {
      var m = sec[i].match(/^nome\b[\s:]*(.*)$/i);
      if (m) { if (looksLikeName(m[1])) return cleanName(m[1]); if (looksLikeName(sec[i + 1])) return cleanName(sec[i + 1]); }
    }
    for (var k = 0; k < sec.length; k++) if (looksLikeName(sec[k])) return cleanName(sec[k]);
    return '';
  }
  function bankFrom(sec) {
    if (!sec) return null;
    for (var i = 0; i < sec.length; i++) {
      if (/^(institui[cç][aã]o|banco)\b/i.test(sec[i])) {
        var v = sec[i].replace(/^(institui[cç][aã]o|banco)\b[\s:]*/i, '') || sec[i + 1] || '';
        var b = bankIn(v); if (b) return b;
      }
    }
    return null;
  }
  function dateIn(text, now) {
    var t = String(text), d = null;
    var m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
    if (m) d = new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
    if (!d) {
      m = P.norm(t).match(/\b(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s*(?:de\s+)?(\d{4})\b/);
      if (m) d = new Date(+m[3], MONTHS[m[2]], +m[1]);
    }
    if (!d || isNaN(d)) return null;
    var h = t.match(/\b([01]?\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?\b/);
    if (h) d.setHours(+h[1], +h[2]);
    else d.setHours(12, 0);
    if (now && d.getTime() > now + 86400000) return null; // data no futuro: provavelmente leitura errada
    return d.getTime();
  }

  /**
   * text: texto do comprovante (OCR da imagem/PDF ou texto compartilhado). pkg: app que compartilhou (se souber).
   * Retorna { ok, amount, type, desc, date, bank, pix } ou { ok: false, reason }.
   */
  function parseReceipt(text, pkg, now) {
    now = now || Date.now();
    var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var full = lines.join('\n'), n = P.norm(full);
    if (!lines.length) return { ok: false, reason: 'Não encontrei texto no comprovante' };

    // Valor: o que vem junto/logo depois de "Valor"; senão o primeiro R$ do comprovante
    var amount = null;
    for (var i = 0; i < lines.length && amount == null; i++) {
      if (/^valor\b(?!.*(tarifa|juros|multa|desconto))/i.test(lines[i])) {
        var a = amountsIn(lines[i]).concat(amountsIn(lines[i + 1] || ''), amountsIn(lines[i + 2] || ''));
        if (a.length) amount = a[0];
      }
    }
    if (amount == null) { var all = amountsIn(full); if (all.length) amount = all[0]; }
    if (!(amount > 0)) return { ok: false, reason: 'Não encontrei o valor no comprovante' };

    var income = /pix recebido|voce recebeu|transferencia recebida|comprovante de recebimento|recebimento de pix/.test(n) &&
      !/pix enviado|transferencia enviada|voce enviou|pagamento (efetuado|realizado)|voce pagou/.test(n);
    var dest = section(lines, DEST_RE, ORIG_RE), orig = section(lines, ORIG_RE, DEST_RE);
    var desc = income ? nameFrom(orig) : nameFrom(dest);
    if (!desc && /boleto/.test(n)) desc = 'Boleto';
    var bank = P.bankFor(pkg) || (income ? bankFrom(dest) : bankFrom(orig)) || null;

    return {
      ok: true, amount: Math.round(amount * 100) / 100, type: income ? 'income' : 'expense', desc: desc,
      date: dateIn(full, now) || now, bank: bank, pix: /\bpix\b/.test(n)
    };
  }

  var api = { parseReceipt: parseReceipt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GastosReceipt = api;
})(this);
