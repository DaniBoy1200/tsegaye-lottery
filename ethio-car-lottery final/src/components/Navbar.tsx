import React, { useState } from 'react';
import { ArrowLeft, Bell, Globe, LogOut, Menu, Ticket, UserCheck, X } from 'lucide-react';
import { CustomerProfile } from '../data/lotteries';
import { LANG_OPTIONS, Language, TRANSLATIONS } from '../i18n/translations';
import yoniLogo from '../assets/images/yoni-car-raffle-logo.png';

interface NavbarProps {
  lang: Language;
  onSelectLang: (next: Language) => void;
  onJoinClick: () => void;
  activeSection: string | null;
  onSelectSection: (section: string | null) => void;
  customerSession?: CustomerProfile | null;
  unreadMessages?: number;
  onOpenAuth?: (tab?: 'login' | 'register') => void;
  onLogout?: () => void;
  onOpenMyTickets?: () => void;
  onOpenMessages?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  lang,
  onSelectLang,
  onJoinClick,
  activeSection,
  onSelectSection,
  customerSession,
  unreadMessages = 0,
  onOpenAuth,
  onLogout,
  onOpenMyTickets,
  onOpenMessages,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const t = TRANSLATIONS[lang];

  const sectionHref = (section: string) => `/?section=${section}&lang=${lang}`;

  const navLinks = [
    { id: 'lotteries', label: t.nav.lotteries },
    { id: 'how-it-works', label: t.nav.howItWorks },
    { id: 'rules', label: t.nav.rules },
    { id: 'winners', label: t.nav.winners },
    { id: 'dashboard', label: t.nav.dashboard },
  ];

  return (
    <>
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 dark:border-zinc-800/80 bg-white/95 dark:bg-[#090B0E]/95 backdrop-blur-md">
      <div
        className="h-[2px] w-full bg-gradient-to-r from-emerald-600 via-amber-500 to-red-600"
        aria-hidden="true"
      />
      <div className="app-nav-inner mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 h-16">
        <div className="app-nav-brand flex items-center gap-3 shrink-0">
          {activeSection && (
            <a
              href={`/?lang=${lang}`}
              onClick={(e) => {
                e.preventDefault();
                setMobileOpen(false);
                onSelectSection(null);
              }}
              aria-label={t.nav.backBtn}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t.nav.backBtn}</span>
            </a>
          )}
          <a
            href={`/?lang=${lang}`}
            onClick={(e) => {
              e.preventDefault();
              setMobileOpen(false);
              onSelectSection(null);
            }}
            className="shrink-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            aria-label={t.brand}
          >
            <img
              src={yoniLogo}
              alt={t.brand}
              className="h-11 w-auto max-w-[180px] object-contain"
            />
          </a>
        </div>

        <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-zinc-300">
          {navLinks.map((link) => {
            const isCurrent =
              activeSection === link.id ||
              (link.id === 'winners' && activeSection === 'live-draw');
            return (
              <a
                key={link.id}
                href={sectionHref(link.id)}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectSection(link.id);
                }}
                className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b ${
                  isCurrent
                    ? 'text-emerald-600 dark:text-emerald-400 border-emerald-500 font-semibold'
                    : 'border-transparent hover:text-slate-900 dark:hover:text-white hover:border-emerald-500'
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        <div className="app-nav-controls flex items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex items-center gap-0.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-[#11151B] p-0.5 shrink-0"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 ml-1.5 mr-0.5 hidden sm:block" aria-hidden="true" />
            {LANG_OPTIONS.map((opt) => {
              const active = opt.code === lang;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => onSelectLang(opt.code)}
                  aria-label={opt.label}
                  aria-pressed={active}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.short}
                </button>
              );
            })}
          </div>

          {customerSession ? (
            <div className="app-nav-user inline-flex min-w-0 items-center gap-2">
              {onOpenMessages && (
                <button
                  type="button"
                  onClick={onOpenMessages}
                  aria-label={t.nav.messages}
                  title={t.nav.messages}
                  className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] hover:border-emerald-500/60 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Bell className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="hidden xl:inline">{t.nav.messages}</span>
                  {unreadMessages > 0 && (
                    <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-600 px-1 font-mono-tabular text-[10px] font-bold text-white">
                      {unreadMessages}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenMyTickets}
                className="app-nav-profile inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                title={t.nav.myTickets}
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="max-w-[88px] sm:max-w-[110px] truncate">{customerSession.participantName}</span>
                <span className="app-nav-phone font-mono-tabular text-[11px] opacity-80">
                  ({customerSession.maskedPhone})
                </span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="app-nav-logout inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] hover:border-red-500/50 hover:text-red-600 dark:hover:text-red-400 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.nav.logout}</span>
              </button>
            </div>
          ) : (
            onOpenAuth && (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCheck className="h-4 w-4" aria-hidden="true" />
                <span>{t.nav.loginRegister}</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={onJoinClick}
            className="hidden sm:inline-flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {t.nav.joinNow}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="lg:hidden inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-800 p-2 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-900 min-w-[44px] min-h-[44px]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0D1015] px-4 py-4 space-y-2">
          {activeSection && (
            <a
              href={`/?lang=${lang}`}
              onClick={(e) => {
                e.preventDefault();
                setMobileOpen(false);
                onSelectSection(null);
              }}
              className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{t.nav.backBtn}</span>
            </a>
          )}
          {navLinks.map((link) => (
            <a
              key={link.id}
              href={sectionHref(link.id)}
              onClick={(e) => {
                e.preventDefault();
                setMobileOpen(false);
                onSelectSection(link.id);
              }}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800/70"
            >
              {link.label}
            </a>
          ))}

          {customerSession ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                    {customerSession.participantName}
                  </p>
                  <p className="font-mono-tabular text-slate-600 dark:text-zinc-400">
                    {customerSession.phoneNumber}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout?.();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-600 dark:text-red-300"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.nav.logout}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenMyTickets?.();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-white dark:bg-[#11151B] px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.nav.myTickets}</span>
                </button>
                {onOpenMessages && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onOpenMessages();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-200"
                  >
                    <Bell className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                    <span>{t.nav.messages}</span>
                    {unreadMessages > 0 && (
                      <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-600 px-1 font-mono-tabular text-[10px] font-bold text-white">
                        {unreadMessages}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>
          ) : (
            onOpenAuth && (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenAuth('login');
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <UserCheck className="h-4 w-4" aria-hidden="true" />
                <span>{t.nav.loginRegister}</span>
              </button>
            )
          )}

          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onJoinClick();
              }}
              className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-3 text-sm font-semibold text-white transition-colors"
            >
              {t.nav.joinNow}
            </button>
          </div>
        </div>
      )}
    </header>
    <div className="app-mobile-actions lg:hidden" aria-label="Quick actions">
      <a
        href="tel:+251911204800"
        className="inline-flex items-center justify-center rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 py-2 text-center text-xs font-bold text-emerald-300"
      >
        Call Agent / ይደውሉልን
      </a>
      <button
        type="button"
        onClick={onJoinClick}
        className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-zinc-950"
      >
        Lucky Pick
      </button>
    </div>
    </>
  );
};

