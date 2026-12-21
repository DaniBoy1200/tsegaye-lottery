import React, { useEffect, useRef, useState } from 'react';
import { Language, TRANSLATIONS } from '../i18n/translations';

interface StatsStripProps {
  lang: Language;
  activeCount: number;
  registeredMembersCount: number;
}

function AnimatedCounter({ target, suffix }: { target: number; suffix: string }) {
  const [value, setValue] = useState(0);
  const [hasStarted, setHasStarted] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setValue(target);
      setHasStarted(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !hasStarted) {
          setHasStarted(true);
        }
      },
      { threshold: 0.2 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasStarted, target]);

  useEffect(() => {
    if (!hasStarted) return;
    let rafId = 0;
    const duration = 1100;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [hasStarted, target]);

  return (
    <span ref={ref} className="font-mono-tabular">
      {value.toLocaleString('en-US')}
      {suffix}
    </span>
  );
}

export const StatsStrip: React.FC<StatsStripProps> = ({
  lang,
  activeCount,
  registeredMembersCount,
}) => {
  const t = TRANSLATIONS[lang].stats;
  const currency = TRANSLATIONS[lang].currency;

  const stats = [
    {
      label: t.membersLabel,
      target: registeredMembersCount,
      suffix: '',
      sublabel: t.membersSub,
    },
    {
      label: t.carsLabel,
      target: 2,
      suffix: '',
      sublabel: t.carsSub,
    },
    {
      label: t.prizeLabel,
      target: 1_000_000,
      suffix: ` ${currency}`,
      sublabel: t.prizeSub,
    },
    {
      label: t.activeLabel,
      target: activeCount,
      suffix: '',
      sublabel: t.activeSub,
    },
  ];

  return (
    <section
      aria-label="Platform Statistics"
      className="border-y border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0D1015]"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-zinc-800">
          {stats.map((stat) => (
            <div key={stat.label} className="py-7 sm:px-6 first:sm:pl-0 last:sm:pr-0">
              <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                {stat.label}
              </p>
              <p className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                <AnimatedCounter target={stat.target} suffix={stat.suffix} />
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-zinc-500">
                {stat.sublabel}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
