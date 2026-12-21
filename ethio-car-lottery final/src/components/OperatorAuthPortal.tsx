import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { OperatorSessionProfile } from '../data/lotteries';
import { LANG_OPTIONS, Language, TRANSLATIONS } from '../i18n/translations';

interface OperatorAuthPortalProps {
  lang: Language;
  onSelectLang: (next: Language) => void;
  onReturnCustomer: () => void;
  sessionOperator?: OperatorSessionProfile | null;
  mustChangePassword?: boolean;
  onAuthenticated: (operator: OperatorSessionProfile, mustChangePassword: boolean) => void;
  onLogout?: () => Promise<void>;
}

export const OperatorAuthPortal: React.FC<OperatorAuthPortalProps> = ({
  lang,
  onSelectLang,
  onReturnCustomer,
  sessionOperator = null,
  mustChangePassword = false,
  onAuthenticated,
  onLogout,
}) => {
  const tl = TRANSLATIONS[lang];
  const t = tl.portal;

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');

  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('+251 9');
  const [permitNumber, setPermitNumber] = useState('');

  const [currentTempPassword, setCurrentTempPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingMsg, setPendingMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setPendingMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const res = await fetch('/api/operator/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          loginId: loginId.trim(),
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        code?: string;
        detail?: string;
        mustChangePassword?: boolean;
        operator?: OperatorSessionProfile;
      };
      if (!res.ok) {
        if (data.code === 'PENDING_APPROVAL') {
          setPendingMsg(data.detail || t.opPendingNotice);
        } else {
          setErrorMsg(data.detail || `Login failed (HTTP ${res.status})`);
        }
        return;
      }
      if (data.operator) {
        onAuthenticated(data.operator, Boolean(data.mustChangePassword));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error during login.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setPendingMsg('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const res = await fetch('/api/operator/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          companyName: companyName.trim(),
          fullName: fullName.trim(),
          email: email.trim(),
          phoneNumber: phoneNumber.trim(),
          permitNumber: permitNumber.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        code?: string;
        detail?: string;
        message?: string;
      };
      if (!res.ok) {
        if (data.code === 'ALREADY_PENDING') {
          setPendingMsg(data.detail || t.opPendingNotice);
        } else {
          setErrorMsg(data.detail || `Registration failed (HTTP ${res.status})`);
        }
        return;
      }
      setSuccessMsg(data.message || t.opRegisterSuccessNotice);
      setCompanyName('');
      setFullName('');
      setPermitNumber('');
      setLoginId(email.trim());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error during registration.');
    } finally {
      setBusy(false);
    }
  };

  const handleForceChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (newPassword !== confirmPassword) {
      setErrorMsg(t.opPwdMismatchErr);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/operator/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          currentPassword: currentTempPassword,
          newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        detail?: string;
        operator?: OperatorSessionProfile;
      };
      if (!res.ok) {
        setErrorMsg(data.detail || `Unable to update password (HTTP ${res.status})`);
        return;
      }
      if (data.operator) {
        onAuthenticated(data.operator, false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090B0E] text-zinc-100 flex flex-col justify-center items-center px-4 py-12 relative">
      <div className="h-[2px] w-full fixed top-0 inset-x-0 bg-gradient-to-r from-emerald-600 via-amber-500 to-red-600" />

      <div className="absolute top-4 right-4">
        <div
          role="group"
          aria-label="Language"
          className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-[#12161E] p-0.5"
        >
          <Globe className="h-3.5 w-3.5 text-emerald-400 ml-1.5 mr-0.5" aria-hidden="true" />
          {LANG_OPTIONS.map((opt) => {
            const active = opt.code === lang;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => onSelectLang(opt.code)}
                aria-label={opt.label}
                aria-pressed={active}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'bg-emerald-600 text-white' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {opt.short}
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#11151B] p-6 sm:p-8 shadow-2xl space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 shrink-0">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-emerald-400 truncate">
                {tl.brand}
              </p>
              <h1 className="font-display text-lg font-bold text-white truncate">
                {t.companyTitle}
              </h1>
            </div>
          </div>
          {sessionOperator && onLogout && (
            <button
              type="button"
              onClick={() => {
                onLogout().catch(() => {});
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 hover:border-red-500/50 px-2.5 py-1.5 text-xs text-zinc-300 hover:text-red-300 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.signOut}</span>
            </button>
          )}
        </div>

        {/* Force First-Login Password Change View */}
        {sessionOperator && mustChangePassword ? (
          <form onSubmit={handleForceChangePassword} className="space-y-4">
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.opForcePwdTitle}</span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">{t.opForcePwdDesc}</p>
              <p className="text-xs font-mono-tabular text-emerald-300 pt-1">
                {sessionOperator.companyName} · {sessionOperator.email}
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="op-current-temp-pwd"
                className="block text-xs font-medium text-zinc-300"
              >
                {t.opCurrentTempPwdLabel}
              </label>
              <input
                id="op-current-temp-pwd"
                type="password"
                value={currentTempPassword}
                onChange={(e) => setCurrentTempPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] px-3 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="op-new-pwd"
                className="block text-xs font-medium text-zinc-300"
              >
                {t.opNewPwdLabel}
              </label>
              <input
                id="op-new-pwd"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t.opNewPwdPlaceholder}
                autoComplete="new-password"
                className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] px-3 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="op-confirm-pwd"
                className="block text-xs font-medium text-zinc-300"
              >
                {t.opConfirmPwdLabel}
              </label>
              <input
                id="op-confirm-pwd"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] px-3 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{t.opSetPasswordBtn}</span>
            </button>
          </form>
        ) : (
          <>
            <p className="text-xs text-zinc-400 leading-relaxed">{t.opAuthSubtitle}</p>

            {/* Two-Tab Toggle: Operator Login | Register Operator / Company */}
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-[#090B0E] p-1">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setErrorMsg('');
                  setPendingMsg('');
                  setSuccessMsg('');
                }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'login'
                    ? 'bg-emerald-600 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.opLoginTab}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setErrorMsg('');
                  setPendingMsg('');
                  setSuccessMsg('');
                }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'register'
                    ? 'bg-emerald-600 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.opRegisterTab}
              </button>
            </div>

            {pendingMsg && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-start gap-2.5 leading-relaxed">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{pendingMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-200 flex items-start gap-2.5 leading-relaxed">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-300 flex items-start gap-2.5 leading-relaxed">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {tab === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="op-login-id"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opLoginIdLabel}
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="op-login-id"
                      type="text"
                      required
                      value={loginId}
                      onChange={(e) => setLoginId(e.target.value)}
                      placeholder={t.opLoginIdPlaceholder}
                      autoComplete="username"
                      className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] pl-9 pr-3 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="op-login-password"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opPasswordLabel}
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="op-login-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.opPasswordPlaceholder}
                      autoComplete="current-password"
                      className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] pl-9 pr-3 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{busy ? t.opSigningInBtn : t.opSignInBtn}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="op-reg-company"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opCompanyNameLabel}
                  </label>
                  <div className="relative">
                    <Building2 className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="op-reg-company"
                      type="text"
                      required
                      minLength={2}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder={t.opCompanyNamePlaceholder}
                      className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] pl-9 pr-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="op-reg-fullname"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opFullNameLabel}
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="op-reg-fullname"
                      type="text"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t.opFullNamePlaceholder}
                      className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] pl-9 pr-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="op-reg-email"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opEmailLabel}
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="op-reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t.opEmailPlaceholder}
                      className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] pl-9 pr-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="op-reg-phone"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opPhoneLabel}
                  </label>
                  <div className="relative">
                    <Phone className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="op-reg-phone"
                      type="tel"
                      required
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder={t.opPhonePlaceholder}
                      className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] pl-9 pr-3 py-2 font-mono-tabular text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="op-reg-permit"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    {t.opPermitLabel}
                  </label>
                  <input
                    id="op-reg-permit"
                    type="text"
                    value={permitNumber}
                    onChange={(e) => setPermitNumber(e.target.value)}
                    placeholder={t.opPermitPlaceholder}
                    className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{busy ? t.opSubmittingBtn : t.opRequestAccessBtn}</span>
                </button>
              </form>
            )}
          </>
        )}

        <button
          type="button"
          onClick={onReturnCustomer}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-800 hover:border-zinc-600 px-4 py-2.5 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.returnCustomer}</span>
        </button>
      </div>
    </div>
  );
};
