/* Interpreta notificações de bancos e transforma em lançamentos (gasto / receita). */
(function (root) {
  'use strict';

  var BANKS = [
    { name: 'Nubank', match: function (p) { return p === 'com.nu.production' || p.indexOf('com.nu.') === 0; } },
    { name: 'Inter', match: function (p) { return p.indexOf('br.com.intermedium') === 0; } },
    { name: 'C6 Bank', match: function (p) { return p.indexOf('com.c6bank') === 0; } },
    { name: 'PicPay', match: function (p) { return p.indexOf('com.picpay') === 0; } },
    { name: 'Itaú', match: function (p) { return p.indexOf('com.itau') === 0 || p.indexOf('br.com.itau') === 0; } },
    { name: 'Bradesco', match: function (p) { return p.indexOf('com.bradesco') === 0 || p.indexOf('br.com.bradesco') === 0; } },
    { name: 'Banco do Brasil', match: function (p) { return p.indexOf('br.com.bb.') === 0; } },
    { name: 'Caixa', match: function (p) { return p.indexOf('br.com.gabba.caixa') === 0 || p.indexOf('br.gov.caixa') === 0; } },
    { name: 'Mercado Pago', match: function (p) { return p.indexOf('com.mercadopago') === 0; } },
    { name: 'Santander', match: function (p) { return p.indexOf('com.santander') === 0 || p.indexOf('br.com.santander') === 0; } }
  ];

  var EXPENSE_CATEGORIES = ['Alimentação', 'Mercado', 'Transporte', 'Combustível', 'Casa', 'Saúde', 'Contas', 'Assinaturas',
    'Compras', 'Lazer', 'Educação', 'Cuidados pessoais', 'Pets', 'Viagem', 'Pix/Transferência', 'Outros'];
  var INCOME_CATEGORIES = ['Salário', 'Pix/Transferência', 'Estorno', 'Rendimentos', 'Outros'];

  var CATEGORY_KEYWORDS = [
    ['Combustível', ['posto', 'shell', 'ipiranga', 'petrobras', 'br mania', 'combustivel', 'gasolina', 'auto posto']],
    ['Mercado', ['supermercado', 'mercado ', 'mercadinho', 'atacad', 'assai', 'carrefour', 'pao de acucar', 'hortifruti',
      'sacolao', 'extra ', 'dia %', 'big bompreco', 'sams club', 'zaffari', 'savegnago', 'mercearia']],
    ['Cuidados pessoais', ['barbearia', 'barber', 'salao', 'cabeleir', 'manicure', 'estetica', 'depilacao', 'boticario',
      'perfumaria', 'cosmetic', 'sobrancelha']],
    ['Pets', [' pet ', 'petz', 'pet shop', 'petshop', 'cobasi', 'veterin', 'racao', 'agropet']],
    ['Alimentação', ['ifood', '99 food', '99food', 'restaurante', 'restaurant', 'lanchonete', 'padaria', 'pizza', 'burger',
      'hamburg', 'mcdonald', 'mc donald', 'bk ', 'cafe', 'cafeteria', 'acai', 'sushi', 'rappi', 'churrasc', 'grill',
      'espetinho', 'da carne', 'marmita', 'lanches', 'sorvete', 'doceria', 'bar ', 'bistro', 'subway', 'habibs',
      'outback', 'starbucks', 'confeitaria', 'pastel', 'delivery']],
    ['Viagem', ['hotel', 'pousada', 'airbnb', 'booking', 'decolar', '123milhas', 'latam', 'gol linhas', 'azul linhas',
      'rodoviaria', 'passagem']],
    ['Transporte', ['uber', '99 ', '99app', '99pop', '99 moto', '99 tecnologia', '99taxi', 'indrive', 'taxi', 'metro',
      'onibus', 'estacionamento', 'sem parar', 'pedagio', 'cabify', 'bilhete unico', 'veloe', 'conectcar', 'buser', 'blablacar']],
    ['Casa', ['leroy', 'telhanorte', 'material de constru', 'materiais de constru', 'ferragens', 'tok stok', 'tokstok',
      'camicado', 'moveis', 'madeireira', 'eletrica', 'utilidades']],
    ['Saúde', ['farmacia', 'drogaria', 'droga', 'raia', 'pacheco', 'pague menos', 'hospital', 'clinica', 'laboratorio',
      'odonto', 'medic', 'unimed', 'hapvida', 'panvel', 'nissei']],
    ['Assinaturas', ['netflix', 'spotify', 'prime video', 'amazon prime', 'disney', 'hbo', 'max.com', 'youtube',
      'apple.com', 'google play', 'google one', 'deezer', 'globoplay', 'paramount', 'crunchyroll', 'chatgpt', 'openai',
      'microsoft', 'icloud', 'claude.ai', 'anthropic']],
    ['Contas', ['energia', 'energisa', 'equatorial', 'enel', 'cemig', 'copel', 'cpfl', 'celesc', 'neoenergia', 'coelba',
      'cosern', 'celpe', 'light ', 'sabesp', 'saneago', 'sanepar', 'copasa', 'embasa', 'caesb', 'brk ', 'agua', 'saneamento',
      'vivo', 'claro', ' tim', 'oi fibra', 'internet', 'telecom', 'condominio', 'aluguel', 'gas ', 'comgas', 'iptu', 'ipva', 'detran']],
    ['Compras', ['amazon', 'mercadolivre', 'mercado livre', 'shopee', 'magalu', 'magazine', 'americanas', 'aliexpress',
      'shein', 'renner', 'riachuelo', 'c&a', 'cea ', 'casas bahia', 'kabum', 'centauro', 'netshoes', 'decathlon',
      'temu', 'zara', 'havan']],
    ['Lazer', ['cinema', 'cinemark', 'ingresso', 'steam', 'playstation', 'xbox', 'nintendo', 'show', 'teatro', 'parque',
      'sympla', 'eventim', 'clube', 'fotograf', 'cabine']],
    ['Educação', ['escola', 'curso', 'faculdade', 'universidade', 'udemy', 'alura', 'livraria', 'colegio', 'papelaria']]
  ];

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function bankFor(pkg) {
    var p = String(pkg || '').toLowerCase();
    for (var i = 0; i < BANKS.length; i++) if (BANKS[i].match(p)) return BANKS[i].name;
    return null;
  }

  // "1.234,56" -> 1234.56 ; "25" -> 25 ; "25,9" -> 25.9
  function parseBRL(str) {
    var s = String(str).replace(/\s/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    var v = parseFloat(s);
    return isFinite(v) ? Math.abs(v) : NaN;
  }

  var AMOUNT_RE = /R\s?\$\s?-?\s?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i;

  var SAVE_RE = /porquinho|caixinha|cofrinho|aplicacao|aplicou|aplicado|guardou|guardado na|investiu|investimento realizado|cdb|rdb|resgat/;
  var IGNORE_RULES = [
    [/recusad|negad|nao autoriz|nao aprovad|bloquead|cancelad|nao foi possivel|falhou|sem saldo|saldo insuficiente/, 'transação recusada/cancelada'],
    [/agendad|sera debitad|vai vencer|vence (hoje|amanha|em)|lembrete/, 'agendamento ou lembrete (ainda não aconteceu)'],
    [/codigo|token|senha|verificacao/, 'mensagem de segurança']
  ];
  var BILL_RE = /fatura/;
  var INCOME_RE = /recebe(u|mos|ido|ida)|recebimento|pix recebido|transferencia recebida|voce recebeu|caiu na (sua )?conta|deposito|estorno|estornad|reembolso|cashback|devolvid|credito em conta|salario|rendeu|rendimento/;
  var EXPENSE_RE = /compra|aprovad|pagamento|pagou|pago|pix enviado|enviou|enviado|transferencia enviada|transferiu|transferencia realizada|pix realizado|pix feito|fez (um|uma) (pix|transferencia|ted|doc)|debito|debitad|saque|sacou|gastou|assinatura|cobranca/;
  var LIMIT_ONLY_RE = /limite|saldo (disponivel|atual)|seu saldo/;

  function titleCase(s) {
    return s.toLowerCase().replace(/(^|[\s\-\/.])([a-zà-ú])/g, function (m, a, b) { return a + b.toUpperCase(); });
  }

  function cleanName(s) {
    s = String(s || '').replace(/\s*\*\s*/g, ' ').replace(/\s+/g, ' ').replace(/^[\s:\-–"'“]+|[\s:\-–"'”*]+$/g, '').trim();
    if (s.length > 40) s = s.slice(0, 40).trim();
    if (s && s === s.toUpperCase() && /[A-Z]/.test(s)) s = titleCase(s);
    return s;
  }

  function extractMerchant(full, type) {
    // Remove o trecho do valor para não confundir
    var t = full.replace(/\s+/g, ' ');
    var stops = '(?=\\s+(?:para o|no cart|com o|com cart|no seu|no valor|no dia|às|as \\d|em \\d|foi|via|usando|final|de R\\$|recebid|estornad|realizad|aprovad|efetuad)|[.,;!\\n|]|$)';
    var patterns = type === 'income'
      ? [new RegExp('(?:de|enviado por|enviada por|por)\\s+(?!R\\s?\\$)([A-ZÀ-Úa-zà-ú0-9][^.,;!|]{1,60}?)' + stops, 'i')]
      : [
        new RegExp('\\bem\\s+(?!\\d{1,2}\\s*x\\b)(?!\\d{1,2}\\/)(?!sua|seu|conta)([A-ZÀ-Ú0-9*][^.,;!|]{1,60}?)' + stops, 'i'),
        new RegExp('\\b(?:para|pra|a)\\s+(?!o cart|seu|sua|R\\s?\\$)([A-ZÀ-Úa-zà-ú0-9][^.,;!|]{1,60}?)' + stops, 'i'),
        new RegExp('\\bno\\s+(?!cart|valor|seu|dia|d[eé]bito|cr[eé]dito)([A-ZÀ-Ú0-9][^.,;!|]{1,60}?)' + stops, 'i')
      ];
    for (var i = 0; i < patterns.length; i++) {
      var m = t.match(patterns[i]);
      if (m && m[1]) {
        var name = cleanName(m[1]);
        if (name && !/^r\s?\$/i.test(name) && !/^(voce|você|sua conta|seu cartao)$/i.test(name)) {
          return { name: name, person: type === 'income' || i === 1 };
        }
      }
    }
    if (/\bsaque\b|\bsacou\b/.test(norm(t))) return { name: 'Saque', person: false };
    return { name: '', person: false };
  }

  /** Chave do estabelecimento para lembrar categorias: ignora números, símbolos e maiúsculas. */
  function merchantKey(desc) {
    return norm(desc).replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function guessCategory(desc, text, type, rules, person) {
    var key = merchantKey(desc);
    if (rules && key) {
      var rule = rules[type + ':' + key] || rules[key];
      if (rule) return rule;
    }
    var hay = ' ' + norm(desc + ' ' + text) + ' ';
    var dhay = ' ' + norm(desc) + ' ';
    if (type === 'income') {
      if (/salario|folha|pagamento de salario|holerite/.test(hay)) return 'Salário';
      if (/estorno|estornad|reembolso|devolvid|cashback/.test(hay)) return 'Estorno';
      if (/rendeu|rendimento|juros/.test(hay)) return 'Rendimentos';
      if (/pix|transferencia|ted|doc/.test(hay)) return 'Pix/Transferência';
      return 'Outros';
    }
    // Primeiro olha só o nome do estabelecimento, depois o texto inteiro
    var places = [dhay, hay];
    for (var k = 0; k < places.length; k++) {
      for (var i = 0; i < CATEGORY_KEYWORDS.length; i++) {
        var words = CATEGORY_KEYWORDS[i][1];
        for (var j = 0; j < words.length; j++) {
          if (places[k].indexOf(words[j]) >= 0) return CATEGORY_KEYWORDS[i][0];
        }
      }
    }
    if (person || /pix|transferencia|ted |doc /.test(hay)) return 'Pix/Transferência';
    return 'Outros';
  }

  /**
   * n = { pkg, app, title, text, time }
   * opts = { acceptedApps: [pkg], rules: {merchant: category} }
   * Retorna { ok: true, tx } ou { ok: false, reason }
   */
  function parseNotification(n, opts) {
    opts = opts || {};
    var bank = bankFor(n.pkg);
    var accepted = (opts.acceptedApps || []).indexOf(n.pkg) >= 0;
    if (!bank && !accepted) return { ok: false, reason: 'app não é um banco conhecido', unknownApp: true };

    var full = (n.title ? n.title + '. ' : '') + (n.text || '');
    var m = full.match(AMOUNT_RE);
    if (!m) return { ok: false, reason: 'valor não encontrado' };
    var amount = parseBRL(m[1]);
    if (!(amount > 0)) return { ok: false, reason: 'valor inválido' };

    var low = norm(full);
    for (var i = 0; i < IGNORE_RULES.length; i++) {
      if (IGNORE_RULES[i][0].test(low)) return { ok: false, reason: IGNORE_RULES[i][1] };
    }
    if (BILL_RE.test(low) && !/compra/.test(low)) {
      return { ok: false, reason: 'fatura do cartão (as compras já são registradas uma a uma)' };
    }

    // Dinheiro guardado/resgatado (porquinho, caixinha, CDB...): vai para a reserva, não é gasto nem entrada
    if (SAVE_RE.test(low) && !/compra|cartao/.test(low)) {
      var resgate = /resgat|retirou|retirada|tirou/.test(low);
      return { ok: true, tx: { type: 'saving', dir: resgate ? -1 : 1, amount: Math.round(amount * 100) / 100,
        desc: /porquinho/.test(low) ? 'Meu Porquinho' : /caixinha/.test(low) ? 'Caixinha' : (resgate ? 'Resgate' : 'Aplicação'),
        category: 'Reserva de emergência', date: n.time || Date.now(), bank: bank || n.app || n.pkg, source: 'auto', raw: full.slice(0, 300) } };
    }

    var type = null;
    if (INCOME_RE.test(low)) type = 'income';
    else if (EXPENSE_RE.test(low)) type = 'expense';
    if (!type) {
      if (LIMIT_ONLY_RE.test(low)) return { ok: false, reason: 'aviso de saldo/limite' };
      return { ok: false, reason: 'não parece gasto nem receita' };
    }

    var found = extractMerchant(full, type);
    var desc = found.name;
    if (!desc) {
      var tl = cleanName(n.title || '');
      var generic = /compra|pix|transfer|pagamento|nubank|inter|banco|aprovad|recebid|notifica|^c6|picpay|itau|bradesco|caixa|santander/i;
      desc = tl && !generic.test(norm(tl)) ? tl : (type === 'income' ? 'Recebimento' : 'Gasto') + (bank ? ' ' + bank : '');
    }

    var pay = paymentInfo(low, type, amount);
    var tx = {
      type: type,
      amount: Math.round(pay.total * 100) / 100,
      desc: desc,
      category: guessCategory(desc, full, type, opts.rules, found.person),
      date: n.time || Date.now(),
      bank: bank || n.app || n.pkg,
      source: 'auto',
      raw: full.slice(0, 300)
    };
    if (pay.credit) {
      tx.credit = true;
      if (pay.last4) tx.last4 = pay.last4;
      if (pay.installments > 1) tx.installments = pay.installments;
    }
    return { ok: true, tx: tx };
  }

  /**
   * Descobre se foi no cartão de crédito, o final do cartão e o parcelamento.
   * low = texto normalizado; amount = primeiro valor encontrado.
   */
  function paymentInfo(low, type, amount) {
    var info = { credit: false, last4: '', installments: 1, total: amount };
    var m = low.match(/final\s*(\d{4})/);
    if (m) info.last4 = m[1];
    if (type === 'expense') {
      if (/debito/.test(low)) return info;
      if (/\bpix\b|transferencia|boleto|saque|ted\b|doc\b/.test(low) && !/credito/.test(low)) return info;
      info.credit = /credito|cartao|fatura|parcel|compra/.test(low);
    } else {
      info.credit = /estorno|estornad|reembolso|cashback/.test(low) && /cartao|credito|fatura/.test(low);
    }
    if (!info.credit) return info;
    var inst = low.match(/(?:\bem|parcelad[ao] em|parcelamento em)\s*(\d{1,2})\s*x/) || low.match(/(\d{1,2})\s*x\s*(?:de|sem juros)/) || low.match(/(\d{1,2})\s*parcelas/);
    if (inst && +inst[1] > 1) info.installments = +inst[1];
    var parcel = low.match(/(\d{1,2})\s*x\s*de\s*r\s?\$\s?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
    if (parcel && info.installments > 1 && Math.abs(parseBRL(parcel[2]) - amount) < 0.005) {
      info.total = parseBRL(parcel[2]) * info.installments; // o primeiro valor era o da parcela
    }
    return info;
  }

  var api = {
    parseNotification: parseNotification,
    guessCategory: guessCategory,
    merchantKey: merchantKey,
    parseBRL: parseBRL,
    bankFor: bankFor,
    paymentInfo: paymentInfo,
    norm: norm,
    BANKS: BANKS.map(function (b) { return b.name; }),
    EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    INCOME_CATEGORIES: INCOME_CATEGORIES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GastosParser = api;
})(this);
