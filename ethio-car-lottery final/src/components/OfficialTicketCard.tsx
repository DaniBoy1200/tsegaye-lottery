import React, { useMemo, useState } from 'react';
import { Download, Send, ShieldCheck } from 'lucide-react';
import {
  DigitalTicketCardPayload,
  downloadDigitalTicketPng,
  generateQrMatrix,
} from '../lib/qrAndTicketCard';

interface OfficialTicketCardProps {
  ticket: DigitalTicketCardPayload;
}

function displayNumber(raw: string): string {
  const clean = String(raw || '').replace(/^#/, '');
  return /^\d{1,4}$/.test(clean) ? clean.padStart(4, '0') : clean;
}

export const OfficialTicketCard: React.FC<OfficialTicketCardProps> = ({ ticket }) => {
  const [error, setError] = useState('');
  const ticketNumber = displayNumber(ticket.ticketNumber);
  const verificationCode = ticket.verificationCode || ticket.ticketId;
  const qrPayload = useMemo(
    () => `YONI-TICKET:${ticket.ticketId}:${ticketNumber}:${verificationCode}`,
    [ticket.ticketId, ticketNumber, verificationCode]
  );
  const qr = useMemo(() => generateQrMatrix(qrPayload), [qrPayload]);
  const shareText = `Official Tsegaye Car Lottery ticket #${ticketNumber} · ${ticket.carName} · ${ticket.drawStatus || 'Confirmed'} · Verification code: ${verificationCode}`;

  const download = async () => {
    setError('');
    try {
      await downloadDigitalTicketPng(ticket);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to download the ticket image.');
    }
  };

  const shareUrl = (platform: 'telegram' | 'whatsapp') => {
    const text = encodeURIComponent(shareText);
    if (platform === 'telegram') {
      return `https://t.me/share/url?url=${encodeURIComponent(window.location.origin)}&text=${text}`;
    }
    return `https://wa.me/?text=${text}`;
  };

  return (
    <article className="overflow-hidden rounded-xl border border-emerald-500/40 bg-[#0B1210] text-white shadow-sm">
      {ticket.vehicleImageUrl ? (
        <img
          src={ticket.vehicleImageUrl}
          alt={ticket.carName}
          loading="lazy"
          className="h-36 w-full object-cover"
        />
      ) : (
        <div className="flex h-36 items-center justify-center bg-zinc-900 text-zinc-500">
          <span className="text-sm font-semibold">{ticket.carName}</span>
        </div>
      )}
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate text-[11px] font-bold text-emerald-300">
              Tsegaye Car Lottery · Official Ticket
            </span>
          </div>
          <span className="shrink-0 rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
            {ticket.drawStatus || 'Confirmed'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="font-mono-tabular text-3xl font-black tracking-tight text-amber-300">
              #{ticketNumber}
            </p>
            <p className="truncate text-sm font-bold">{ticket.participantName}</p>
            <p className="truncate text-xs text-zinc-300">{ticket.carName}</p>
            <p className="truncate text-[11px] text-zinc-400">{ticket.drawDateDisplay}</p>
            <p className="break-all font-mono text-[10px] text-emerald-300">
              Verify: {verificationCode}
            </p>
          </div>
          <svg
            viewBox={`0 0 ${qr.size + 2} ${qr.size + 2}`}
            className="h-[76px] w-[76px] shrink-0 rounded bg-white p-1"
            role="img"
            aria-label={`Verification QR code for ticket ${ticketNumber}`}
          >
            <rect x="0" y="0" width={qr.size + 2} height={qr.size + 2} fill="#ffffff" />
            {qr.modules.map((row, r) =>
              row.map((dark, c) =>
                dark ? (
                  <rect key={`${r}-${c}`} x={c + 1} y={r + 1} width="1" height="1" fill="#090B0E" />
                ) : null
              )
            )}
          </svg>
        </div>

        <div className="grid grid-cols-1 gap-2 border-t border-emerald-500/20 pt-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => void download()}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2 py-2 text-[11px] font-semibold text-white hover:bg-emerald-500"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download Ticket Image
          </button>
          <a
            href={shareUrl('telegram')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-sky-500/40 px-2 py-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/10"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Share via Telegram
          </a>
          <a
            href={shareUrl('whatsapp')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-green-500/40 px-2 py-2 text-[11px] font-semibold text-green-200 hover:bg-green-500/10"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Share via WhatsApp
          </a>
        </div>
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      </div>
    </article>
  );
};
