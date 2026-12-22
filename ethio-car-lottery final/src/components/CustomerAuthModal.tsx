import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Lock,
  Smartphone,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { CustomerSessionState } from '../data/lotteries';
import { Language, TRANSLATIONS } from '../i18n/translations';

export type AuthModalTab = 'login' | 'register';

interface CustomerAuthModalProps {
  lang: Language;
  isOpen: boolean;
  initialTab?: AuthModalTab;
  promptNotice?: string;
  onClose: () => void;
  onAuthenticated: (session: CustomerSessionState) => void;
}

function isValidEthioPhone(raw: string): boolean {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('251') && digits.length === 12) {
    return digits[3] === '7' || digits[3] === '9';
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return digits[1] === '7' || digits[1] === '9';
  }
  if (digits.length === 9) {
    return digits[0] === '7' || digits[0] === '9';
  }
  return false;
}

function normalizeEthioPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  let localNumber = '';
  if (digits.startsWith('251') && digits.length === 12) {
    localNumber = digits.slice(3);
  } else if (digits.startsWith('0') && digits.length === 10 && (digits[1] === '7' || digits[1] === '9')) {
    localNumber = digits.slice(1);
  } else if (digits.length === 9 && (digits[0] === '7' || digits[0] === '9')) {
    localNumber = digits;
  }
  return localNumber
    ? `+251 ${localNumber.slice(0, 3)} ${localNumber.slice(3, 6)} ${localNumber.slice(6)}`
    : raw.trim();
}

const COMMON_COUNTRIES = [
  'Ethiopia',
  'UAE',
  'Saudi Arabia',
  'USA',
  'UK',
  'Canada',
  'Kenya',
  'Germany',
  'Qatar',
  'South Africa',
];

