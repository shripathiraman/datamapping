/*
 * dmh-xlsx.js — Data Mapping Hub · reads and writes Excel .xlsx files with no
 * library (FR-28, FR-29; US-13 AC-1, US-14).
 *
 * An .xlsx file is a ZIP of XML parts. Reading: find the ZIP's central
 * directory, inflate the parts we need (the browser's DecompressionStream
 * 'deflate-raw', or Node's zlib in the tests), and read the cells of each
 * sheet as text. Writing: build the XML parts of a workbook with one data
 * sheet (header, example row, drop-down lists on the listed columns) and an
 * "Allowed values" sheet the drop-downs point at, and store them in a ZIP
 * without compression. No DOM is used, so the module is tested alone in Node.
 */
(function (root) {
  'use strict';

  var DMH = root.DMH = root.DMH || {};
  var X = DMH.xlsx = {};

  X.MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  X.MAX_UNZIPPED = 50 * 1024 * 1024;   // refuse a file that would unpack to more than this
  X.MAX_DATA_ROWS = 5001;              // drop-downs reach this far down the sheet
  X.MAX_SHEET_ROW = 1048576;
  X.MAX_COLS = 200;                    // columns read per row (templates have 15 or fewer)
  var TOO_BIG = 'The file is too big to open';
  var DAMAGED = 'The file is damaged: a part of it could not be unpacked';

  /* ------------------------------------------------------------------ */
  /* Bytes and text                                                      */
  /* ------------------------------------------------------------------ */

  function utf8(s) { return new TextEncoder().encode(s); }
  function fromUtf8(b) { return new TextDecoder('utf-8').decode(b); }

  var CRC_TABLE = (function () {
    var t = new Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
      t[n] = c >>> 0;
    }
    return t;
  })();

  X.crc32 = function (bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) { c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  };

  function xmlEsc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      // characters XML 1.0 does not allow
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }

  function xmlText(s) {
    return String(s).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, function (m, e) {
      if (e === 'lt') { return '<'; }
      if (e === 'gt') { return '>'; }
      if (e === 'amp') { return '&'; }
      if (e === 'quot') { return '"'; }
      if (e === 'apos') { return "'"; }
      var code = e.charAt(1) === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }).replace(/_x([0-9a-fA-F]{4})_/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); });
  }

  /** "A" -> 0, "AB" -> 27. */
  X.colIndex = function (letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) { n = n * 26 + (letters.charCodeAt(i) - 64); }
    return n - 1;
  };

  /** 0 -> "A", 27 -> "AB". */
  X.colName = function (i) {
    var s = '';
    i += 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  };

  /* ------------------------------------------------------------------ */
  /* ZIP                                                                 */
  /* ------------------------------------------------------------------ */

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  /** The entries of a ZIP: { name: { method, size, data (still compressed) } }, or throws. */
  X.unzipEntries = function (bytes) {
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) { throw new Error('not a zip'); }
    var count = u16(bytes, eocd + 10);
    var p = u32(bytes, eocd + 16);
    var out = {};
    var total = 0;
    for (var n = 0; n < count; n++) {
      if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) { throw new Error('bad zip directory'); }
      var method = u16(bytes, p + 10);
      var crc = u32(bytes, p + 16);
      var csize = u32(bytes, p + 20);
      var size = u32(bytes, p + 24);
      var nameLen = u16(bytes, p + 28);
      var extraLen = u16(bytes, p + 30);
      var commentLen = u16(bytes, p + 32);
      var local = u32(bytes, p + 42);
      var name = fromUtf8(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (local + 30 > bytes.length || u32(bytes, local) !== 0x04034b50) { throw new Error('bad zip entry'); }
      var start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      if (start + csize > bytes.length) { throw new Error('bad zip entry'); }
      total += size;
      if (total > X.MAX_UNZIPPED) { throw new Error('too big'); }
      out[name] = { method: method, crc: crc, size: size, data: bytes.subarray(start, start + csize) };
    }
    return out;
  };

  /** Inflate raw DEFLATE in the browser. Resolves to a Uint8Array. */
  X.NO_INFLATE = 'This browser cannot open .xlsx files. Use a current Chrome, Edge, Firefox or Safari, or save the file as CSV UTF-8 and upload that.';
  X.browserInflate = function (data, limit) {
    var stream;
    try {
      // 'deflate-raw' needs Chrome or Edge 103+, Firefox 113+, Safari 16.4+; older ones throw here
      stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    } catch (e) {
      return Promise.reject(new Error(X.NO_INFLATE));
    }
    // Read chunk by chunk and stop at the cap: the sizes a ZIP advertises can lie (a "zip bomb").
    var reader = stream.getReader(), chunks = [], total = 0, cap = limit == null ? X.MAX_UNZIPPED : limit;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(total), at = 0;
          chunks.forEach(function (c) { out.set(c, at); at += c.length; });
          return out;
        }
        total += r.value.length;
        if (total > cap) { reader.cancel(); throw new Error(TOO_BIG); }
        chunks.push(r.value);
        return pump();
      });
    }
    return pump().catch(function (e) {
      throw new Error(e.message === TOO_BIG ? TOO_BIG : DAMAGED);
    });
  };

  /** The bytes of one ZIP entry. budget: { left } bytes still allowed for the whole file. */
  function entryBytes(entry, inflate, budget) {
    if (entry.method !== 0 && entry.method !== 8) { return Promise.reject(new Error('This .xlsx uses a compression the hub cannot read. Save it again in Excel.')); }
    var limit = budget.left;
    if (limit <= 0) { return Promise.reject(new Error(TOO_BIG)); }
    return Promise.resolve().then(function () { return entry.method === 0 ? entry.data : inflate(entry.data, limit); }).then(function (b) {
      budget.left -= b.length;
      if (b.length > limit || budget.left < 0) { throw new Error(TOO_BIG); }
      // a damaged part can still unpack to well-formed XML with changed values
      if (X.crc32(b) !== entry.crc) { throw new Error(DAMAGED); }
      return b;
    });
  }

  /** A ZIP of the files [{ name, text }], stored without compression. */
  X.zip = function (files) {
    var locals = [], centrals = [], offset = 0;
    files.forEach(function (f) {
      var name = utf8(f.name);
      var data = typeof f.text === 'string' ? utf8(f.text) : f.text;
      var crc = X.crc32(data);
      var lh = new Uint8Array(30 + name.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);          // names are UTF-8
      dv.setUint16(8, 0, true);               // stored
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0x21, true);           // 1980-01-01, so the same input gives the same bytes
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true);
      lh.set(name, 30);
      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      locals.push(lh, data);
      centrals.push(ch);
      offset += lh.length + data.length;
    });
    var cdSize = centrals.reduce(function (n, c) { return n + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    var parts = locals.concat(centrals, [end]);
    var out = new Uint8Array(offset + cdSize + 22);
    var at = 0;
    parts.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  };

  /* ------------------------------------------------------------------ */
  /* Reading a workbook                                                  */
  /* ------------------------------------------------------------------ */

  function attr(s, name) {
    var m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(s);
    return m ? xmlText(m[1]) : null;
  }

  /** The text of <t> runs in a shared or inline string, without phonetic runs. */
  function runsText(xml) {
    var s = '';
    xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').replace(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g, function (m, t) { s += t ? xmlText(t) : ''; return ''; });
    return s;
  }

  function sharedStrings(xml) {
    var out = [];
    if (!xml) { return out; }
    xml.replace(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g, function (m, inner) { out.push(inner ? runsText(inner) : ''); return ''; });
    return out;
  }

  function numberText(v) {
    var n = Number(v);
    if (!isFinite(n)) { return v; }
    return String(parseFloat(n.toPrecision(15)));
  }

  /**
   * The rows of a sheet's XML as arrays of text. Row i of the result is sheet row i + 1.
   * Blank rows are holes (the array is sparse), so a sheet whose rows are far apart costs
   * nothing. Every row is read (the unpacked-size cap bounds the work), so the row limit is
   * applied by rowsOf to the rows that count, after comment rows are left out.
   */
  X.sheetCells = function (xml, shared) {
    var rows = [];
    var rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, rm;
    var next = 1;
    while ((rm = rowRe.exec(xml))) {
      var rNum = Number(attr(rm[1], 'r')) || next;
      // Excel sheets end at row 1,048,576; a bigger number is a damaged or crafted file
      if (!(rNum >= 1 && rNum <= X.MAX_SHEET_ROW && rNum % 1 === 0)) { throw new Error('This sheet has a row number Excel does not allow (' + attr(rm[1], 'r') + ')'); }
      next = rNum + 1;
      var cells = [];
      var cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm, col = 0;
      while ((cm = cellRe.exec(rm[2] || ''))) {
        var ref = attr(cm[1], 'r');
        if (ref) { col = X.colIndex(ref.replace(/[0-9]+$/, '')); }
        var t = attr(cm[1], 't') || 'n';
        var inner = cm[2] || '';
        var vm = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        var v = vm ? xmlText(vm[1]) : '';
        var text;
        if (t === 's') { text = shared[Number(v)] || ''; }
        else if (t === 'inlineStr') { text = runsText(inner); }
        else if (t === 'b') { text = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : ''; }
        else if (t === 'n' && v !== '') { text = numberText(v); }
        else { text = v; }
        // an import uses at most a few dozen columns; cells far to the right are not read,
        // so a sheet with cells near column XFD cannot blow every row up to 16,384 slots
        if (col >= X.MAX_COLS) { col += 1; continue; }
        while (cells.length < col) { cells.push(''); }
        cells[col] = text;
        col += 1;
      }
      if (!cells.some(function (c) { return c !== ''; })) { continue; }
      rows[rNum - 1] = cells;
    }
    return rows;
  };

  function partPath(target) {
    target = target.replace(/\\/g, '/');
    if (target.charAt(0) === '/') { return target.slice(1); }
    var parts = ('xl/' + target).split('/'), out = [];
    parts.forEach(function (p) { if (p === '..') { out.pop(); } else if (p && p !== '.') { out.push(p); } });
    return out.join('/');
  }

  /**
   * The sheets of an .xlsx file, in workbook order: [{ name, cells }].
   * bytes: Uint8Array. inflate: function (Uint8Array) -> Uint8Array or a Promise of one
   * (defaults to the browser's). Rejects with a message a user can act on.
   */
  X.read = function (bytes, inflate) {
    inflate = inflate || X.browserInflate;
    var entries;
    try { entries = X.unzipEntries(bytes); }
    catch (e) {
      return Promise.reject(new Error(e.message === 'too big' ? 'The file is too big to open' :
        'This is not an .xlsx file. Save it in Excel as Excel Workbook (.xlsx) or CSV UTF-8 and try again.'));
    }
    var budget = { left: X.MAX_UNZIPPED };
    function text(name) {
      var e = entries[name];
      return e ? entryBytes(e, inflate, budget).then(fromUtf8) : Promise.resolve('');
    }
    if (!entries['xl/workbook.xml']) { return Promise.reject(new Error('This file has no Excel workbook in it')); }
    // one part at a time, so the size budget is charged before the next part starts
    var parts = [];
    return ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].reduce(function (p, name) {
      return p.then(function () { return text(name); }).then(function (t) { parts.push(t); });
    }, Promise.resolve()).then(function () {
      var rels = {};
      parts[1].replace(/<Relationship\b([^>]*)\/?>/g, function (m, a) { rels[attr(a, 'Id')] = attr(a, 'Target'); return ''; });
      var shared = sharedStrings(parts[2]);
      var sheets = [];
      parts[0].replace(/<sheet\b([^>]*)\/?>/g, function (m, a) {
        var target = rels[attr(a, 'r:id')];
        if (target) { sheets.push({ name: attr(a, 'name') || '', path: partPath(target), hidden: !!attr(a, 'state') && attr(a, 'state') !== 'visible' }); }
        return '';
      });
      // one sheet at a time, so the size budget holds across sheets
      var out = [];
      return sheets.reduce(function (p, s) {
        return p.then(function () { return text(s.path); }).then(function (xml) {
          out.push({ name: s.name, hidden: s.hidden, cells: X.sheetCells(xml, shared) });
        });
      }, Promise.resolve()).then(function () { return out; });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Writing a template workbook                                         */
  /* ------------------------------------------------------------------ */

  function cellXml(ref, value, style) {
    return '<c r="' + ref + '" t="inlineStr"' + (style ? ' s="' + style + '"' : '') + '><is><t xml:space="preserve">' + xmlEsc(value) + '</t></is></c>';
  }

  function sheetXml(rows, opts) {
    var cols = opts.widths ? '<cols>' + opts.widths.map(function (w, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"' + (opts.textCols ? ' style="2"' : '') + '/>';
    }).join('') + '</cols>' : '';
    var data = rows.map(function (r, ri) {
      return '<row r="' + (ri + 1) + '">' + r.map(function (v, ci) {
        return v === '' || v == null ? '' : cellXml(X.colName(ci) + (ri + 1), v, ri === 0 && opts.header ? 1 : opts.textCols ? 2 : 0);
      }).join('') + '</row>';
    }).join('');
    var views = opts.header ? '<sheetViews><sheetView workbookViewId="0"' + (opts.selected ? ' tabSelected="1"' : '') +
      '><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
    var dv = opts.validations && opts.validations.length ? '<dataValidations count="' + opts.validations.length + '">' + opts.validations.map(function (v) {
      return '<dataValidation type="list" errorStyle="warning" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="' + v.sqref + '"' +
        ' errorTitle="Not in the list" error="' + xmlEsc('Pick a value from the list. The hub checks every row when you upload.') + '">' +
        '<formula1>' + xmlEsc(v.formula) + '</formula1></dataValidation>';
    }).join('') + '</dataValidations>' : '';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      views + cols + '<sheetData>' + data + '</sheetData>' + dv + '</worksheet>';
  }

  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFDEEBFF"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  function sheetRef(name) { return "'" + name.replace(/'/g, "''") + "'"; }

  /**
   * An .xlsx template as bytes (Uint8Array).
   * spec: { sheet: 'Mappings', rows: [[header...], [example...]], lists: [{ column, title, values }],
   *         help: ['line', ...] }. Each list becomes a column of the "Allowed values" sheet and a
   * drop-down on its column of the data sheet, from row 2 to row MAX_DATA_ROWS.
   */
  X.template = function (spec) {
    var head = spec.rows[0];
    var lists = (spec.lists || []).filter(function (l) { return l.values.length && head.indexOf(l.column) !== -1; });
    var LISTS = 'Allowed values';
    var names = [], validations = [];
    lists.forEach(function (l, i) {
      var col = X.colName(i);
      var name = 'List_' + l.column.replace(/[^A-Za-z0-9]+/g, '_');
      names.push('<definedName name="' + name + '">' + xmlEsc(sheetRef(LISTS) + '!$' + col + '$2:$' + col + '$' + (l.values.length + 1)) + '</definedName>');
      var c = X.colName(head.indexOf(l.column));
      validations.push({ sqref: c + '2:' + c + X.MAX_DATA_ROWS, formula: name });
    });
    var listRows = [lists.map(function (l) { return l.title || l.column; })];
    var longest = lists.reduce(function (n, l) { return Math.max(n, l.values.length); }, 0);
    for (var r = 0; r < longest; r++) { listRows.push(lists.map(function (l) { return l.values[r] == null ? '' : l.values[r]; })); }
    var helpRows = (spec.help || []).map(function (h) { return [h]; });

    var sheets = [
      { name: spec.sheet, xml: sheetXml(spec.rows, { header: true, selected: true, textCols: true, validations: validations,
        widths: head.map(function (h) { return Math.max(14, Math.min(40, h.length + 6)); }) }) },
      { name: LISTS, xml: sheetXml(listRows, { header: true, widths: lists.map(function () { return 32; }) }) }
    ];
    if (spec.plain) { sheets.pop(); }   // an export: one sheet, no lists
    if (helpRows.length) { sheets.push({ name: 'How to fill', xml: sheetXml(helpRows, { widths: [110] }) }); }

    var files = [
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) {
          return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        }).join('') + '</Types>' },
      { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>' },
      { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + xmlEsc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') +
        '</sheets>' + (names.length ? '<definedNames>' + names.join('') + '</definedNames>' : '') + '</workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) {
          return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
        }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>' },
      { name: 'xl/styles.xml', text: STYLES }
    ].concat(sheets.map(function (s, i) { return { name: 'xl/worksheets/sheet' + (i + 1) + '.xml', text: s.xml }; }));
    return X.zip(files);
  };

  /**
   * A plain one-sheet .xlsx (US-06): a header row and the rows as text, so
   * IDs and codes keep their leading zeros. Formatting is the header row only.
   */
  X.table = function (sheet, rows) {
    return X.template({ sheet: sheet, rows: rows, lists: [], plain: true });
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = X;
  }
})(typeof window !== 'undefined' ? window : globalThis);
