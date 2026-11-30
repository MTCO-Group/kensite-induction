/* Makes the one-page A4 induction record as a PDF, in the browser, with no outside libraries.
   Text uses Helvetica, which every PDF reader has built in. The layout follows design/Record.dc.html
   and is worked out in that design's 794 x 1123 pixel grid, then scaled to A4 points.
   All wording is passed in by app.js from content/induction.json. */
(function () {
  'use strict';

  var PX = 0.75;                    // 1 design pixel = 0.75 PDF points (794px = A4 width)
  var PAGE_W = 595.28, PAGE_H = 841.89;
  var GREEN = '#0d823b', GREY = '#40424a', LIGHT = '#dadada', WHITE = '#ffffff';

  // Standard Helvetica character widths (per 1000 units) for characters 32 to 126.
  var W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  var W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  // Characters outside plain ASCII that WinAnsi can show: [code, regular width, bold width]
  var SPECIAL = {
    '‘': [0x91, 222, 278], '’': [0x92, 222, 278], '“': [0x93, 333, 500], '”': [0x94, 333, 500],
    '–': [0x96, 556, 556], '—': [0x97, 1000, 1000], '•': [0x95, 350, 350], '…': [0x85, 1000, 1000],
    '€': [0x80, 556, 556], '−': [0x2D, 333, 333]
  };

  function code(ch) {
    var c = ch.charCodeAt(0);
    if ((c >= 32 && c < 127) || (c >= 160 && c <= 255)) return c;
    if (SPECIAL[ch]) return SPECIAL[ch][0];
    return 63; // '?'
  }
  function charWidth(ch, bold) {
    var c = ch.charCodeAt(0);
    if (c >= 32 && c < 127) return (bold ? W_BOLD : W_REG)[c - 32];
    if (SPECIAL[ch]) return SPECIAL[ch][bold ? 2 : 1];
    var base = ch.normalize ? ch.normalize('NFD')[0] : ch;
    if (base !== ch && base.charCodeAt(0) < 127) return charWidth(base, bold);
    return 556;
  }
  function textWidth(str, size, bold, spacing) {
    var w = 0;
    for (var i = 0; i < str.length; i++) w += charWidth(str[i], bold);
    return w / 1000 * size + (spacing || 0) * str.length;
  }
  function wrap(str, size, bold, maxW, spacing) {
    var out = [];
    String(str).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        var tryLine = line ? line + ' ' + w : w;
        if (!line || textWidth(tryLine, size, bold, spacing) <= maxW) line = tryLine;
        else { out.push(line); line = w; }
      });
      out.push(line);
    });
    return out;
  }
  function rgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(function (v) { return v.toFixed(3); }).join(' ');
  }
  function num(v) { return (Math.round(v * 100) / 100).toString(); }
  function pdfString(str) {
    var s = '';
    for (var i = 0; i < str.length; i++) {
      var c = code(str[i]);
      if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
      else s += String.fromCharCode(c);
    }
    return '(' + s + ')';
  }

  /* Drawing in design pixels, top-left origin. */
  function Canvas() { this.ops = []; }
  Canvas.prototype.rect = function (x, y, w, h, color) {
    this.ops.push(rgb(color) + ' rg ' + num(x * PX) + ' ' + num(PAGE_H - (y + h) * PX) + ' ' + num(w * PX) + ' ' + num(h * PX) + ' re f');
  };
  Canvas.prototype.strokeRect = function (x, y, w, h, color, lw) {
    this.ops.push(rgb(color) + ' RG ' + num(lw * PX) + ' w ' + num(x * PX) + ' ' + num(PAGE_H - (y + h) * PX) + ' ' + num(w * PX) + ' ' + num(h * PX) + ' re S');
  };
  Canvas.prototype.line = function (x1, y1, x2, y2, color, lw) {
    this.ops.push(rgb(color) + ' RG ' + num(lw * PX) + ' w ' + num(x1 * PX) + ' ' + num(PAGE_H - y1 * PX) + ' m ' + num(x2 * PX) + ' ' + num(PAGE_H - y2 * PX) + ' l S');
  };
  // Draws one line of text whose line box starts at top y. Returns nothing.
  Canvas.prototype.text = function (str, x, y, size, o) {
    o = o || {};
    var spacing = o.spacing || 0, bold = !!o.bold;
    if (o.upper) str = str.toUpperCase();
    if (o.align === 'right') x = x - textWidth(str, size, bold, spacing);
    var baseline = y + size * 0.95;
    this.ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + num(size * PX) + ' Tf ' + num(spacing * PX) + ' Tc ' + rgb(o.color || GREY) + ' rg ' +
      num(x * PX) + ' ' + num(PAGE_H - baseline * PX) + ' Td ' + pdfString(str) + ' Tj ET');
  };
  // Wrapped paragraph. Returns height used.
  Canvas.prototype.para = function (str, x, y, maxW, size, o) {
    o = o || {};
    var lh = size * (o.lineHeight || 1.35), self = this;
    var lines = wrap(o.upper ? String(str).toUpperCase() : str, size, o.bold, maxW, o.spacing);
    lines.forEach(function (l, i) { self.text(l, x, y + i * lh, size, o); });
    return lines.length * lh;
  };
  Canvas.prototype.measure = function (str, maxW, size, o) {
    o = o || {};
    return wrap(o.upper ? String(str).toUpperCase() : str, size, o.bold, maxW, o.spacing).length * size * (o.lineHeight || 1.35);
  };
  Canvas.prototype.image = function (x, y, w, h) {
    this.ops.push('q ' + num(w * PX) + ' 0 0 ' + num(h * PX) + ' ' + num(x * PX) + ' ' + num(PAGE_H - (y + h) * PX) + ' cm /Im1 Do Q');
  };

  /* Reads a JPEG's size so it can be placed in the PDF as it is. */
  function readJpeg(bytes) {
    if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return null;
    var i = 2;
    while (i < bytes.length) {
      if (bytes[i] !== 0xFF) { i++; continue; }
      var m = bytes[i + 1];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        return { bytes: bytes, height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], components: bytes[i + 9] };
      }
      i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
    }
    return null;
  }

  /* Lays out the record. d = data from app.js, logo = readJpeg() result or null. */
  function layout(d, logo) {
    var c = new Canvas();
    var L = 60, R = 794 - 60, CW = R - L, y = 56;

    // Header: company and title on the left, logo and date produced on the right.
    var rightBottom = y;
    if (logo) {
      var lh = 30, lw = lh * logo.width / logo.height;
      c.image(R - lw, y, lw, lh);
      rightBottom = y + lh + 8;
    }
    d.produced.forEach(function (line, i) { c.text(line, R, rightBottom + i * 15, 11, { align: 'right' }); });
    rightBottom += d.produced.length * 15;
    c.text(d.company, L, y, 12, { bold: true, color: GREEN, upper: true, spacing: 1.4 });
    c.text(d.title, L, y + 20, 34, { bold: true });
    y = Math.max(y + 20 + 40, rightBottom) + 12;
    c.rect(L, y, CW, 6, GREEN);
    y += 6 + 22;

    // The person: two columns of underlined fields.
    var colW = (CW - 28) / 2;
    for (var r = 0; r < d.fields.length; r += 2) {
      var rowH = 0;
      d.fields.slice(r, r + 2).forEach(function (f, k) {
        var x = L + k * (colW + 28);
        c.text(f.label, x, y, 11, { bold: true, color: GREEN, upper: true, spacing: 0.9 });
        var vh = c.para(f.value || '', x, y + 19, colW, 15, { bold: true, lineHeight: 1.3 });
        var bottom = 19 + vh + 6;
        c.line(x, y + bottom, x + colW, y + bottom, GREY, 1);
        rowH = Math.max(rowH, bottom);
      });
      y += rowH + 16;
    }
    y += 6;

    // Statement.
    y += c.para(d.statement, L, y, CW, 14) + 18;

    // Section table.
    var widths = [184, 66, 48, 76, 98, 68, 74];
    var scale = CW / widths.reduce(function (a, b) { return a + b; }, 0);
    widths = widths.map(function (w) { return w * scale; });
    var padX = 8, padY = 8, top = y;
    function row(cells, size, header) {
      var h = 0;
      cells.forEach(function (cell, i) {
        var bold = header || i === 0 || i === cells.length - 1;
        h = Math.max(h, c.measure(cell, widths[i] - padX * 2, size, { bold: bold, lineHeight: 1.25 }));
      });
      h += padY * 2;
      if (header) c.rect(L, y, CW, h, GREEN);
      var x = L;
      cells.forEach(function (cell, i) {
        var last = i === cells.length - 1;
        var bold = header || i === 0 || last;
        c.para(cell, x + padX, y + padY, widths[i] - padX * 2, size, {
          bold: bold, lineHeight: 1.25, color: header ? WHITE : (last ? GREEN : GREY)
        });
        x += widths[i];
      });
      y += h;
      if (!header) c.line(L, y, R, y, LIGHT, 1);
    }
    row(d.headers, 12, true);
    d.rows.forEach(function (cells) { row(cells, 13, false); });
    c.strokeRect(L, top, CW, y - top, LIGHT, 1);
    y += 20;

    // Boxes: Cora practical and quiz attempts.
    var n = d.boxes.length, gap = 16, bw = (CW - gap * (n - 1)) / n, pad = 13;
    var bh = 0;
    d.boxes.forEach(function (b) {
      bh = Math.max(bh, 6 + pad + 13 * 1.35 + 4 + c.measure(b.text, bw - pad * 2, 13) + pad);
    });
    d.boxes.forEach(function (b, i) {
      var x = L + i * (bw + gap);
      c.strokeRect(x, y, bw, bh, LIGHT, 1);
      c.rect(x, y, bw, 6, GREEN);
      c.text(b.title, x + pad, y + 6 + pad, 13, { bold: true });
      c.para(b.text, x + pad, y + 6 + pad + 13 * 1.35 + 4, bw - pad * 2, 13);
    });
    y += bh + 22;

    // Declaration and signatures.
    y += c.para(d.declaration, L, y, CW, 13) + 14;
    var sw = (CW - 28) / 2;
    d.signatures.forEach(function (label, i) {
      var x = L + i * (sw + 28);
      c.line(x, y + 44, x + sw, y + 44, GREY, 1);
      c.text(label, x, y + 50, 12);
    });
    y += 44 + 6 + 16;

    // Footer at the bottom of the page.
    var fh = c.measure(d.footer, CW - 28, 13, { bold: true }) + 24;
    var fy = 1123 - 56 - fh;
    c.rect(L, fy, CW, fh, GREEN);
    c.para(d.footer, L + 14, fy + 12, CW - 28, 13, { bold: true, color: WHITE });

    return c.ops.join('\n');
  }

  /* Puts the page together as PDF file bytes. */
  function build(d, logo) {
    var content = layout(d, logo);
    function bin(str) { var a = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) a[i] = str.charCodeAt(i) & 255; return a; }
    var contentBytes = bin(content);
    var objects = [];
    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + '] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >>' +
      (logo ? ' /XObject << /Im1 7 0 R >>' : '') + ' >> >>');
    objects.push({ dict: '<< /Length ' + contentBytes.length + ' >>', stream: contentBytes });
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    if (logo) {
      var cs = logo.components === 1 ? '/DeviceGray' : logo.components === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
      objects.push({ dict: '<< /Type /XObject /Subtype /Image /Width ' + logo.width + ' /Height ' + logo.height +
        ' /ColorSpace ' + cs + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + logo.bytes.length + ' >>', stream: logo.bytes });
    }
    objects.push('<< /Title ' + pdfString(d.docTitle || '') + ' /Producer (Kensite Induction app) >>');
    var infoNum = objects.length;

    var chunks = [], offsets = [], length = 0;
    function add(part) { var b = typeof part === 'string' ? bin(part) : part; chunks.push(b); length += b.length; }
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    objects.forEach(function (o, i) {
      offsets.push(length);
      add((i + 1) + ' 0 obj\n');
      if (typeof o === 'string') add(o + '\n');
      else { add(o.dict + '\nstream\n'); add(o.stream); add('\nendstream\n'); }
      add('endobj\n');
    });
    var xref = length;
    var x = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    offsets.forEach(function (off) { x += String(off).padStart(10, '0') + ' 00000 n \n'; });
    x += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R /Info ' + infoNum + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    add(x);

    var out = new Uint8Array(length), pos = 0;
    chunks.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  }

  window.KensiteRecord = { build: build, readJpeg: readJpeg, textWidth: textWidth };
})();
