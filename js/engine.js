/* JB PDF engine: builds new PDF files from pages of other PDFs and pictures, adds a watermark and page numbers,
   works out page ranges and splits. Uses pdf-lib (window.PDFLib, or require('pdf-lib') under Node). No page code here. */
(function (root, factory) {
  var lib = root && root.PDFLib;
  if (!lib && typeof require === 'function') lib = require('pdf-lib');
  var api = factory(lib);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PSEngine = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : null), function (L) {
  'use strict';

  var MM = 72 / 25.4;
  var SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008] };
  var COLOURS = { grey: [0.45, 0.45, 0.45], red: [0.78, 0.09, 0.09], blue: [0.1, 0.25, 0.68], black: [0, 0, 0], green: [0.05, 0.45, 0.2] };

  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  // ---------- reading ----------
  async function loadPdf(bytes) {
    var doc;
    try { doc = await L.PDFDocument.load(bytes, { updateMetadata: false }); }
    catch (e) {
      if (e && (e.constructor && e.constructor.name === 'EncryptedPDFError' || /encrypt/i.test(String(e.message)))) throw err('locked', 'This PDF is locked or protected.');
      throw err('bad', 'This file could not be read as a PDF.');
    }
    var n = doc.getPageCount();
    if (!n) throw err('empty', 'This PDF has no pages.');
    var sizes = doc.getPages().map(function (p) {
      var b = p.getCropBox(), r = norm(p.getRotation().angle);
      return { w: b.width, h: b.height, rot: r };
    });
    return { doc: doc, count: n, sizes: sizes };
  }

  function norm(a) { a = Math.round((a || 0) / 90) * 90 % 360; return a < 0 ? a + 360 : a; }

  // ---------- ranges ----------
  // "1-3, 5, 8-" -> [[1,3],[5,5],[8,max]]; bad parts are listed in errors.
  function parseRanges(text, max) {
    var out = [], errors = [];
    String(text || '').split(/[,;\n]+/).forEach(function (part) {
      var p = part.trim().replace(/\s+/g, '').replace(/[–—]/g, '-').replace(/to/i, '-');
      if (!p) return;
      var m = /^(\d+)?(-)?(\d+)?$/.exec(p);
      if (!m || (!m[1] && !m[3])) { errors.push(part.trim()); return; }
      var a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : max) : a;
      if (a < 1 || b < 1 || a > max || b > max) { errors.push(part.trim()); return; }
      out.push(a <= b ? [a, b] : [b, a]);
    });
    return { ranges: out, errors: errors };
  }
  function rangeList(ranges) { // positions, in the order given, 1-based
    var list = [];
    ranges.forEach(function (r) { for (var i = r[0]; i <= r[1]; i++) list.push(i); });
    return list;
  }
  function inRanges(ranges, n) { for (var i = 0; i < ranges.length; i++) if (n >= ranges[i][0] && n <= ranges[i][1]) return true; return false; }

  // Groups of 1-based page positions for a split.
  function splitPlan(mode, value, count) {
    var groups = [], i;
    if (mode === 'every') {
      var n = Math.max(1, Math.floor(+value) || 1);
      for (i = 1; i <= count; i += n) { var g = []; for (var k = i; k < i + n && k <= count; k++) g.push(k); groups.push(g); }
      return { groups: groups, errors: [] };
    }
    if (mode === 'each') { for (i = 1; i <= count; i++) groups.push([i]); return { groups: groups, errors: [] }; }
    var r = parseRanges(value, count);
    r.ranges.forEach(function (x) { groups.push(rangeList([x])); });
    return { groups: groups, errors: r.errors };
  }

  // ---------- numbers ----------
  function roman(n) {
    if (n <= 0 || n >= 4000) return String(n);
    var v = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1], s = ['m', 'cm', 'd', 'cd', 'c', 'xc', 'l', 'xl', 'x', 'ix', 'v', 'iv', 'i'], out = '';
    for (var i = 0; i < v.length; i++) while (n >= v[i]) { out += s[i]; n -= v[i]; }
    return out;
  }
  function numText(n, style) { return style === 'roman' ? roman(n) : style === 'ROMAN' ? roman(n).toUpperCase() : String(n); }
  function pageLabel(o, n, total) {
    var a = numText(n, o.style), t = numText(total, o.style);
    switch (o.format) {
      case 'page': return 'Page ' + a;
      case 'pageof': return 'Page ' + a + ' of ' + t;
      case 'slash': return a + ' / ' + t;
      case 'dash': return '- ' + a + ' -';
      case 'custom': return String(o.custom || '{n}').replace(/\{n\}/gi, a).replace(/\{total\}/gi, t).slice(0, 80);
      default: return a;
    }
  }

  // Characters the built-in PDF fonts can write (Windows Latin). Others need a font file, which JB PDF does not carry.
  function badChars(text) {
    var bad = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 32 || (c > 126 && c < 160 && c !== 0) || c > 255) {
        if (/[‘’“”–—•…€™]/.test(text[i])) continue;
        if (bad.indexOf(text[i]) < 0) bad.push(text[i]);
      }
    }
    return bad;
  }

  // ---------- placing text the right way up on turned pages ----------
  // Visible page: what a reader sees after the page's turn. u,v from its lower-left corner.
  function view(page) {
    var b = page.getCropBox(), r = norm(page.getRotation().angle);
    var vw = (r === 90 || r === 270) ? b.height : b.width, vh = (r === 90 || r === 270) ? b.width : b.height;
    return {
      w: vw, h: vh, r: r,
      toPage: function (u, v) {
        if (r === 90) return [b.x + b.width - v, b.y + u];
        if (r === 180) return [b.x + b.width - u, b.y + b.height - v];
        if (r === 270) return [b.x + v, b.y + b.height - u];
        return [b.x + u, b.y + v];
      }
    };
  }
  function rot(x, y, deg) { var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; }
  // Keep the page's own drawing from changing where new marks go.
  function isolate(page) {
    page.node.normalize();
    var ctx = page.doc.context;
    var s = ctx.register(page.createContentStream(L.pushGraphicsState()));
    var e = ctx.register(page.createContentStream(L.popGraphicsState()));
    page.node.wrapContentStreams(s, e);
  }
  function colour(name) { var c = COLOURS[name] || COLOURS.grey; return L.rgb(c[0], c[1], c[2]); }

  function drawWatermark(page, font, o) {
    var vw = view(page), text = String(o.text || '').slice(0, 60);
    if (!text.trim()) return;
    var ang = Math.max(-90, Math.min(90, +o.angle || 0));
    var rad = Math.abs(ang) * Math.PI / 180;
    // Size: the text's length is a share of the width along its line inside the page.
    var reach = Math.min(vw.w / Math.max(Math.cos(rad), 1e-6), vw.h / Math.max(Math.sin(rad), 1e-6));
    var share = Math.max(0.1, Math.min(1, (+o.size || 60) / 100));
    var w1 = font.widthOfTextAtSize(text, 1);
    var size = Math.min(reach * share / w1, vw.h * 0.6, 400);
    size = Math.max(size, 6);
    var w = w1 * size, cap = size * 0.718;
    var cy = o.place === 'top' ? vw.h * 0.82 : o.place === 'bottom' ? vw.h * 0.18 : vw.h / 2;
    var off = rot(w / 2, cap / 2, ang), u = vw.w / 2 - off[0], v = cy - off[1];
    var p = vw.toPage(u, v);
    page.drawText(text, { x: p[0], y: p[1], size: size, font: font, color: colour(o.color), opacity: Math.max(0.03, Math.min(1, (+o.opacity || 20) / 100)), rotate: L.degrees(ang + vw.r) });
  }

  function drawNumber(page, font, label, o) {
    var vw = view(page), size = Math.max(6, Math.min(24, +o.size || 10)), w = font.widthOfTextAtSize(label, size);
    var m = Math.max(4, (+o.margin || 10)) * MM, pos = o.pos || 'bc', u, v;
    if (pos[1] === 'l') u = m; else if (pos[1] === 'r') u = vw.w - m - w; else u = (vw.w - w) / 2;
    v = pos[0] === 't' ? vw.h - m - size * 0.72 : m;
    if (o.box) {
      var pad = size * 0.35, bp = vw.toPage(u - pad, v - pad - size * 0.2);
      page.drawRectangle({ x: bp[0], y: bp[1], width: w + 2 * pad, height: size * 0.92 + 2 * pad, color: L.rgb(1, 1, 1), rotate: L.degrees(vw.r) });
    }
    var p = vw.toPage(u, v);
    page.drawText(label, { x: p[0], y: p[1], size: size, font: font, color: colour(o.color || 'black'), rotate: L.degrees(vw.r) });
  }

  // ---------- pictures ----------
  function imagePageSize(img, layout) {
    var iw = img.w || 1, ih = img.h || 1;
    if (layout.size === 'fit') return [595.28, 595.28 * ih / iw];
    var s = SIZES[layout.size] || SIZES.a4, land = layout.orient === 'landscape' || (layout.orient !== 'portrait' && iw > ih);
    return land ? [s[1], s[0]] : [s[0], s[1]];
  }

  // ---------- building ----------
  // pages: [{src, index, rot}] or {blank:true, w, h, rot}; sources: {id: {type:'pdf', doc} | {type:'image', bytes, kind:'jpg'|'png', w, h}}
  async function buildPdf(pages, sources, opts) {
    opts = opts || {};
    var out = await L.PDFDocument.create();
    var layout = opts.imageLayout || { size: 'a4', margin: 10, orient: 'auto' };
    // Copy pages one source at a time, so shared fonts and pictures are stored once.
    var need = {}, copied = {};
    pages.forEach(function (p) { if (!p.blank && sources[p.src] && sources[p.src].type === 'pdf') (need[p.src] = need[p.src] || []).push(p.index); });
    for (var id in need) {
      var list = need[id], got = await out.copyPages(sources[id].doc, list);
      copied[id] = {}; list.forEach(function (ix, k) { (copied[id][ix] = copied[id][ix] || []).push(got[k]); });
    }
    var embedded = {};
    for (var i = 0; i < pages.length; i++) {
      var p = pages[i], src = sources[p.src], page;
      if (p.blank) {
        page = out.addPage([p.w || 595.28, p.h || 841.89]);
        if (p.rot) page.setRotation(L.degrees(norm(p.rot)));
      } else if (src && src.type === 'pdf') {
        page = copied[p.src][p.index].shift();
        out.addPage(page);
        if (p.rot) page.setRotation(L.degrees(norm(page.getRotation().angle + p.rot)));
      } else if (src && src.type === 'image') {
        var img = embedded[p.src];
        if (!img) img = embedded[p.src] = src.kind === 'png' ? await out.embedPng(src.bytes) : await out.embedJpg(src.bytes);
        var sz = imagePageSize(src, layout), mg = layout.size === 'fit' ? 0 : Math.max(0, +layout.margin || 0) * MM;
        page = out.addPage(sz);
        var bw = sz[0] - 2 * mg, bh = sz[1] - 2 * mg, k = Math.min(bw / img.width, bh / img.height);
        page.drawImage(img, { x: (sz[0] - img.width * k) / 2, y: (sz[1] - img.height * k) / 2, width: img.width * k, height: img.height * k });
        if (p.rot) page.setRotation(L.degrees(norm(p.rot)));
      } else throw err('missing', 'A page’s file is missing.');
    }
    await stamp(out, opts);
    if (opts.title) out.setTitle(String(opts.title).slice(0, 200));
    out.setProducer('JB PDF'); out.setCreator('JB PDF');
    return out.save({ useObjectStreams: true });
  }

  async function stamp(out, opts) {
    var wm = opts.watermark, nb = opts.numbers, all = out.getPages(), n = opts.total || all.length, base = opts.base || 0;
    var useWm = wm && wm.on && String(wm.text || '').trim(), useNb = nb && nb.on;
    if (!useWm && !useNb) return;
    if (useWm && badChars(wm.text).length) throw err('chars', 'The watermark can use English letters, numbers and common signs only.');
    if (useNb && nb.format === 'custom' && badChars(nb.custom || '').length) throw err('chars', 'The page number text can use English letters, numbers and common signs only.');
    var bold = useWm ? await out.embedFont(L.StandardFonts.HelveticaBold) : null;
    var reg = useNb ? await out.embedFont(L.StandardFonts.Helvetica) : null;
    var wmRanges = useWm && wm.pages === 'range' ? parseRanges(wm.range, n).ranges : null;
    var start = useNb ? Math.max(1, Math.min(n, Math.floor(+nb.start) || 1)) : 1;
    var first = useNb ? Math.max(0, Math.floor(+nb.first) || 1) : 1;
    var last = first + (n - start);
    for (var i = 0; i < all.length; i++) {
      var pos = base + i + 1, page = all[i], doWm = false, doNb = useNb && pos >= start;
      if (useWm) doWm = wm.pages === 'first' ? pos === 1 : wmRanges ? inRanges(wmRanges, pos) : true;
      if (!doWm && !doNb) continue;
      isolate(page);
      if (doWm) drawWatermark(page, bold, wm);
      if (doNb) drawNumber(page, reg, pageLabel(nb, first + (pos - start), last), nb);
    }
  }

  // A new PDF with some pages of an existing one (used for split files).
  async function pickPages(bytes, positions, title) {
    var src = await L.PDFDocument.load(bytes), out = await L.PDFDocument.create();
    var got = await out.copyPages(src, positions.map(function (x) { return x - 1; }));
    got.forEach(function (pg) { out.addPage(pg); });
    if (title) out.setTitle(String(title).slice(0, 200));
    out.setProducer('JB PDF'); out.setCreator('JB PDF');
    return out.save({ useObjectStreams: true });
  }

  // ---------- file names ----------
  function safeName(s, d) {
    s = String(s || '').replace(/\.pdf$/i, '').replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    return s || d || 'document';
  }
  function splitNames(base, count, list) {
    var names = [], used = {}, pad = String(count).length;
    for (var i = 0; i < count; i++) {
      var nm = list && list[i] && String(list[i]).trim() ? safeName(list[i]) : safeName(base) + ' part ' + String(i + 1).padStart(Math.max(2, pad), '0');
      var key = nm.toLowerCase(), k = 2;
      while (used[key]) { nm = nm.replace(/ \(\d+\)$/, '') + ' (' + (k++) + ')'; key = nm.toLowerCase(); }
      used[key] = 1; names.push(nm + '.pdf');
    }
    return names;
  }

  return {
    loadPdf: loadPdf, buildPdf: buildPdf, pickPages: pickPages, parseRanges: parseRanges, rangeList: rangeList, splitPlan: splitPlan,
    pageLabel: pageLabel, roman: roman, badChars: badChars, safeName: safeName, splitNames: splitNames, imagePageSize: imagePageSize,
    SIZES: SIZES, MM: MM, norm: norm
  };
});
