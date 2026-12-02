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

  // Apps de vale-alimentação/refeição: tudo que vem deles é pago com voucher (mesmo que o texto diga "crédito")
  var VOUCHER_APPS = [
    { name: 'Caju', match: function (p, a) { return p.indexOf('caju') >= 0 || a === 'caju'; } },
    { name: 'Pluxee', match: function (p, a) { return /pluxee|sodexo/.test(p) || a === 'pluxee'; } },
    { name: 'Alelo', match: function (p, a) { return p.indexOf('alelo') >= 0 || a === 'alelo'; } },
    { name: 'VR', match: function (p, a) { return /vrbeneficios|br\.com\.vr\./.test(p) || a === 'vr' || a === 'meu vr'; } },
    { name: 'Ticket', match: function (p, a) { return /edenred|br\.com\.ticket/.test(p) || a === 'ticket'; } },
    { name: 'Flash', match: function (p, a) { return /flashapp|br\.com\.flash|com\.flash\./.test(p) || a === 'flash'; } },
    { name: 'iFood Benefícios', match: function (p, a) { return /ifood.?benef/.test(p) || a === 'ifood beneficios'; } }
  ];
  // Carteiras digitais (pagamento por aproximação): avisam a mesma compra que o banco/voucher
  function isWallet(p) { return /walletnfcrel|google\.android\.apps\.wallet|samsung\.android\.spay|samsungpay/.test(p); }
  function voucherFor(pkg, app) {
    var p = String(pkg || '').toLowerCase(), a = norm(app || '').trim();
    for (var i = 0; i < VOUCHER_APPS.length; i++) if (VOUCHER_APPS[i].match(p, a)) return VOUCHER_APPS[i].name;
    return null;
  }

  var EXPENSE_CATEGORIES = ['Alimentação', 'Mercado', 'Transporte', 'Combustível', 'Casa', 'Saúde', 'Contas', 'Assinaturas',
    'Compras', 'Lazer', 'Educação', 'Cuidados pessoais', 'Pets', 'Viagem', 'Pix/Transferência', 'Outros'];
  var INCOME_CATEGORIES = ['Salário', 'Benefício', 'Pix/Transferência', 'Estorno', 'Rendimentos', 'Outros'];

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
    ['Transporte', ['uber', '99 ', '99app', '99ride', '99l2l', '99pop', '99 moto', '99 tecnologia', '99taxi', 'indrive', 'taxi', 'metro',
      'onibus', 'estacionamento', 'sem parar', 'pedagio', 'cabify', 'bilhete unico', 'veloe', 'conectcar', 'buser', 'blablacar']],
    ['Casa', ['leroy', 'telhanorte', 'material de constru', 'materiais de constru', 'ferragens', 'tok stok', 'tokstok',
      'camicado', 'moveis', 'madeireira', 'eletrica', 'utilidades']],
    ['Saúde', ['farmacia', 'drogaria', 'droga', 'raia', 'pacheco', 'pague menos', 'hospital', 'clinica', 'laboratorio',
      'odonto', 'medic', 'unimed', 'hapvida', 'panvel', 'nissei']],
    ['Assinaturas', ['netflix', 'spotify', 'prime video', 'amazon prime', 'disney', 'hbo', 'max.com', 'youtube',
      'apple.com', 'google play', 'google one', 'deezer', 'globoplay', 'paramount', 'crunchyroll', 'chatgpt', 'openai',
      'microsoft', 'icloud', 'claude.ai', 'anthropic']],
    ['Contas', ['energia', 'iof ', 'energisa', 'equatorial', 'enel', 'cemig', 'copel', 'cpfl', 'celesc', 'neoenergia', 'coelba',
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
    [/codigo|token|senha|verificacao/, 'mensagem de segurança'],
    // Dinheiro que ainda vai cair/ser pago: só entra quando acontecer de verdade
    [/cai amanha|vai cair|caira |sera (creditad|depositad|pag|transferid)|estara disponivel|previsao de (pagamento|credito)/, 'aviso de valor futuro (ainda não aconteceu)', true],
    // Ainda não terminou: a notificação de verdade vem depois
    [/aguardando|em analise|em processamento|processando|pendente de|nao concluid|nao realizad|nao efetuad/, 'transação ainda não concluída', true],
    // Alguém pedindo dinheiro (cobrança/pedido de Pix): só vira gasto se você pagar
    [/te (enviou|mandou) uma cobranca|cobranca pix|pedido de pix|pediu (um )?pix|esta te cobrando|solicitou (um )?(pix|pagamento)/, 'cobrança ou pedido de Pix (ainda não pago)', true],
    // Resumos e estatísticas do banco (somas de gastos já lançados)
    [/resumo|seus gastos (da|do|de|no|na)|gastos (da semana|do mes)|somaram|economizou|em (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro),? voce gastou|voce gastou .{0,30}(este|esse|neste|nesse|no|na) (mes|semana)/, 'resumo de gastos do banco', true],
    // Limite novo do cartão não é dinheiro entrando
    [/aumento de limite|limite (aumentou|foi aumentado)|novo limite|seu limite (do cartao )?agora/, 'aviso de limite do cartão', true]
  ];
  // Obs.: "pré-aprovado" contém "aprovad", mas é oferta do banco, nunca uma compra (ver isPromo)
  // Propaganda: crédito/empréstimo/crediário oferecido ou "você tem R$ X para usar", sem nenhuma transação de verdade no texto
  var PROMO_RE = /credito extra|crediario|emprestimo|consignado|simule|contrate|garanta|aproveite|oferta|promoc|cupom|antecip|ganhe|indicar|invista|pode render|rende mais|consorcio|desconto|proteja|cartas? de credito|para resgatar|disponivel para resgate|voce tem (ate )?r\s?\$|disponive(l|is) para (voce|emprestimo|comprar|usar)|para comprar no|limite (aumentou|maior|extra)/;
  var REAL_TX_RE = /compra (de r|no |na |aprovada|realizada)|pix (enviado|recebido|realizado)|voce (pagou|enviou|recebeu|transferiu|usou)|transferencia (enviada|recebida|realizada)|pagamento (de r|aprovado|realizado|efetuado)|debitad|estorn|saque/;
  /** Propaganda/oferta do banco (crédito pré-aprovado, empréstimo, "você tem R$ X para comprar"...), não é transação. */
  function isPromo(text) {
    var low = norm(text);
    return /pre-?\s?aprovad/.test(low) || (PROMO_RE.test(low) && !REAL_TX_RE.test(low));
  }
  var BILL_RE = /fatura/;
  /** "Pagamento da fatura realizado", "Você pagou R$ X da sua fatura", "Fatura paga", "antecipação da fatura confirmada"... */
  function isBillPayment(low) {
    if (!BILL_RE.test(low) || /compra|pague |pagar|evite|vence|venceu|fechou|fechad|disponivel|parcel|minimo/.test(low)) return false;
    var pay = /(pagamento|pagou|pago|antecipa\w*|quitou)\b.{0,40}fatura|fatura\b.{0,30}\b(paga|quitada|antecipada)\b/.test(low);
    var done = /realizad|efetuad|confirmad|recebid|aprovad|concluid|sucesso|voce pagou|voce antecipou|foi paga|\bpaga\b|quitada|antecipada/.test(low);
    return pay && done;
  }
  var INCOME_RE = /receb(eu|emos|ido|ida)|recebimento|pix recebido|transferencia recebida|voce recebeu|caiu na (sua )?conta|deposito|estorno|estornad|reembolso|cashback|devolvid|credito em conta|salario|rendeu|rendimento/;
  var EXPENSE_RE = /compra|aprovad|pagamento|pagou|pago|pix enviado|enviou|enviado|transferencia enviada|transferiu|transferencia realizada|pix realizado|pix feito|debito|debitad|saque|sacou|gastou|assinatura|cobranca/;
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
    var stops = '(?=\\s+(?:para o|no cart|com o|com cart|com seu|com sua|no seu|no valor|no dia|às|as \\d|em \\d|foi|via|usando|final|de R\\$|recebid|estornad|realizad|aprovad|efetuad)|[.,;!\\n|]|$)';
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
  /** Valor em qualquer formato: "64,00", "1.234,56" ou o inglês das carteiras "64.00", "1,234.56". */
  function parseAmountAny(s) {
    s = String(s).replace(/\s/g, '');
    if (/^\d{1,3}(,\d{3})*\.\d{2}$/.test(s)) return parseFloat(s.replace(/,/g, ''));
    return parseBRL(s);
  }

  /** Notificação da carteira digital: título = estabelecimento, texto = "R$64.00 with Caju Crédito ••7788". */
  function parseWallet(n, opts) {
    var full = (n.title ? n.title + '. ' : '') + (n.text || '');
    var m = full.match(/R\s?\$\s?(\d[\d.,]*\d|\d)/);
    if (!m) return { ok: false, reason: 'valor não encontrado' };
    var amount = parseAmountAny(m[1]);
    if (!(amount > 0)) return { ok: false, reason: 'valor inválido' };
    var low = norm(full);
    if (/recusad|negad|declined|failed|nao aprovad/.test(low)) return { ok: false, reason: 'transação recusada/cancelada' };
    if (/estorno|reembolso|refund/.test(low)) return { ok: false, reason: 'estorno avisado pela carteira (o banco avisa também)' };
    var l4 = full.match(/(?:[•*·]+|final)\s?(\d{4})/i);
    var label = String(n.text || '').replace(/^.*?\b(?:with|com)\s+/i, '').replace(/\s*(?:[•*·]+|final)\s?\d{4}.*$/i, '').trim();
    var desc = cleanName(n.title || '') || 'Compra por aproximação';
    return { ok: true, tx: { type: 'expense', amount: Math.round(amount * 100) / 100, desc: desc,
      category: guessCategory(desc, n.title || '', 'expense', opts.rules), date: n.time || Date.now(),
      bank: label || 'Carteira digital', source: 'auto', fromWallet: true, last4: l4 ? l4[1] : '', raw: full.slice(0, 300) } };
  }

  function parseNotification(n, opts) {
    opts = opts || {};
    var pkgLow = String(n.pkg || '').toLowerCase();
    if (isWallet(pkgLow)) return parseWallet(n, opts);
    var voucherApp = voucherFor(n.pkg, n.app);
    var rule = opts.appRules && opts.appRules[n.pkg];
    var bank = bankFor(n.pkg) || voucherApp;
    var accepted = (opts.acceptedApps || []).indexOf(n.pkg) >= 0 || !!rule;
    if (!bank && !accepted) return { ok: false, reason: 'app não é um banco conhecido', unknownApp: true };

    var full = (n.title ? n.title + '. ' : '') + (n.text || '');
    var m = full.match(AMOUNT_RE);
    if (!m) return { ok: false, reason: 'valor não encontrado' };
    var amount = parseBRL(m[1]);
    if (!(amount > 0)) return { ok: false, reason: 'valor inválido' };

    var low = norm(full);
    for (var i = 0; i < IGNORE_RULES.length; i++) {
      if (IGNORE_RULES[i][0].test(low)) return { ok: false, reason: IGNORE_RULES[i][1], notTx: !!IGNORE_RULES[i][2] };
    }
    // Pagamento (ou antecipação) da fatura do cartão: sai da conta, mas não é gasto novo (as compras já contaram)
    if (isBillPayment(low)) {
      return { ok: true, tx: { type: 'expense', amount: Math.round(amount * 100) / 100, desc: 'Pagamento da fatura', category: 'Pix/Transferência',
        date: n.time || Date.now(), bank: bank || n.app || n.pkg, source: 'auto', billPay: true, raw: full.slice(0, 300) } };
    }
    if (isPromo(full)) return { ok: false, reason: 'propaganda ou oferta do banco', promo: true };
    if (BILL_RE.test(low) && !/compra/.test(low)) {
      return { ok: false, reason: 'fatura do cartão (as compras já são registradas uma a uma)' };
    }

    // Vale-alimentação/refeição: compra paga com o voucher, ou recarga do benefício
    if (voucherApp || (rule && /^voucher:/.test(rule.pay || ''))) {
      var vb = full.match(/saldo\s+(?:em|de|do|da|no|na)?\s*([A-Za-zÀ-ú ]{3,30}?)\s*(?:é|e|eh|:|=)\s*R\s?\$\s?(\d[\d.,]*)/i);
      var vType = rule && rule.type ? rule.type
        : (/benefici|recarga|creditad|caiu|depositad|disponibilizad|adicionad|recebeu/.test(low) && !/compra|pagamento aprovado|aprovad/.test(low)) ? 'income'
        : (EXPENSE_RE.test(low) ? 'expense' : null);
      if (!vType) return { ok: false, reason: 'não parece compra nem recarga do vale' };
      var vf = extractMerchant(full, vType === 'income' ? 'expense' : vType);
      var vDesc = vType === 'income' ? 'Recarga ' + (voucherApp || n.app || 'do vale') : (vf.name || cleanName(n.title || '') || 'Compra no vale');
      var vCat = vType === 'income' ? 'Benefício' : guessCategory(vDesc, full, 'expense', opts.rules);
      if (vType === 'expense' && vCat === 'Outros') vCat = 'Alimentação';
      var vtx = { type: vType, amount: Math.round(amount * 100) / 100, desc: vDesc, category: vCat, date: n.time || Date.now(),
        bank: voucherApp || n.app || n.pkg, source: 'auto', voucherApp: voucherApp || n.app || n.pkg, raw: full.slice(0, 300) };
      var l4v = low.match(/final\s*(\d{4})|[•*]+\s?(\d{4})/);
      if (l4v) vtx.last4 = l4v[1] || l4v[2];
      if (vb) vtx.balanceHint = { label: titleCase(vb[1].trim()), value: parseBRL(vb[2]) };
      return { ok: true, tx: vtx };
    }

    // Regra ensinada pelo usuário: ele já disse se o app avisa gasto, entrada ou dinheiro guardado
    if (rule && rule.type === 'saving') {
      return { ok: true, tx: { type: 'saving', dir: /resgat|retirou|retirada/.test(low) ? -1 : 1, amount: Math.round(amount * 100) / 100,
        desc: cleanName(n.title || '') || n.app || 'Reserva', category: 'Reserva de emergência', date: n.time || Date.now(),
        bank: n.app || n.pkg, source: 'auto', raw: full.slice(0, 300) } };
    }

    // Dinheiro guardado/resgatado (porquinho, caixinha, CDB...): vai para a reserva, não é gasto nem entrada
    if (SAVE_RE.test(low) && !/compra|cartao/.test(low)) {
      var resgate = /resgat|retirou|retirada|tirou/.test(low);
      return { ok: true, tx: { type: 'saving', dir: resgate ? -1 : 1, amount: Math.round(amount * 100) / 100,
        desc: /porquinho/.test(low) ? 'Meu Porquinho' : /caixinha/.test(low) ? 'Caixinha' : (resgate ? 'Resgate' : 'Aplicação'),
        category: 'Reserva de emergência', date: n.time || Date.now(), bank: bank || n.app || n.pkg, source: 'auto', raw: full.slice(0, 300) } };
    }

    var type = null;
    // "Mercado Pago" no título não é "pagamento"
    var lowT = low.replace(/mercado ?pago/g, 'mercadopago');
    if (rule && (rule.type === 'expense' || rule.type === 'income')) type = rule.type;
    else if (INCOME_RE.test(lowT)) type = 'income';
    else if (EXPENSE_RE.test(lowT)) type = 'expense';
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
    voucherFor: voucherFor,
    isWallet: isWallet,
    isPromo: isPromo,
    VOUCHERS: VOUCHER_APPS.map(function (v) { return v.name; }),
    norm: norm,
    BANKS: BANKS.map(function (b) { return b.name; }),
    EXPENSE_CATEGORIES: EXPENSE_CATEGORIES,
    INCOME_CATEGORIES: INCOME_CATEGORIES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GastosParser = api;
})(this);
