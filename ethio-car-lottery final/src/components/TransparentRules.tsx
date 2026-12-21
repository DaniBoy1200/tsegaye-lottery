import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileCheck2 } from 'lucide-react';
import { AuditRecord } from '../data/lotteries';
import { Language, TRANSLATIONS } from '../i18n/translations';

interface TransparentRulesProps {
  lang: Language;
  auditLogs: AuditRecord[];
}

export const TransparentRules: React.FC<TransparentRulesProps> = ({ lang, auditLogs }) => {
  const [showAuditLog, setShowAuditLog] = useState(false);
  const t = TRANSLATIONS[lang].rules;

  return (
    <section
      id="rules"
      className="py-16 sm:py-20 bg-white dark:bg-[#0D1015] border-b border-slate-200 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-amber-600 dark:text-amber-400 mb-2">
              {t.kicker}
            </p>
            <h2
              className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              {t.title}
            </h2>
            <p className="mt-3 text-base text-slate-600 dark:text-zinc-400 leading-relaxed">
              {t.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAuditLog((prev) => !prev)}
            className="inline-flex items-center gap-2 self-start md:self-auto rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-[#11151B] px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileCheck2
              className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <span>{showAuditLog ? t.hideAudit : t.inspectAudit}</span>
            {showAuditLog ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {t.items.map((rule) => (
            <div
              key={rule.number}
              className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] p-6"
            >
              <span className="font-mono-tabular text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {t.rulePrefix} {rule.number}
              </span>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-2 mb-2.5">
                {rule.title}
              </h3>
              <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
                {rule.description}
              </p>
            </div>
          ))}
        </div>

        {showAuditLog && (
          <div className="mt-8 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {t.auditTitle}
              </h3>
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                {t.auditSub}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400 bg-white dark:bg-[#090B0E]">
                  <tr>
                    <th className="py-3 px-6 font-medium">{t.colDrawId}</th>
                    <th className="py-3 px-4 font-medium">{t.colVehicle}</th>
                    <th className="py-3 px-4 font-medium">{t.colDate}</th>
                    <th className="py-3 px-4 font-medium">{t.colPool}</th>
                    <th className="py-3 px-4 font-medium">{t.colWinning}</th>
                    <th className="py-3 px-4 font-medium">{t.colHash}</th>
                    <th className="py-3 px-6 font-medium">{t.colObserver}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800 text-slate-700 dark:text-zinc-300">
                  {auditLogs.map((row) => (
                    <tr
                      key={row.drawId}
                      className="hover:bg-white/70 dark:hover:bg-zinc-900/50 transition-colors"
                    >
                      <td className="py-3.5 px-6 font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white">
                        {row.drawId}
                      </td>
                      <td className="py-3.5 px-4 font-medium">{row.vehicle}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-zinc-400">
                        {row.drawDate}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-xs">
                        {row.totalPool.toLocaleString('en-US')}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                        {row.winningTicket}
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-xs text-slate-500 dark:text-zinc-400">
                        {row.verificationHash}
                      </td>
                      <td className="py-3.5 px-6 text-xs">{row.observer}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
