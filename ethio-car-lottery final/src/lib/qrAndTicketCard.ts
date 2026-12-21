/**
 * Pure TypeScript ISO-18004 QR Code Matrix Generator (Byte mode, Level M)
 * and HTML5 Canvas High-DPI Digital Ticket Card PNG Exporter for
 * "Yoni የመኪና ዕቁብ STAREX".
 */

// GF(256) with primitive polynomial 0x11D (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignment: number[];
}

// Level M specifications for Versions 1..6 (supports up to 106 UTF-8 bytes)
const QR_SPECS_M: QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1, alignment: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1, alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1, alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2, alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2, alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4, alignment: [6, 34] },
];

export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrix {
  const encoder = new TextEncoder();
  const rawBytes = encoder.encode(text);
  // Byte mode overhead: 4 bits mode + 8 bits length + 4 bits terminator = 2 bytes
  const spec =
    QR_SPECS_M.find((s) => rawBytes.length + 2 <= s.dataCodewords) ||
    QR_SPECS_M[QR_SPECS_M.length - 1];
  const payload = rawBytes.slice(0, Math.max(1, spec.dataCodewords - 2));

  // Build bit buffer
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode indicator
  pushBits(payload.length, 8);
  for (const b of payload) {
    pushBits(b, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < spec.dataCodewords) {
    codewords.push(pads[padIdx % 2]);
    padIdx += 1;
  }

  // Split into RS blocks (for versions 1..6 level M all blocks are equal size!)
  const blockSize = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = new Uint8Array(codewords.slice(b * blockSize, (b + 1) * blockSize));
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const interleaved: number[] = [];
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) interleaved.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) interleaved.push(ecBlocks[b][i]);
  }

  const finalBits: number[] = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i--) finalBits.push((byte >>> i) & 1);
  }
  // Remainder bits (Versions 2..6 have 7 remainder bits)
  if (spec.version >= 2) {
    for (let i = 0; i < 7; i++) finalBits.push(0);
  }

  const n = spec.size;
  const isFunc = Array.from({ length: n }, () => Array<boolean>(n).fill(false));
  const baseGrid = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      isFunc[r][c] = true;
      baseGrid[r][c] = dark;
    }
  };

  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFunc(rr, cc, inOuter && (isBorder || isCenter));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Alignment pattern
  if (spec.alignment.length >= 2) {
    const centers = spec.alignment;
    for (const cr of centers) {
      for (const cc of centers) {
        if ((cr === 6 && cc === 6) || (cr === 6 && cc === n - 7) || (cr === n - 7 && cc === 6)) {
          continue;
        }
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setFunc(cr + dr, cc + dc, dark);
          }
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Dark module
  setFunc(4 * spec.version + 9, 8, true);

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = n - 8; i < n; i++) {
    isFunc[8][i] = true;
    isFunc[i][8] = true;
  }

  // Place data bits zigzag
  let bitIdx = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let colOff = 0; colOff < 2; colOff++) {
        const c = right - colOff;
        if (!isFunc[r][c]) {
          baseGrid[r][c] = bitIdx < finalBits.length ? finalBits[bitIdx] === 1 : false;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate 8 masks (Level M = 00 -> format bits with BCH)
  const formatStrings = [
    0b101010000010010,
    0b101000100100101,
    0b101111001111100,
    0b101101101001011,
    0b100010111111001,
    0b100000011001110,
    0b100111110010111,
    0b100101010100000,
  ];

  const applyMask = (maskId: number): boolean[][] => {
    const m = baseGrid.map((row) => row.slice());
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (isFunc[r][c]) continue;
        let invert = false;
        switch (maskId) {
          case 0:
            invert = (r + c) % 2 === 0;
            break;
          case 1:
            invert = r % 2 === 0;
            break;
          case 2:
            invert = c % 3 === 0;
            break;
          case 3:
            invert = (r + c) % 3 === 0;
            break;
          case 4:
            invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
            break;
          case 5:
            invert = ((r * c) % 2) + ((r * c) % 3) === 0;
            break;
          case 6:
            invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
            break;
          default:
            invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
            break;
        }
        if (invert) m[r][c] = !m[r][c];
      }
    }

    const fmt = formatStrings[maskId];
    for (let i = 0; i <= 5; i++) {
      const bit = ((fmt >>> (14 - i)) & 1) === 1;
      m[8][i] = bit;
      m[n - 1 - i][8] = bit;
    }
    m[8][7] = ((fmt >>> 8) & 1) === 1;
    m[n - 7][8] = ((fmt >>> 8) & 1) === 1;
    m[8][8] = ((fmt >>> 7) & 1) === 1;
    m[7][8] = ((fmt >>> 6) & 1) === 1;
    for (let i = 9; i <= 14; i++) {
      const bit = ((fmt >>> (14 - i)) & 1) === 1;
      m[14 - i][8] = bit;
      m[8][n - 15 + i] = bit;
    }
    return m;
  };

  const scoreMask = (grid: boolean[][]): number => {
    let penalty = 0;
    for (let r = 0; r < n; r++) {
      let runLen = 1;
      for (let c = 1; c < n; c++) {
        if (grid[r][c] === grid[r][c - 1]) {
          runLen += 1;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    for (let c = 0; c < n; c++) {
      let runLen = 1;
      for (let r = 1; r < n; r++) {
        if (grid[r][c] === grid[r - 1][c]) {
          runLen += 1;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    return penalty;
  };

  let bestGrid = applyMask(0);
  let bestScore = scoreMask(bestGrid);
  for (let maskId = 1; maskId < 8; maskId++) {
    const candidate = applyMask(maskId);
    const sc = scoreMask(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestGrid = candidate;
    }
  }

  return { size: n, modules: bestGrid };
}

export interface DigitalTicketCardPayload {
  orderId: string;
  ticketId: string;
  ticketNumber: string;
  participantName: string;
  maskedPhone: string;
  carName: string;
  drawDateDisplay: string;
  paymentChannel: string;
  transactionRef: string;
  totalPaidEtb: number;
  approvedAt: string;
  vehicleImageUrl?: string;
  drawStatus?: string;
  verificationCode?: string;
}

export async function downloadDigitalTicketPng(ticket: DigitalTicketCardPayload): Promise<void> {
  const width = 1080;
  const height = 620;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const photo = ticket.vehicleImageUrl
    ? await new Promise<HTMLImageElement | null>((resolve) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        const timeout = window.setTimeout(() => resolve(null), 5000);
        image.onload = () => {
          window.clearTimeout(timeout);
          resolve(image);
        };
        image.onerror = () => {
          window.clearTimeout(timeout);
          resolve(null);
        };
        image.src = ticket.vehicleImageUrl || '';
      })
    : null;

  // Dark luxury card background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#07110E');
  grad.addColorStop(0.55, '#0B1713');
  grad.addColorStop(1, '#090B0E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Outer emerald card border
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.48)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, width - 36, height - 36);

  // Accent header strip
  ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
  ctx.fillRect(22, 22, width - 44, 112);

  // Emblem badge
  ctx.fillStyle = '#10B981';
  ctx.beginPath();
  ctx.arc(82, 78, 30, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#04120B';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Y', 82, 79);

  // Brand title
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ECFDF5';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('Yoni የመኪና ዕቁብ STAREX', 132, 74);

  ctx.fillStyle = '#34D399';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('OFFICIAL VERIFIED DIGITAL TICKET RECEIPT', 132, 108);

  // Verified pill top-right
  ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
  ctx.fillRect(width - 260, 48, 212, 46);
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 2;
  ctx.strokeRect(width - 260, 48, 212, 46);
  ctx.fillStyle = '#6EE7B7';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAID · CONFIRMED', width - 154, 77);

  // Vehicle photo
  ctx.fillStyle = '#111827';
  ctx.fillRect(56, 150, 330, 150);
  if (photo?.naturalWidth) {
    const scale = Math.max(330 / photo.naturalWidth, 150 / photo.naturalHeight);
    const sourceWidth = 330 / scale;
    const sourceHeight = 150 / scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(56, 150, 330, 150);
    ctx.clip();
    ctx.drawImage(
      photo,
      (photo.naturalWidth - sourceWidth) / 2,
      (photo.naturalHeight - sourceHeight) / 2,
      sourceWidth,
      sourceHeight,
      56,
      150,
      330,
      150
    );
    ctx.restore();
  } else {
    ctx.fillStyle = '#9CA3AF';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ticket.carName.slice(0, 32), 221, 230);
  }

  const rawTicketNumber = String(ticket.ticketNumber || '').replace(/^#/, '');
  const displayTicketNumber = /^\d{1,4}$/.test(rawTicketNumber)
    ? rawTicketNumber.padStart(4, '0')
    : rawTicketNumber;

  // Ticket Number centerpiece
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9CA3AF';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('TICKET NUMBER', 420, 186);

  ctx.fillStyle = '#10B981';
  ctx.font = 'bold 74px monospace';
  ctx.fillText(`#${displayTicketNumber}`, 420, 260);

  // Lottery & Buyer metadata
  const drawField = (label: string, value: string, x: number, y: number, mono = false) => {
    ctx.fillStyle = '#9CA3AF';
    ctx.font = '600 15px sans-serif';
    ctx.fillText(label, x, y);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = mono ? 'bold 22px monospace' : 'bold 22px sans-serif';
    ctx.fillText(value.slice(0, 38), x, y + 30);
  };

  drawField('BUYER NAME', ticket.participantName || 'Verified Buyer', 56, 326);
  drawField('PHONE NUMBER (MASKED)', ticket.maskedPhone, 56, 404, true);
  drawField('LOTTERY VEHICLE', ticket.carName, 56, 482);
  drawField('DRAW SCHEDULE', ticket.drawDateDisplay, 420, 326);
  drawField('DRAW STATUS', ticket.drawStatus || 'Confirmed · Draw scheduled', 420, 404);
  drawField('PAYMENT CHANNEL & REF', `${ticket.paymentChannel} · ${ticket.transactionRef}`, 420, 482, true);
  drawField(
    'VERIFICATION CODE',
    ticket.verificationCode || ticket.ticketId,
    56,
    552,
    true
  );

  // QR Code container on right
  const qrPayload = JSON.stringify({
    brand: 'Yoni Car Ekub',
    tkt: displayTicketNumber,
    tid: ticket.ticketId,
    v: ticket.verificationCode || ticket.ticketId,
  });
  const qr = generateQrMatrix(qrPayload);
  const qrBoxSize = 240;
  const qrX = width - qrBoxSize - 56;
  const qrY = 164;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX, qrY, qrBoxSize, qrBoxSize);
  const quiet = 14;
  const cellSize = (qrBoxSize - quiet * 2) / qr.size;
  ctx.fillStyle = '#090B0E';
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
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
  ctx.fillText(`SCAN · ${ticket.ticketId}`, qrX + qrBoxSize / 2, qrY + qrBoxSize + 24);

  // Footer
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6B7280';
  ctx.font = '15px sans-serif';
  ctx.fillText(
    `Order ${ticket.orderId} · Verified ${ticket.approvedAt} · Yoni የመኪና ዕቁብ STAREX`,
    56,
    height - 18
  );

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `yoni-car-ekub-ticket-${ticket.ticketNumber}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
