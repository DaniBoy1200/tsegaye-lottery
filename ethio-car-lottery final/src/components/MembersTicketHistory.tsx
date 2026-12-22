import React, { useEffect, useMemo, useState } from 'react';
import { Search, Users, X } from 'lucide-react';
import { Language } from '../i18n/translations';

export interface MemberDirectoryTicket {
  number: string;
  status: 'Confirmed' | 'Previous Round' | 'Winner';
  ticketId?: string;
}

export interface MemberDirectoryMember {
  fullName: string;
  maskedPhone: string;
  phoneNumber?: string;
  country?: string;
  location?: string;
  tickets: MemberDirectoryTicket[];
  references?: string[];
}

export interface MemberDirectoryRound {
  lotteryId: string;
  vehicleName: string;
  image: string;
  status: 'Current Draw' | 'Previous Draw' | 'Test Preview';
  memberCount: number;
  ticketCount: number;
  searchText?: string;
  isDemo?: boolean;
  members: MemberDirectoryMember[];
}

interface MembersTicketHistoryProps {
  lang: Language;
  rounds: MemberDirectoryRound[];
  operatorView?: boolean;
  showTestMembers?: boolean;
  loading?: boolean;
  error?: string;
}

const DEMO_MEMBER_ROUND: MemberDirectoryRound = {
  lotteryId: '__members-demo-preview__',
  vehicleName: 'Demo Member Directory',
  image: '',
  status: 'Test Preview',
  memberCount: 3,
  ticketCount: 3,
  searchText:
    'test demo demo-only test member one test member two test member three test.tkt-001 test.tkt-007 test.tkt-042 demo-ref-001 demo-ref-007 demo-ref-042 0001 0007 0042 test phone',
  isDemo: true,
  members: [
    {
      fullName: 'Test Member One',
      maskedPhone: 'TEST: +251 9XX XXX 001',
      phoneNumber: 'TEST: +251 9XX XXX 001',
      references: ['DEMO-REF-001'],
      tickets: [{ number: '0001', status: 'Confirmed', ticketId: 'TEST-TKT-001' }],
    },
    {
      fullName: 'Test Member Two',
      maskedPhone: 'TEST: +251 9XX XXX 007',
      phoneNumber: 'TEST: +251 9XX XXX 007',
      references: ['DEMO-REF-007'],
      tickets: [{ number: '0007', status: 'Winner', ticketId: 'TEST-TKT-007' }],
    },
    {
      fullName: 'Test Member Three',
      maskedPhone: 'TEST: +251 9XX XXX 042',
      phoneNumber: 'TEST: +251 9XX XXX 042',
      references: ['DEMO-REF-042'],
      tickets: [{ number: '0042', status: 'Previous Round', ticketId: 'TEST-TKT-042' }],
    },
  ],
};

