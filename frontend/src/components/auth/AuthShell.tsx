'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

/** Moldura das telas de acesso: fundo claro do tema, logotipo e cartão central. */
export function AuthShell({
  children,
  backTo = '/',
  width = 'max-w-xl',
}: {
  children: React.ReactNode;
  backTo?: string | null;
  width?: string;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" aria-label="EduHub, página inicial">
          <Image src="/logo-lateral.png" alt="EduHub" width={120} height={32} className="h-8 w-auto" priority />
        </Link>
        {backTo && (
          <Link href={backTo} className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-primary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar
          </Link>
        )}
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-12 pt-4 sm:items-center">
        <div className={`w-full ${width} rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10`}>{children}</div>
      </main>
    </div>
  );
}

export function Steps({ current, labels }: { current: 1 | 2 | 3; labels: [string, string, string] }) {
  return (
    <ol className="mx-auto mb-8 flex w-full max-w-md items-center gap-2" aria-label="Etapas do cadastro">
      {labels.map((label, index) => {
        const step = (index + 1) as 1 | 2 | 3;
        const active = step === current;
        const done = step < current;
        return (
          <li key={label} className="flex flex-1 items-center gap-2" aria-current={active ? 'step' : undefined}>
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${active || done ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600'}`}
            >
              {step}
            </span>
            <span className={`text-xs leading-tight ${active ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{label}</span>
            {step < 3 && <span aria-hidden="true" className="ml-1 hidden h-px flex-1 bg-slate-200 sm:block" />}
          </li>
        );
      })}
    </ol>
  );
}