export const CustomerAuthModal: React.FC<CustomerAuthModalProps> = ({
  lang,
  isOpen,
  initialTab = 'login',
  promptNotice = '',
  onClose,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [fullName, setFullName] = useState('');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState('Ethiopia');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [pin, setPin] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [suggestSwitch, setSuggestSwitch] = useState<'register' | 'login' | null>(null);
  const [pinRequiredHighlight, setPinRequiredHighlight] = useState(false);

  const t = TRANSLATIONS[lang].customerAuth;

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialTab);
    setErrorMsg('');
    setSuggestSwitch(null);
    setPinRequiredHighlight(false);
    setIsLoading(false);
    setPin('');
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleSwitchTab = (next: AuthModalTab) => {
    setTab(next);
    setErrorMsg('');
    setSuggestSwitch(null);
    setPinRequiredHighlight(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuggestSwitch(null);
    setPinRequiredHighlight(false);

    const trimmedName = fullName.trim();
    const trimmedCountry = country.trim();
    const trimmedPhone = phoneNumber.trim();
    const trimmedPin = pin.trim();

    if (tab === 'register' && trimmedName.length < 2) {
      setErrorMsg(t.invalidNameErr);
      return;
    }
    if (tab === 'register' && trimmedCountry.length < 2) {
      setErrorMsg(t.invalidCountryErr);
      return;
    }
    if (!isValidEthioPhone(trimmedPhone)) {
      setErrorMsg(t.invalidPhoneErr);
      return;
    }
    if (!/^\d{4}$/.test(trimmedPin)) {
      setErrorMsg(t.invalidPinErr);
      return;
    }

    const normalizedPhone = normalizeEthioPhone(trimmedPhone);
    setIsLoading(true);
    try {
      const endpoint = tab === 'register' ? '/api/customer/register' : '/api/customer/login';
      const payload =
        tab === 'register'
          ? {
              fullName: trimmedName,
              location: location.trim(),
              country: trimmedCountry,
              phoneNumber: normalizedPhone,
              pin: trimmedPin,
            }
          : { phoneNumber: normalizedPhone, pin: trimmedPin };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        detail?: string;
        code?: string;
        requiresPin?: boolean;
        authenticated?: boolean;
        customer?: CustomerSessionState['customer'];
        orders?: CustomerSessionState['orders'];
        pendingTickets?: CustomerSessionState['pendingTickets'];
        soldTickets?: CustomerSessionState['soldTickets'];
        rejectedOrders?: CustomerSessionState['rejectedOrders'];
        messages?: CustomerSessionState['messages'];
        unreadMessageCount?: number;
      };

      if (!res.ok) {
        if (data.code === 'NOT_REGISTERED') {
          setSuggestSwitch('register');
        } else if (data.code === 'ALREADY_REGISTERED') {
          setSuggestSwitch('login');
        } else if (data.code === 'INVALID_PIN' || data.requiresPin) {
          setPinRequiredHighlight(true);
        }
        setErrorMsg(data.detail || 'Authentication failed.');
        return;
      }

      onAuthenticated({
        authenticated: Boolean(data.authenticated && data.customer),
        customer: data.customer ?? null,
        orders: Array.isArray(data.orders) ? data.orders : [],
        pendingTickets: Array.isArray(data.pendingTickets) ? data.pendingTickets : [],
        soldTickets: Array.isArray(data.soldTickets) ? data.soldTickets : [],
        rejectedOrders: Array.isArray(data.rejectedOrders) ? data.rejectedOrders : [],
        messages: Array.isArray(data.messages) ? data.messages : [],
        unreadMessageCount: Number(data.unreadMessageCount ?? 0),
      });
      onClose();
    } catch {
      setErrorMsg('Network error. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      id="customer-auth-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-auth-title"
      className="fixed inset-0 z-50 flex min-h-dvh items-start justify-center overflow-y-auto overscroll-contain bg-black/75 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] px-3 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="relative my-auto max-h-[94dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white pb-6 shadow-2xl dark:border-zinc-800 dark:bg-[#11151B] sm:max-h-[90dvh]">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-6 py-4 bg-slate-50 dark:bg-[#0D1015]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              {tab === 'login' ? (
                <UserCheck className="h-4 w-4" aria-hidden="true" />
              ) : (
                <UserPlus className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {TRANSLATIONS[lang].brand}
              </p>
              <h2
                id="customer-auth-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-white"
              >
                {t.modalTitle}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-slate-500 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 p-4 pb-6 sm:p-6 sm:space-y-5">
          {promptNotice && (
            <div
              role="status"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-amber-800 dark:text-amber-200 flex items-center gap-2"
            >
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span>{promptNotice}</span>
            </div>
          )}

          {/* Login / Register Tab Switcher */}
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-[#090B0E] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => handleSwitchTab('login')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                tab === 'login'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t.loginTab}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'register'}
              onClick={() => handleSwitchTab('register')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                tab === 'register'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{t.registerTab}</span>
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
            {tab === 'login' ? t.loginSubtitle : t.registerSubtitle}
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs sm:text-sm text-amber-800 dark:text-amber-200 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
              {suggestSwitch === 'register' && (
                <button
                  type="button"
                  onClick={() => handleSwitchTab('register')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.switchToRegister}</span>
                </button>
              )}
              {suggestSwitch === 'login' && (
                <button
                  type="button"
                  onClick={() => handleSwitchTab('login')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.switchToLogin}</span>
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-2.5 sm:space-y-4">
            {tab === 'register' && (
              <div>
                <label
                  htmlFor="customer-auth-fullname"
                  className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
                >
                  {t.fullNameLabel}
                </label>
                <div className="relative">
                  <User
                    className="h-4 w-4 text-slate-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="customer-auth-fullname"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setErrorMsg('');
                    }}
                    placeholder={t.fullNamePlaceholder}
                    className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] pl-10 pr-4 py-3 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {tab === 'register' && (
              <div>
                <label
                  htmlFor="customer-auth-country"
                  className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-zinc-300"
                >
                  {t.countryLabel}
                </label>
                <input
                  id="customer-auth-country"
                  type="text"
                  required
                  maxLength={80}
                  autoComplete="country-name"
                  list="customer-country-options"
                  value={country}
                  onChange={(e) => {
                    setCountry(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder={t.countryPlaceholder}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-[#090B0E] dark:text-white"
                />
                <datalist id="customer-country-options">
                  {COMMON_COUNTRIES.map((countryOption) => (
                    <option key={countryOption} value={countryOption} />
                  ))}
                </datalist>
              </div>
            )}

            {tab === 'register' && (
              <div>
                <label
                  htmlFor="customer-auth-location"
                  className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
                >
                  {t.locationLabel}
                </label>
                <input
                  id="customer-auth-location"
                  type="text"
                  maxLength={160}
                  autoComplete="address-level2"
                  value={location}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    setErrorMsg('');
                  }}
                  placeholder={t.locationPlaceholder}
                  className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] px-4 py-3 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="customer-auth-phone"
                className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
              >
                {t.phoneLabel}
              </label>
              <div className="relative">
                <Smartphone
                  className="h-4 w-4 text-slate-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="customer-auth-phone"
                  type="tel"
                  required
                  value={phoneNumber}
                  onChange={(e) => {
                    setPhoneNumber(e.target.value);
                    setErrorMsg('');
                    setSuggestSwitch(null);
                  }}
                  placeholder={t.phonePlaceholder}
                  className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] pl-10 pr-4 py-3 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="customer-auth-pin"
                className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
              >
                {t.pinLabel}
              </label>
              <div className="relative">
                <Lock
                  className={`h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                    pinRequiredHighlight
                      ? 'text-amber-500'
                      : 'text-slate-400 dark:text-zinc-500'
                  }`}
                  aria-hidden="true"
                />
                <input
                  id="customer-auth-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={4}
                  pattern="\d{4}"
                  value={pin}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/\D/g, '').slice(0, 4);
                    setPin(clean);
                    setErrorMsg('');
                  }}
                  placeholder={tab === 'login' ? t.pinLoginPlaceholder : '••••'}
                  className={`w-full rounded-lg border bg-white dark:bg-[#090B0E] pl-10 pr-4 py-3 font-mono-tabular text-sm tracking-widest text-slate-900 dark:text-white focus:outline-none ${
                    pinRequiredHighlight
                      ? 'border-amber-500 focus:border-amber-400'
                      : 'border-slate-300 dark:border-zinc-700 focus:border-emerald-500'
                  }`}
                />
              </div>
              {tab === 'register' && (
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
                  {t.pinRegisterHint}
                </p>
              )}
            </div>

            <div className="sticky bottom-0 z-10 -mx-4 px-4 pt-3 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:mx-0 sm:px-0">
            <button
              type="submit"
              disabled={isLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-3.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{tab === 'login' ? t.loggingIn : t.registering}</span>
                </>
              ) : (
                <span>{tab === 'login' ? t.loginBtn : t.registerBtn}</span>
              )}
            </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