export const MembersTicketHistory: React.FC<MembersTicketHistoryProps> = ({
  lang,
  rounds,
  operatorView = false,
  showTestMembers = false,
  loading = false,
  error = '',
}) => {
  const [activeRoundId, setActiveRoundId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roundSearch, setRoundSearch] = useState('');
  const [demoPreviewVisible, setDemoPreviewVisible] = useState(false);
  const roundsWithPreview = useMemo(
    () =>
      showTestMembers && demoPreviewVisible
        ? [...rounds, DEMO_MEMBER_ROUND]
        : rounds,
    [demoPreviewVisible, rounds, showTestMembers]
  );
  const filteredRounds = useMemo(() => {
    const query = roundSearch.trim().toLowerCase();
    if (!query) return roundsWithPreview;
    return roundsWithPreview.filter((round) => {
      const membersText = round.members
        .map((member) => {
          const phone = operatorView ? member.phoneNumber || '' : member.maskedPhone;
          const references = operatorView ? (member.references || []).join(' ') : '';
          return `${member.fullName} ${phone} ${member.country || ''} ${member.location || ''} ${member.tickets
            .map((ticket) => ticket.number)
            .join(' ')} ${references}`;
        })
        .join(' ');
      return `${round.searchText || ''} ${round.vehicleName} ${membersText}`
        .toLowerCase()
        .includes(query);
    });
  }, [operatorView, roundSearch, roundsWithPreview]);
  const activeRound = roundsWithPreview.find((round) => round.lotteryId === activeRoundId) ?? null;
  const filteredMembers = useMemo(() => {
    if (!activeRound) return [];
    const query = search.trim().toLowerCase();
    if (!query) return activeRound.members;
    return activeRound.members.filter((member) => {
      const phone = operatorView ? member.phoneNumber || '' : member.maskedPhone;
      const country = member.country || '';
      const location = member.location || '';
      const ticketNumbers = member.tickets.map((ticket) => ticket.number).join(' ');
      const references = operatorView ? (member.references || []).join(' ') : '';
      return `${member.fullName} ${phone} ${country} ${location} ${ticketNumbers} ${references}`
        .toLowerCase()
        .includes(query);
    });
  }, [activeRound, operatorView, search]);

  useEffect(() => {
    if (!activeRoundId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveRoundId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRoundId]);

  const openDirectory = (round: MemberDirectoryRound) => {
    setSearch(roundSearch);
    setActiveRoundId(round.lotteryId);
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'am' ? 'የአባላት እና የትኬት ታሪክ' : lang === 'om' ? 'Miseensota & Seenaa Tikeetii' : 'Members & Ticket History'}
            </h2>
            <button
              type="button"
              onClick={() => {
                if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
                const isAmharic = lang === 'am';
                const isOromiffa = lang === 'om';
                const text = isAmharic
                  ? 'የአባላት ዝርዝር፦ የተረጋገጡ ተከፋዮችን ለማግኘት አባላት እና የትኬት ታሪክን ይክፈቱ።'
                  : isOromiffa
                    ? 'Tarreeffama Miseensotaa: miseensa fi seenaa tikeetii banuudhaan tikeetii mirkanaaʼe argadhu.'
                    : 'Member List: open Members and Ticket History to find confirmed ticket holders.';
                window.speechSynthesis.cancel();
                const utterance = new SpeechSynthesisUtterance(text);
                utterance.lang = isAmharic ? 'am-ET' : isOromiffa ? 'om-ET' : 'en-US';
                window.speechSynthesis.speak(utterance);
              }}
              className="rounded-full border border-emerald-500/40 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              aria-label="Listen to member list guidance"
            >
              🔊 {lang === 'am' ? 'ያዳምጡ' : lang === 'om' ? 'Dhaggeeffadhu' : 'Listen'}
            </button>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
            {lang === 'am' ? 'በአሁን እና ቀዳሚ የመኪና ዕጣ የተረጋገጡ ተከፋዮችን ይፈልጉ።' : lang === 'om' ? 'Miseensota tikeetii mirkanaa’an carraa ammaa fi darbee keessa barbaadi.' : 'Browse confirmed ticket holders by current and previous car round.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={roundSearch}
              onChange={(event) => setRoundSearch(event.target.value)}
              placeholder={lang === 'am' ? 'በስም፣ በትኬት ቁጥር ወይም በአገር ይፈልጉ...' : lang === 'om' ? 'Maqaa, lakkoofsa tikeetii ykn biyyaa barbaadi...' : 'Search members by name, ticket number, or country...'}
              aria-label="Search members and rounds"
              className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:border-zinc-700 dark:bg-[#11151B] dark:text-white"
            />
          </div>
          {showTestMembers && (
            <button
              type="button"
              onClick={() => setDemoPreviewVisible((visible) => !visible)}
              aria-pressed={demoPreviewVisible}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer whitespace-nowrap"
            >
              {demoPreviewVisible ? 'Hide test members' : 'Show test members'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {loading && (
        <p className="text-sm text-slate-500 dark:text-zinc-400">Loading member history...</p>
      )}
      {!loading && !error && rounds.length === 0 && !demoPreviewVisible && (
        <p className="rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 p-6 text-center text-sm text-slate-500 dark:text-zinc-400">
          No car rounds are available yet.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filteredRounds.map((round) => (
          <button
            key={round.lotteryId}
            type="button"
            onClick={() => openDirectory(round)}
            className="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-emerald-500 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:border-zinc-800 dark:bg-[#11151B] cursor-pointer"
            aria-label={`Tap photo to view all members for ${round.vehicleName}`}
          >
            <div className="relative h-44 overflow-hidden bg-slate-100 dark:bg-zinc-900">
              {round.image ? (
                <img
                  src={round.image}
                  alt={round.vehicleName}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-slate-400 dark:text-zinc-500">
                  <Users className="h-12 w-12" aria-hidden="true" />
                </div>
              )}
              <span className="absolute left-3 top-3 rounded-full border border-amber-400/70 bg-[#090B0E]/90 px-2.5 py-1 text-[11px] font-bold text-amber-300">
                {lang === 'am' ? (round.status === 'Current Draw' ? 'አሁን ያለ ዕጣ' : 'የተጠናቀቀ ዕጣ') : lang === 'om' ? (round.status === 'Current Draw' ? 'Carraa Amma' : 'Carraa Xumuramee') : round.status}
              </span>
              {round.isDemo && (
                <span className="absolute right-3 top-3 rounded-full border border-amber-500/50 bg-amber-100 px-2.5 py-1 text-[10px] font-extrabold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                  TEST ONLY
                </span>
              )}
            </div>
            <div className="space-y-2 p-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {round.vehicleName}
              </h3>
              {round.isDemo ? (
                <>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {round.memberCount} sample members · {round.ticketCount} sample tickets
                  </p>
                  <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                    Not saved or counted in draws
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {round.ticketCount.toLocaleString()} participating tickets · {round.memberCount} members
                </p>
              )}
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Tap photo to view all members
              </p>
            </div>
          </button>
        ))}
      </div>
      {!loading && !error && roundsWithPreview.length > 0 && filteredRounds.length === 0 && (
        <p className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
          No car rounds or members match your search.
        </p>
      )}

      {activeRound && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Members for ${activeRound.vehicleName}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setActiveRoundId(null);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#11151B]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-zinc-800">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {activeRound.vehicleName}
                </h3>
                {activeRound.isDemo ? (
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    TEST ONLY · Not saved or counted in draws
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {activeRound.status} · {activeRound.ticketCount} participating tickets
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveRoundId(null)}
                aria-label="Close member directory"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="border-b border-slate-200 p-4 dark:border-zinc-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={
                    activeRound.isDemo
                      ? 'Search demo name, ticket number, or phone...'
                      : 'Search by member name, ticket number, country, or location...'
                  }
                  aria-label="Search members"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:border-zinc-700 dark:bg-[#090B0E] dark:text-white"
                />
              </div>
            </div>
            <div className="overflow-y-auto p-4">
              {filteredMembers.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {filteredMembers.map((member, index) => (
                    <article
                      key={`${member.fullName}-${member.phoneNumber || member.maskedPhone}-${index}`}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-[#090B0E]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                            {member.fullName}
                          </h4>
                          <p className="mt-1 font-mono-tabular text-xs text-slate-500 dark:text-zinc-400">
                            {operatorView ? member.phoneNumber || 'Phone not recorded' : member.maskedPhone}
                            {member.country ? ` · ${member.country}` : ''}
                            {member.location ? ` · ${member.location}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {member.tickets.length} tickets
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {member.tickets.length > 0 ? (
                          member.tickets.map((ticket, ticketIndex) => (
                            <span
                              key={`${ticket.number}-${ticket.ticketId || ticketIndex}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono-tabular text-[11px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-[#11151B] dark:text-zinc-200"
                            >
                              <span>{ticket.number}</span>
                              <span className="font-sans text-[9px] text-emerald-700 dark:text-emerald-300">
                                {ticket.status}
                              </span>
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-zinc-400">
                            Ticket number not recorded.
                          </span>
                        )}
                      </div>
                      {operatorView && (member.references?.length || member.tickets.some((ticket) => ticket.ticketId)) && (
                        <div className="mt-3 break-all border-t border-slate-200 pt-2 font-mono-tabular text-[10px] text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
                          {member.references?.length ? (
                            <p>Payment reference: {member.references.join(', ')}</p>
                          ) : null}
                          {member.tickets.some((ticket) => ticket.ticketId) ? (
                            <p className="mt-1">
                              Ticket IDs: {member.tickets.map((ticket) => ticket.ticketId).filter(Boolean).join(', ')}
                            </p>
                          ) : null}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              ) : activeRound.members.length > 0 ? (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                  No members match your search.
                </p>
              ) : (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                  No confirmed ticket holders for this round yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
