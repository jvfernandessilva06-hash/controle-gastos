/*
 * Leitor de texto de PDF, simples e sem bibliotecas: devolve cada pedaço de texto com a posição na página.
 * Serve para PDFs gerados por sistema (faturas de banco), não para PDF escaneado (imagem).
 * inflate(bytes) -> Promise<Uint8Array> descomprime FlateDecode (no navegador: DecompressionStream; no Node: zlib).
 */
(function (root) {
  'use strict';

  function latin1(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return s;
  }
  function toBytes(str) { var b = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 255; return b; }

  function browserInflate(bytes) {
    // FlateDecode = zlib ("deflate" no DecompressionStream)
    var ds = new DecompressionStream('deflate');
    var w = ds.writable.getWriter(); w.write(bytes); w.close().catch(function () {});
    return new Response(ds.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /* ---------- Objetos do PDF (sintaxe) ---------- */
  var WS = /[\x00\t\n\f\r ]/, DELIM = /[()<>\[\]{}\/%]/;
  function Lexer(s, pos) { this.s = s; this.p = pos || 0; }
  Lexer.prototype.skip = function () {
    var s = this.s;
    while (this.p < s.length) {
      var c = s[this.p];
      if (WS.test(c)) this.p++;
      else if (c === '%') { while (this.p < s.length && s[this.p] !== '\n' && s[this.p] !== '\r') this.p++; }
      else break;
    }
  };
  /** Próximo valor: número, nome {n}, string {str}, array, dict, ref {ref}, ou operador {op}. */
  Lexer.prototype.next = function () {
    this.skip();
    var s = this.s, c = s[this.p];
    if (c === undefined) return undefined;
    if (c === '/') {
      var st = ++this.p;
      while (this.p < s.length && !WS.test(s[this.p]) && !DELIM.test(s[this.p])) this.p++;
      return { n: s.slice(st, this.p).replace(/#([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); }) };
    }
    if (c === '(') return { str: this.literal() };
    if (c === '<') {
      if (s[this.p + 1] === '<') { this.p += 2; return this.dict(); }
      var e = s.indexOf('>', this.p), hex = s.slice(this.p + 1, e).replace(/\s+/g, '');
      this.p = e + 1;
      if (hex.length % 2) hex += '0';
      var out = '';
      for (var i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
      return { str: out };
    }
    if (c === '[') { this.p++; var arr = []; for (;;) { this.skip(); if (s[this.p] === ']') { this.p++; return arr; } var v = this.next(); if (v === undefined) return arr; arr.push(v); } }
    if (c === ']' || c === '>' || c === ')' || c === '{' || c === '}') { this.p++; return { op: c }; }
    var st2 = this.p;
    while (this.p < s.length && !WS.test(s[this.p]) && !DELIM.test(s[this.p])) this.p++;
    if (this.p === st2) { this.p++; return { op: c }; }
    var tok = s.slice(st2, this.p);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) {
      var num = parseFloat(tok);
      // "n g R" = referência a outro objeto
      if (/^\d+$/.test(tok)) {
        var save = this.p, m = /^[\x00\t\n\f\r ]+(\d+)[\x00\t\n\f\r ]+R(?![^\x00\t\n\f\r ()<>\[\]{}\/%])/.exec(s.slice(this.p, this.p + 24));
        if (m) { this.p += m[0].length; return { ref: num }; }
        this.p = save;
      }
      return num;
    }
    if (tok === 'true') return true;
    if (tok === 'false') return false;
    if (tok === 'null') return null;
    return { op: tok };
  };
  Lexer.prototype.literal = function () {
    var s = this.s, depth = 1, out = '';
    this.p++;
    while (this.p < s.length) {
      var c = s[this.p++];
      if (c === '\\') {
        var n = s[this.p++];
        var map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
        if (map[n] !== undefined) out += map[n];
        else if (/[0-7]/.test(n)) {
          var oct = n;
          while (oct.length < 3 && /[0-7]/.test(s[this.p])) oct += s[this.p++];
          out += String.fromCharCode(parseInt(oct, 8) & 255);
        } else if (n === '\r') { if (s[this.p] === '\n') this.p++; }
        else if (n !== '\n') out += n;
      } else if (c === '(') { depth++; out += c; }
      else if (c === ')') { if (--depth === 0) break; out += c; }
      else out += c;
    }
    return out;
  };
  Lexer.prototype.dict = function () {
    var d = {};
    for (;;) {
      this.skip();
      if (this.s[this.p] === '>' && this.s[this.p + 1] === '>') { this.p += 2; return d; }
      var k = this.next();
      if (k === undefined) return d;
      if (!k || k.n === undefined) continue;
      d[k.n] = this.next();
    }
  };

  /* ---------- Documento ---------- */
  function Doc(bytes, inflate) {
    this.bytes = bytes; this.s = latin1(bytes); this.inflate = inflate || browserInflate;
    this.objs = {}; // num -> { dict, value, raw (stream bytes) }
  }
  Doc.prototype.scan = function () {
    var s = this.s, re = /(\d+)[\x00\t\n\f\r ]+(\d+)[\x00\t\n\f\r ]+obj\b/g, m;
    while ((m = re.exec(s))) {
      var lx = new Lexer(s, m.index + m[0].length), v = lx.next(), o = { value: v };
      lx.skip();
      if (s.substr(lx.p, 6) === 'stream') {
        var st = lx.p + 6;
        if (s[st] === '\r') st++;
        if (s[st] === '\n') st++;
        var len = v && typeof v.Length === 'number' ? v.Length : -1;
        var end = len >= 0 && s.substr(st + len, 30).indexOf('endstream') >= 0 ? st + len : s.indexOf('endstream', st);
        o.raw = this.bytes.subarray(st, end);
        re.lastIndex = end;
      }
      this.objs[+m[1]] = o;
    }
  };
  Doc.prototype.get = function (v) { var g = 0; while (v && v.ref !== undefined && g++ < 32) { var o = this.objs[v.ref]; v = o ? o.value : null; } return v; };
  Doc.prototype.streamOf = function (num) {
    var o = this.objs[num], self = this;
    if (!o || !o.raw) return Promise.resolve(new Uint8Array(0));
    if (o.data) return Promise.resolve(o.data);
    var f = this.get(o.value.Filter), filters = Array.isArray(f) ? f.map(function (x) { return self.get(x).n; }) : f ? [f.n] : [];
    var p = Promise.resolve(o.raw);
    filters.forEach(function (name) {
      if (name === 'FlateDecode' || name === 'Fl') p = p.then(function (b) { return self.inflate(b); });
      else p = p.then(function () { return null; }); // imagem (DCT etc.): não interessa
    });
    return p.then(function (b) { o.data = b || new Uint8Array(0); return o.data; }, function () { o.data = new Uint8Array(0); return o.data; });
  };
  /** Objetos guardados dentro de "object streams" (comuns em PDF moderno). */
  Doc.prototype.expandObjStreams = function () {
    var self = this, list = Object.keys(this.objs).filter(function (k) { var v = self.objs[k].value; return v && v.Type && v.Type.n === 'ObjStm'; });
    return Promise.all(list.map(function (k) {
      return self.streamOf(+k).then(function (data) {
        var v = self.objs[k].value, txt = latin1(data), n = self.get(v.N), first = self.get(v.First);
        var head = txt.slice(0, first).trim().split(/\s+/).map(Number);
        for (var i = 0; i < n; i++) {
          var num = head[2 * i], off = head[2 * i + 1];
          if (!self.objs[num]) self.objs[num] = { value: new Lexer(txt, first + off).next() };
        }
      });
    }));
  };
  Doc.prototype.pages = function () {
    var self = this, cat = null;
    Object.keys(this.objs).some(function (k) { var v = self.objs[k].value; if (v && v.Type && v.Type.n === 'Catalog') { cat = v; return true; } return false; });
    var out = [];
    function walk(node, inherited, depth) {
      node = self.get(node);
      if (!node || depth > 20) return;
      var res = node.Resources || inherited;
      if (node.Kids) self.get(node.Kids).forEach(function (k) { walk(k, res, depth + 1); });
      else out.push({ node: node, res: res });
    }
    if (cat) walk(cat.Pages, null, 0);
    return out;
  };

  /* ---------- Fontes: código -> texto ---------- */
  function parseCMap(txt) {
    var map = {}, two = /<[0-9a-fA-F]{4}>\s*<[0-9a-fA-F]{4}>/.test((txt.match(/begincodespacerange([\s\S]*?)endcodespacerange/) || [])[1] || '');
    function uni(hex) { var s = ''; for (var i = 0; i + 4 <= hex.length; i += 4) s += String.fromCharCode(parseInt(hex.substr(i, 4), 16)); return s; }
    var m, re1 = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((m = re1.exec(txt))) {
      var r = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g, x;
      while ((x = r.exec(m[1]))) map[parseInt(x[1], 16)] = uni(x[2]);
    }
    var re2 = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = re2.exec(txt))) {
      var r2 = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([^\]]*)\])/g, y;
      while ((y = r2.exec(m[1]))) {
        var lo = parseInt(y[1], 16), hi = parseInt(y[2], 16);
        if (y[4] !== undefined) {
          var base = y[4];
          for (var c = lo; c <= hi && c - lo < 65536; c++) {
            var last = parseInt(base.slice(-4), 16) + (c - lo);
            map[c] = uni(base.slice(0, -4) + ('0000' + last.toString(16)).slice(-4));
          }
        } else {
          var items = y[5].match(/<[0-9a-fA-F]+>/g) || [];
          items.forEach(function (h, i) { map[lo + i] = uni(h.slice(1, -1)); });
        }
      }
    }
    return { map: map, two: two };
  }
  Doc.prototype.font = function (ref) {
    var self = this, key = ref && ref.ref;
    this.fonts = this.fonts || {};
    if (key && this.fonts[key]) return Promise.resolve(this.fonts[key]);
    var f = this.get(ref) || {}, sub = f.Subtype && f.Subtype.n;
    var font = { two: sub === 'Type0', map: null, widths: {}, dw: 500 };
    // Largura de cada letra (para saber onde termina uma palavra)
    if (sub === 'Type0') {
      var desc = this.get((this.get(f.DescendantFonts) || [])[0]) || {}, W = this.get(desc.W) || [];
      font.dw = typeof desc.DW === 'number' ? desc.DW : 1000;
      for (var i = 0; i < W.length;) {
        var c0 = this.get(W[i]), nx = this.get(W[i + 1]);
        if (Array.isArray(nx)) { nx.forEach(function (w, j) { font.widths[c0 + j] = self.get(w); }); i += 2; }
        else { var c1 = nx, w1 = this.get(W[i + 2]); for (var c = c0; c <= c1 && c - c0 < 65536; c++) font.widths[c] = w1; i += 3; }
      }
    } else {
      var fc = this.get(f.FirstChar) || 0, ws = this.get(f.Widths) || [];
      // Type3: largura vem no espaço do glifo e vale FontMatrix[0] (ex.: 1/2048), não 1/1000
      var fmx = sub === 'Type3' ? this.get(f.FontMatrix) : null, k = fmx && typeof this.get(fmx[0]) === 'number' ? Math.abs(this.get(fmx[0])) * 1000 : 1;
      ws.forEach(function (w, j) { font.widths[fc + j] = self.get(w) * k; });
    }
    var tu = f.ToUnicode;
    var p = tu && tu.ref !== undefined ? this.streamOf(tu.ref).then(function (d) { var c = parseCMap(latin1(d)); font.map = c.map; if (sub === 'Type0') font.two = true; else font.two = c.two; }) : Promise.resolve();
    return p.then(function () { if (key) self.fonts[key] = font; return font; });
  };
  /** Largura do texto em unidades de 1/1000 do tamanho da fonte. */
  function width(font, str) {
    var w = 0, two = font && font.two;
    for (var i = 0; i < str.length; i += two ? 2 : 1) {
      var c = two ? (str.charCodeAt(i) << 8) | str.charCodeAt(i + 1) : str.charCodeAt(i);
      var g = font && font.widths[c];
      w += typeof g === 'number' ? g : font ? font.dw : 500;
    }
    return w;
  }
  function decode(font, str) {
    var out = '';
    if (font && font.two) {
      for (var i = 0; i + 1 < str.length; i += 2) { var c = (str.charCodeAt(i) << 8) | str.charCodeAt(i + 1); out += font.map && font.map[c] !== undefined ? font.map[c] : ''; }
      return out;
    }
    for (var j = 0; j < str.length; j++) { var b = str.charCodeAt(j); out += font && font.map && font.map[b] !== undefined ? font.map[b] : WIN[b] || String.fromCharCode(b); }
    return out;
  }
  var WIN = { 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x80: '€' };

  /* ---------- Conteúdo da página ---------- */
  function mul(a, b) { return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]; }

  /** Lê o conteúdo de uma página (e dos "forms" que ela desenha). Devolve [{ x, y, str, size }]. */
  Doc.prototype.runContent = function (data, res, ctm0, out, depth) {
    var self = this, lx = new Lexer(latin1(data)), stack = [], fontsP = {};
    res = this.get(res) || {};
    var fontDict = this.get(res.Font) || {}, xobj = this.get(res.XObject) || {};
    Object.keys(fontDict).forEach(function (k) { fontsP[k] = self.font(fontDict[k]); });
    var names = Object.keys(fontsP);
    return Promise.all(names.map(function (k) { return fontsP[k]; })).then(function (list) {
      var fonts = {}; names.forEach(function (k, i) { fonts[k] = list[i]; });
      var ctm = ctm0.slice(), gs = [], tm = [1, 0, 0, 1, 0, 0], tlm = tm.slice(), font = null, size = 0, lead = 0, pending = [];
      function show(str) {
        var t = decode(font, str);
        if (!t) return;
        var m = mul(tm, ctm), adv = width(font, str) / 1000 * size;
        out.push({ x: m[4], y: m[5], str: t, size: Math.abs(size * (m[3] || m[0])) || size, w: adv * Math.abs(m[0]) });
        tm = mul([1, 0, 0, 1, adv, 0], tm);
      }
      function nl(tx, ty) { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm.slice(); }
      for (;;) {
        var t = lx.next();
        if (t === undefined) break;
        if (!t || t.op === undefined || Array.isArray(t)) { stack.push(t); continue; }
        var op = t.op, a = stack; stack = [];
        switch (op) {
          case 'q': gs.push(ctm.slice()); break;
          case 'Q': if (gs.length) ctm = gs.pop(); break;
          case 'cm': if (a.length >= 6) ctm = mul(a.slice(-6), ctm); break;
          case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
          case 'Tf': font = fonts[a[0] && a[0].n] || null; size = a[1] || 0; break;
          case 'TL': lead = a[0] || 0; break;
          case 'Tm': if (a.length >= 6) { tlm = a.slice(-6); tm = tlm.slice(); } break;
          case 'Td': nl(a[0] || 0, a[1] || 0); break;
          case 'TD': lead = -(a[1] || 0); nl(a[0] || 0, a[1] || 0); break;
          case 'T*': nl(0, -lead); break;
          case 'Tj': if (a[0] && a[0].str !== undefined) show(a[0].str); break;
          case "'": nl(0, -lead); if (a[0] && a[0].str !== undefined) show(a[0].str); break;
          case '"': nl(0, -lead); if (a[2] && a[2].str !== undefined) show(a[2].str); break;
          case 'TJ':
            // Espaço grande dentro do TJ separa palavras: junta com espaço
            var arr = a[0] || [];
            arr.forEach(function (x) {
              if (x && x.str !== undefined) show(x.str);
              else if (typeof x === 'number') tm = mul([1, 0, 0, 1, -x / 1000 * size, 0], tm);
            });
            break;
          case 'Do':
            var name = a[0] && a[0].n, xr = xobj[name], xo = xr && xr.ref !== undefined ? self.objs[xr.ref] : null;
            if (xo && xo.value && xo.value.Subtype && xo.value.Subtype.n === 'Form' && depth < 5) {
              var fm = xo.value.Matrix ? self.get(xo.value.Matrix) : [1, 0, 0, 1, 0, 0], cctm = mul(fm, ctm), xres = xo.value.Resources || res;
              pending.push(self.streamOf(xr.ref).then(function (d) { return self.runContent(d, xres, cctm, out, depth + 1); }));
            }
            break;
        }
      }
      return Promise.all(pending);
    });
  };

  /**
   * Extrai o texto de um PDF. bytes: Uint8Array.
   * Devolve Promise<[{ page, x, y, str, size }]>, com y crescendo para cima (como no PDF).
   */
  function extract(bytes, inflate) {
    var doc = new Doc(bytes, inflate);
    doc.scan();
    return doc.expandObjStreams().then(function () {
      var pages = doc.pages(), all = [];
      var chain = Promise.resolve();
      pages.forEach(function (pg, i) {
        chain = chain.then(function () {
          var c = doc.get(pg.node.Contents), refs = Array.isArray(pg.node.Contents) ? pg.node.Contents : Array.isArray(c) ? c : [pg.node.Contents];
          return Promise.all(refs.map(function (r) { return r && r.ref !== undefined ? doc.streamOf(r.ref) : Promise.resolve(new Uint8Array(0)); })).then(function (parts) {
            var len = parts.reduce(function (s, p) { return s + p.length + 1; }, 0), buf = new Uint8Array(len), o = 0;
            parts.forEach(function (p) { buf.set(p, o); o += p.length; buf[o++] = 10; });
            var out = [];
            return doc.runContent(buf, pg.res, [1, 0, 0, 1, 0, 0], out, 0).then(function () {
              out.forEach(function (it) { it.page = i + 1; all.push(it); });
            });
          });
        });
      });
      return chain.then(function () { return all; });
    });
  }

  /**
   * Junta os pedaços em linhas (mesma altura na página), de cima para baixo e da esquerda para a direita.
   * Devolve [{ page, y, cells: [{ x, str }], text }].
   */
  function lines(items, tol) {
    tol = tol || 2.5;
    var byPage = {};
    items.forEach(function (it) { if (it.str && it.str.trim()) (byPage[it.page] = byPage[it.page] || []).push(it); });
    var out = [];
    Object.keys(byPage).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) {
      var rows = [];
      byPage[p].slice().sort(function (a, b) { return b.y - a.y || a.x - b.x; }).forEach(function (it) {
        var r = rows.length && Math.abs(rows[rows.length - 1].y - it.y) <= tol ? rows[rows.length - 1] : null;
        if (!r) { r = { page: p, y: it.y, cells: [] }; rows.push(r); }
        r.cells.push({ x: it.x, str: it.str, size: it.size || 10, w: it.w });
      });
      rows.forEach(function (r) {
        r.cells.sort(function (a, b) { return a.x - b.x; });
        // Letras desenhadas uma a uma: junta em palavras; espaço só quando a distância passa da largura estimada
        var words = [], cur = null;
        r.cells.forEach(function (c) {
          var w = c.w != null ? c.w : c.str.length * c.size * 0.5;
          if (cur && c.x - cur.end <= c.size * 0.18 && c.x - cur.end >= -c.size * 0.5) { cur.str += c.str; cur.end = Math.max(cur.end, c.x + w); }
          else { cur = { x: c.x, str: c.str, end: c.x + w }; words.push(cur); }
        });
        r.cells = words.map(function (wd) { return { x: wd.x, str: wd.str.replace(/\s+/g, ' ').trim() }; }).filter(function (c) { return c.str; });
        r.text = r.cells.map(function (c) { return c.str; }).join(' ');
        out.push(r);
      });
    });
    return out;
  }

  var api = { extract: extract, lines: lines, parseCMap: parseCMap, toBytes: toBytes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GastosPdf = api;
})(this);
