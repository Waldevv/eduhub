'use client';

// Cabeçalho e progresso das três etapas da aula. Largura fixa em todas as etapas,
// então título e círculos ficam exatamente no mesmo lugar ao trocar de etapa.
import Link from 'next/link';
import { ArrowLeft, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';

const labels = ['Informações', 'Estrutura', 'Revisão'] as const;

export function LessonFlowHeader({
  current,
  title,
  subtitle,
  backTo,
  titleAdornment,
}: {
  current: 1 | 2 | 3;
  title: string;
  subtitle?: string;
  backTo: string;
  titleAdornment?: React.ReactNode;
}) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-4xl px-6 pt-4">
        <Button variant="ghost" size="sm" className="-ml-3 mb-2" asChild>
          <Link href={backTo}><ArrowLeft />Voltar</Link>
        </Button>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-1.5 text-2xl font-semibold text-slate-900">
              {title}
              {titleAdornment}
            </h1>
            {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          </div>
        </div>

        <nav aria-label="Progresso da aula" className="py-5">
          <ol className="flex items-center gap-4">
            {labels.map((label, index) => {
              const step = index + 1;
              const reached = step <= current;
              const active = step === current;
              return (
                <li key={label} className="contents">
                  <div className="flex items-center gap-2" aria-current={active ? 'step' : undefined}>
                    <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${reached ? 'bg-primary text-white' : 'bg-slate-200 text-slate-600'}`}>
                      {step}
                    </span>
                    <span className={active ? 'text-sm font-medium text-slate-900' : 'text-sm font-medium text-slate-600'}>
                      <span className="sr-only">{active ? 'Etapa atual: ' : reached ? 'Etapa anterior: ' : 'Próxima etapa: '}</span>
                      {label}
                    </span>
                  </div>
                  {step < labels.length && <div aria-hidden="true" className={`h-0.5 flex-1 ${step < current ? 'bg-primary' : 'bg-slate-200'}`} />}
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
    </header>
  );
}

// Faixa de ações logo acima do container da etapa, alinhada à direita.
// Mesma posição nas 3 etapas: Editar em leitura, Cancelar e Salvar em edição.
// Na criação não aparece, porque lá os botões ficam embaixo.
export function LessonFlowActions({
  readOnly,
  onEdit,
  onCancel,
  onSave,
  saveDisabled = false,
  saving = false,
}: {
  readOnly: boolean;
  onEdit?: () => void;
  onCancel?: () => void;
  onSave?: () => void;
  saveDisabled?: boolean;
  saving?: boolean;
}) {
  if (readOnly && !onEdit) return null;
  if (!readOnly && !onSave) return null;
  return (
    <div className="mx-auto max-w-4xl px-6 pt-6">
      <div className="flex h-10 items-center justify-end gap-2">
        {readOnly ? (
          <Button variant="outline" onClick={onEdit}><Pencil />Editar</Button>
        ) : (
          <>
            <Button variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
            <Button onClick={onSave} disabled={saveDisabled || saving}>{saving ? 'Salvando...' : 'Salvar'}</Button>
          </>
        )}
      </div>
    </div>
  );
}
