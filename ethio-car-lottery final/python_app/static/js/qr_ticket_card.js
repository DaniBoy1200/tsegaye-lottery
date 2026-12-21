(function (global) {
  'use strict';

  // Pure JS ISO-18004 QR Code Matrix Generator (Byte mode, Level M)
  // and HTML5 Canvas High-DPI Digital Ticket Card PNG Exporter for
  // "Yoni የመኪና ዕቁብ STAREX".

  var GF_EXP = new Uint8Array(512);
  var GF_LOG = new Uint8Array(256);

  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) {
      GF_EXP[j] = GF_EXP[j - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(ecCount) {
    var poly = new Uint8Array([1]);
    for (var i = 0; i < ecCount; i++) {
      var next = new Uint8Array(poly.length + 1);
      var factor = GF_EXP[i];
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEc(data, ecCount) {
    var gen = rsGeneratorPoly(ecCount);
    var res = new Uint8Array(data.length + ecCount);
    res.set(data);
    for (var i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  var QR_SPECS_M = [
    { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1, alignment: [] },
    { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1, alignment: [6, 18] },
    { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1, alignment: [6, 22] },
    { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2, alignment: [6, 26] },
    { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2, alignment: [6, 30] },
    { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4, alignment: [6, 34] },
  ];

  function encodeUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(str || ''));
    }
    var utf8 = unescape(encodeURIComponent(String(str || '')));
    var arr = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) {
      arr[i] = utf8.charCodeAt(i);
    }
    return arr;
  }

  function generateQrMatrix(text) {
    var rawBytes = encodeUtf8Bytes(text);
    var spec = QR_SPECS_M[QR_SPECS_M.length - 1];
    for (var sIdx = 0; sIdx < QR_SPECS_M.length; sIdx++) {
      if (rawBytes.length + 2 <= QR_SPECS_M[sIdx].dataCodewords) {
        spec = QR_SPECS_M[sIdx];
        break;
      }
    }
    var payload = rawBytes.slice(0, Math.max(1, spec.dataCodewords - 2));

    var bits = [];
    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    pushBits(4, 4); // Byte mode
    pushBits(payload.length, 8);
    for (var bIdx = 0; bIdx < payload.length; bIdx++) {
      pushBits(payload[bIdx], 8);
    }

    var maxBits = spec.dataCodewords * 8;
    var terminator = Math.min(4, maxBits - bits.length);
    for (var tIdx = 0; tIdx < terminator; tIdx++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    var codewords = [];
    for (var i = 0; i < bits.length; i += 8) {
      var val = 0;
      for (var j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
      codewords.push(val);
    }
    var pads = [0xec, 0x11];
    var padIdx = 0;
    while (codewords.length < spec.dataCodewords) {
      codewords.push(pads[padIdx % 2]);
      padIdx += 1;
    }

    var blockSize = Math.floor(spec.dataCodewords / spec.blocks);
    var dataBlocks = [];
    var ecBlocks = [];
    for (var b = 0; b < spec.blocks; b++) {
      var slice = new Uint8Array(codewords.slice(b * blockSize, (b + 1) * blockSize));
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }

    var interleaved = [];
    for (var i2 = 0; i2 < blockSize; i2++) {
      for (var b2 = 0; b2 < spec.blocks; b2++) interleaved.push(dataBlocks[b2][i2]);
    }
    for (var i3 = 0; i3 < spec.ecPerBlock; i3++) {
      for (var b3 = 0; b3 < spec.blocks; b3++) interleaved.push(ecBlocks[b3][i3]);
    }

    var finalBits = [];
    for (var k = 0; k < interleaved.length; k++) {
      var byteVal = interleaved[k];
      for (var bit = 7; bit >= 0; bit--) finalBits.push((byteVal >>> bit) & 1);
    }
    if (spec.version >= 2) {
      for (var rem = 0; rem < 7; rem++) finalBits.push(0);
    }

    var n = spec.size;
    var isFunc = [];
    var baseGrid = [];
    for (var r = 0; r < n; r++) {
      var fRow = [];
      var gRow = [];
      for (var c = 0; c < n; c++) {
        fRow.push(false);
        gRow.push(false);
      }
      isFunc.push(fRow);
      baseGrid.push(gRow);
    }

    function setFunc(rr, cc, dark) {
      if (rr >= 0 && rr < n && cc >= 0 && cc < n) {
        isFunc[rr][cc] = true;
        baseGrid[rr][cc] = dark;
      }
    }

    function drawFinder(top, left) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var rr = top + dr;
          var cc = left + dc;
          if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
          var inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          var isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(rr, cc, inOuter && (isBorder || isCenter));
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, n - 7);
    drawFinder(n - 7, 0);

    if (spec.alignment.length >= 2) {
      for (var a1 = 0; a1 < spec.alignment.length; a1++) {
        for (var a2 = 0; a2 < spec.alignment.length; a2++) {
          var cr = spec.alignment[a1];
          var cc = spec.alignment[a2];
          if ((cr === 6 && cc === 6) || (cr === 6 && cc === n - 7) || (cr === n - 7 && cc === 6)) {
            continue;
          }
          for (var dr2 = -2; dr2 <= 2; dr2++) {
            for (var dc2 = -2; dc2 <= 2; dc2++) {
              var dark = Math.abs(dr2) === 2 || Math.abs(dc2) === 2 || (dr2 === 0 && dc2 === 0);
              setFunc(cr + dr2, cc + dc2, dark);
            }
          }
        }
      }
    }

    for (var ti = 8; ti < n - 8; ti++) {
      setFunc(6, ti, ti % 2 === 0);
      setFunc(ti, 6, ti % 2 === 0);
    }

    setFunc(4 * spec.version + 9, 8, true);

    for (var fi = 0; fi <= 8; fi++) {
      if (fi !== 6) {
        isFunc[8][fi] = true;
        isFunc[fi][8] = true;
      }
    }
    for (var fi2 = n - 8; fi2 < n; fi2++) {
      isFunc[8][fi2] = true;
      isFunc[fi2][8] = true;
    }

    var bitIdx = 0;
    var upward = true;
    for (var right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var step = 0; step < n; step++) {
        var row = upward ? n - 1 - step : step;
        for (var colOff = 0; colOff < 2; colOff++) {
          var col = right - colOff;
          if (!isFunc[row][col]) {
            baseGrid[row][col] = bitIdx < finalBits.length ? finalBits[bitIdx] === 1 : false;
            bitIdx += 1;
          }
        }
      }
      upward = !upward;
    }

    var formatStrings = [
      21522, // 0b101010000010010
      20773, // 0b101000100100101
      24188, // 0b101111001111100
      23371, // 0b101101101001011
      17913, // 0b100010111111001
      16590, // 0b100000011001110
      20375, // 0b100111110010111
      19104, // 0b100101010100000
    ];

    function applyMask(maskId) {
      var m = baseGrid.map(function (rowArr) { return rowArr.slice(); });
      for (var mr = 0; mr < n; mr++) {
        for (var mc = 0; mc < n; mc++) {
          if (isFunc[mr][mc]) continue;
          var invert = false;
          if (maskId === 0) invert = (mr + mc) % 2 === 0;
          else if (maskId === 1) invert = mr % 2 === 0;
          else if (maskId === 2) invert = mc % 3 === 0;
          else if (maskId === 3) invert = (mr + mc) % 3 === 0;
          else if (maskId === 4) invert = (Math.floor(mr / 2) + Math.floor(mc / 3)) % 2 === 0;
          else if (maskId === 5) invert = ((mr * mc) % 2) + ((mr * mc) % 3) === 0;
          else if (maskId === 6) invert = (((mr * mc) % 2) + ((mr * mc) % 3)) % 2 === 0;
          else invert = (((mr + mc) % 2) + ((mr * mc) % 3)) % 2 === 0;
          if (invert) m[mr][mc] = !m[mr][mc];
        }
      }
      var fmt = formatStrings[maskId];
      for (var i4 = 0; i4 <= 5; i4++) {
        var fbit = ((fmt >>> (14 - i4)) & 1) === 1;
        m[8][i4] = fbit;
        m[n - 1 - i4][8] = fbit;
      }
      m[8][7] = ((fmt >>> 8) & 1) === 1;
      m[n - 7][8] = ((fmt >>> 8) & 1) === 1;
      m[8][8] = ((fmt >>> 7) & 1) === 1;
      m[7][8] = ((fmt >>> 6) & 1) === 1;
      for (var i5 = 9; i5 <= 14; i5++) {
        var fbit2 = ((fmt >>> (14 - i5)) & 1) === 1;
        m[14 - i5][8] = fbit2;
        m[8][n - 15 + i5] = fbit2;
      }
      return m;
    }

    function scoreMask(grid) {
      var penalty = 0;
      for (var sr = 0; sr < n; sr++) {
        var runLen = 1;
        for (var sc = 1; sc < n; sc++) {
          if (grid[sr][sc] === grid[sr][sc - 1]) runLen += 1;
          else {
            if (runLen >= 5) penalty += 3 + (runLen - 5);
            runLen = 1;
          }
        }
        if (runLen >= 5) penalty += 3 + (runLen - 5);
      }
      for (var sc2 = 0; sc2 < n; sc2++) {
        var runLen2 = 1;
        for (var sr2 = 1; sr2 < n; sr2++) {
          if (grid[sr2][sc2] === grid[sr2 - 1][sc2]) runLen2 += 1;
          else {
            if (runLen2 >= 5) penalty += 3 + (runLen2 - 5);
            runLen2 = 1;
          }
        }
        if (runLen2 >= 5) penalty += 3 + (runLen2 - 5);
      }
      return penalty;
    }

    var bestGrid = applyMask(0);
    var bestScore = scoreMask(bestGrid);
    for (var mId = 1; mId < 8; mId++) {
      var cand = applyMask(mId);
      var sc = scoreMask(cand);
      if (sc < bestScore) {
        bestScore = sc;
        bestGrid = cand;
      }
    }

    return { size: n, modules: bestGrid };
  }

  function createQrSvgElement(text, sizePx) {
    var qr = generateQrMatrix(text);
    var ns = 'http://www.w3.org/2000/svg';
    var dim = Number(sizePx || 72);
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + (qr.size + 4) + ' ' + (qr.size + 4));
    svg.setAttribute('width', String(dim));
    svg.setAttribute('height', String(dim));
    svg.setAttribute('aria-label', 'Ticket verification QR code');
    svg.setAttribute('role', 'img');

    var bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('x', '0');
    bg.setAttribute('y', '0');
    bg.setAttribute('width', String(qr.size + 4));
    bg.setAttribute('height', String(qr.size + 4));
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    var d = '';
    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          d += 'M' + (c + 2) + ',' + (r + 2) + 'h1v1h-1z';
        }
      }
    }
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', '#090B0E');
    svg.appendChild(path);
    return svg;
  }

  function downloadDigitalTicketPng(ticket) {
    var width = 1080;
    var height = 620;
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#07110E');
    grad.addColorStop(0.55, '#0B1713');
    grad.addColorStop(1, '#090B0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(16, 185, 129, 0.48)';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, width - 36, height - 36);

    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fillRect(22, 22, width - 44, 112);

    ctx.fillStyle = '#10B981';
    ctx.beginPath();
    ctx.arc(82, 78, 30, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#04120B';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Y', 82, 79);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ECFDF5';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('Yoni የመኪና ዕቁብ STAREX', 132, 74);

    ctx.fillStyle = '#34D399';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('OFFICIAL VERIFIED DIGITAL TICKET RECEIPT', 132, 108);

    ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
    ctx.fillRect(width - 260, 48, 212, 46);
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 2;
    ctx.strokeRect(width - 260, 48, 212, 46);
    ctx.fillStyle = '#6EE7B7';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAID · CONFIRMED', width - 154, 77);

    var rawTicketNumber = String(ticket.ticketNumber || '').replace(/^#/, '');
    var ticketNumber = /^\d{1,4}$/.test(rawTicketNumber)
      ? rawTicketNumber.padStart(4, '0')
      : rawTicketNumber;
    var ticketId = String(ticket.ticketId || ticket.orderId || '');
    var orderId = String(ticket.orderId || '');
    var txRef = String(ticket.transactionRef || ticket.telebirrRef || '');
    var channel = String(ticket.paymentChannel || 'Telebirr');

    ctx.textAlign = 'left';
    ctx.fillStyle = '#9CA3AF';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('TICKET NUMBER', 56, 186);

    ctx.fillStyle = '#10B981';
    ctx.font = 'bold 74px monospace';
    ctx.fillText('#' + ticketNumber, 56, 260);

    function drawField(label, value, x, y, mono) {
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '600 15px sans-serif';
      ctx.fillText(label, x, y);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = mono ? 'bold 22px monospace' : 'bold 22px sans-serif';
      ctx.fillText(String(value || '').slice(0, 38), x, y + 30);
    }

    drawField('BUYER NAME', ticket.participantName || 'Verified Buyer', 56, 326, false);
    drawField('PHONE NUMBER (MASKED)', ticket.maskedPhone || '+251 9** *** ***', 56, 404, true);
    drawField('LOTTERY VEHICLE', ticket.carName || '', 56, 482, false);
    drawField('DRAW SCHEDULE', ticket.drawDateDisplay || '', 420, 326, false);
    drawField('PAYMENT CHANNEL & REF', channel + ' · ' + txRef, 420, 404, true);
    drawField(
      'CONFIRMED TOTAL',
      Number(ticket.totalPaidEtb || 0).toLocaleString('en-US') + ' ETB · ' + ticketId,
      420,
      482,
      true
    );

    var qrPayload = JSON.stringify({
      brand: 'Yoni Car Ekub',
      tkt: ticketNumber,
      tid: ticketId,
      ord: orderId,
      ref: txRef,
    });
    var qr = generateQrMatrix(qrPayload);
    var qrBoxSize = 240;
    var qrX = width - qrBoxSize - 56;
    var qrY = 164;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
    var quiet = 14;
    var cellSize = (qrBoxSize - quiet * 2) / qr.size;
    ctx.fillStyle = '#090B0E';
    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect(
            Math.floor(qrX + quiet + c * cellSize),
            Math.floor(qrY + quiet + r * cellSize),
            Math.ceil(cellSize),
            Math.ceil(cellSize)
          );
        }
      }
    }

    ctx.fillStyle = '#9CA3AF';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SCAN · ' + ticketId, qrX + qrBoxSize / 2, qrY + qrBoxSize + 24);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#6B7280';
    ctx.font = '15px sans-serif';
    ctx.fillText(
      'Order ' + orderId + ' · Verified ' + String(ticket.approvedAt || ticket.paidAt || '') + ' · Yoni የመኪና ዕቁብ STAREX',
      56,
      height - 40
    );

    var dataUrl = canvas.toDataURL('image/png');
    var link = document.createElement('a');
    link.href = dataUrl;
    link.download = 'yoni-car-ekub-ticket-' + ticketNumber + '.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  global.YoniTicketCard = {
    generateQrMatrix: generateQrMatrix,
    createQrSvgElement: createQrSvgElement,
    downloadDigitalTicketPng: downloadDigitalTicketPng,
  };
})(window);
