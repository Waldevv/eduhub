'use client';

import { useCallback, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Lock, UserX } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import {
  studentApi, ApiError,
  type StudentBlock, type StudentCourseDetail, type StudentUnit, type StudentUnitDetail,
} from '@/lib/api';
import { blockTypes } from '@/lib/block-types';
import type { BlockType } from '@/types/lesson';

type UnitBlocks = { state: 'loading' } | { state: 'error'; locked: boolean } | { state: 'ready'; blocks: StudentBlock[] };

/**
 * Navegação do curso: aulas numeradas (abrem e fecham) e, dentro delas, os blocos com o estado de progresso à esquerda
 * (círculos numerados ligados por uma linha tracejada) e o ícone do tipo do bloco à direita. A cor do estado nunca compete com a do tipo:
 * os ícones de tipo usam a cor de cada tipo (a mesma das etiquetas do cabeçalho do bloco); o roxo fica só no estado atual.
 * A aula aberta vem de `currentUnit` (sempre atualizada); as outras carregam ao expandir.
 */
export function CourseOutline({
  course,
  currentUnit,
  selectedBlockId,
  onSelectBlock,
}: {
  course: StudentCourseDetail;
  currentUnit: StudentUnitDetail;
  selectedBlockId: string | null;
  onSelectBlock: (unitId: string, blockId: string) => void;
}) {
  const totalBlocks = course.units.reduce((sum, u) => sum + u.countable_blocks, 0);
  const doneBlocks = course.units.reduce((sum, u) => sum + u.completed_blocks, 0);
  const courseProgress = totalBlocks > 0 ? Math.round((doneBlocks / totalBlocks) * 100) : 0;

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [others, setOthers] = useState<Record<string, UnitBlocks>>({});

  const load = useCallback((unitId: string) => {
    setOthers((prev) => ({ ...prev, [unitId]: { state: 'loading' } }));
    studentApi.getUnit(unitId)
      .then((u) => setOthers((prev) => ({ ...prev, [unitId]: { state: 'ready', blocks: u.blocks } })))
      .catch((err) => setOthers((prev) => ({
        ...prev,
        [unitId]: { state: 'error', locked: err instanceof ApiError && err.code === 'unit_locked' },
      })));
  }, []);

  // a aula atual começa aberta e as demais fechadas; qualquer uma pode ser aberta ou fechada
  const isOpen = (unit: StudentUnit) => (unit.id === currentUnit.id ? !collapsed.has(unit.id) : opened.has(unit.id));

  const toggle = (unit: StudentUnit) => {
    if (unit.is_locked) return;
    if (unit.id === currentUnit.id) {
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(unit.id)) next.delete(unit.id); else next.add(unit.id);
        return next;
      });
      return;
    }
    const open = opened.has(unit.id);
    setOpened((prev) => {
      const next = new Set(prev);
      if (open) next.delete(unit.id); else next.add(unit.id);
      return next;
    });
    if (!open && !others[unit.id]) load(unit.id);
  };

  return (
    <nav aria-label="Conteúdo do curso" className="flex flex-col rounded-xl border border-slate-200/80 bg-white lg:h-full">
      <div className="flex-shrink-0 border-b border-slate-100 p-5">
        <p className="truncate text-lg font-semibold text-zinc-900">{course.title}</p>
        <div className="mt-4 flex items-center justify-between text-sm text-zinc-500">
          <span>Seu progresso</span>
          <span className="font-semibold text-primary">{courseProgress}%</span>
        </div>
        <Progress value={courseProgress} className="mt-1.5 h-1.5" />
        <p className="mt-2.5 text-sm text-zinc-500">{doneBlocks} de {totalBlocks} blocos concluídos</p>
      </div>

      <ol className="p-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:[scrollbar-width:thin]">
        {course.units.map((unit, index) => {
          const isCurrent = unit.id === currentUnit.id;
          const open = isOpen(unit);
          const loaded: UnitBlocks | undefined = isCurrent ? { state: 'ready', blocks: currentUnit.blocks } : others[unit.id];
          const about = [currentUnit.description, currentUnit.pedagogical_guidance].filter(Boolean) as string[];

          return (
            <li key={unit.id}>
              <button
                type="button"
                onClick={() => toggle(unit)}
                disabled={unit.is_locked}
                aria-expanded={open}
                className={`flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors ${
                  unit.is_locked ? 'cursor-not-allowed opacity-60' : 'hover:bg-slate-50'
                }`}
              >
                <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-sm font-semibold ${
                  isCurrent ? 'bg-primary-soft text-primary' : 'bg-slate-100 text-zinc-600'
                }`}>
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-zinc-900">{unit.title}</span>
                  <span className="block text-sm text-zinc-500">
                    {unit.is_locked ? 'Bloqueada: conclua a aula anterior' : `${unit.total_blocks} bloco${unit.total_blocks === 1 ? '' : 's'}`}
                  </span>
                </span>
                {unit.is_locked
                  ? <Lock className="h-4 w-4 flex-shrink-0 text-zinc-500" aria-hidden="true" />
                  : open
                  ? <ChevronUp className="h-4 w-4 flex-shrink-0 text-zinc-500" aria-hidden="true" />
                  : <ChevronDown className="h-4 w-4 flex-shrink-0 text-zinc-500" aria-hidden="true" />}
              </button>

              {open && !unit.is_locked && (
                <div className="mb-1 mt-0.5">
                  {!loaded || loaded.state === 'loading' ? (
                    <p role="status" className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Carregando...
                    </p>
                  ) : loaded.state === 'error' ? (
                    <p className="px-3 py-2 text-xs text-zinc-500">
                      {loaded.locked ? 'Esta aula ainda está bloqueada.' : 'Não foi possível carregar os blocos.'}
                    </p>
                  ) : loaded.blocks.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-zinc-500">Nenhum bloco nesta aula.</p>
                  ) : (
                    <ul className="mt-1">
                      {loaded.blocks.map((block, blockIndex) => (
                        <BlockRow
                          key={block.id}
                          block={block}
                          number={blockIndex + 1}
                          hasNext={blockIndex < loaded.blocks.length - 1}
                          selected={isCurrent && block.id === selectedBlockId}
                          onSelect={() => onSelectBlock(unit.id, block.id)}
                        />
                      ))}
                    </ul>
                  )}
                  {isCurrent && about.length > 0 && (
                    <details className="px-3 py-2 text-xs text-zinc-500">
                      <summary className="cursor-pointer font-medium text-zinc-700">Sobre esta aula</summary>
                      <div className="mt-1.5 space-y-1.5 leading-relaxed">
                        {about.map((text) => <p key={text}>{text}</p>)}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Indicador do bloco: círculo numerado na ordem da aula. Concluído = preenchido (roxo); atual = anel roxo; pendente = anel cinza;
 * bloqueado = anel claro; ausente = ícone vermelho.
 */
function ProgressDot({ number, completed, absent, locked, selected }: { number: number; completed: boolean; absent: boolean; locked: boolean; selected: boolean }) {
  const base = 'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums';
  if (completed) return <span className={`${base} bg-primary text-white`}>{number}</span>;
  if (absent) return <span className={`${base} bg-red-50 text-red-600`}><UserX className="h-3.5 w-3.5" /></span>;
  if (selected) return <span className={`${base} border-2 border-primary bg-white text-primary`}>{number}</span>;
  if (locked) return <span className={`${base} border-2 border-zinc-200 bg-white text-zinc-400`}>{number}</span>;
  return <span className={`${base} border-2 border-zinc-300 bg-white text-zinc-500`}>{number}</span>;
}

function BlockRow({ block, number, selected, hasNext, onSelect }: { block: StudentBlock; number: number; selected: boolean; hasNext: boolean; onSelect: () => void }) {
  const meta = blockTypes[block.block_type as BlockType];
  const Icon = meta?.icon;
  const locked = block.student_status === 'locked' && block.block_type !== 'evaluation';
  const completed = block.student_status === 'completed';
  const absent = block.student_status === 'absent';
  const status = completed ? 'concluído' : absent ? 'ausente' : locked ? 'bloqueado' : 'pendente';

  return (
    <li className="relative">
      {/* trecho tracejado entre este ponto e o próximo: começa abaixo do ponto e termina antes do seguinte, sem passar por cima de nada */}
      {hasNext && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-[21px] top-[calc(50%+16px)] h-[calc(100%-32px)] border-l border-dashed border-zinc-300"
        />
      )}
      {selected && <span aria-hidden="true" className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-full bg-primary" />}
      <button
        type="button"
        onClick={onSelect}
        disabled={locked}
        aria-current={selected ? 'true' : undefined}
        className={`relative flex w-full items-center gap-3 rounded-lg py-3 pl-[9px] pr-3 text-left transition-colors ${
          locked ? 'cursor-not-allowed' : 'hover:bg-slate-50'
        } ${selected ? 'bg-slate-100 hover:bg-slate-100' : ''}`}
      >
        <span className="flex flex-shrink-0 items-center justify-center" aria-hidden="true">
          <ProgressDot number={number} completed={completed} absent={absent} locked={locked} selected={selected} />
        </span>
        <span className={`min-w-0 flex-1 truncate text-[15px] ${
          selected ? 'font-semibold text-zinc-900' : locked ? 'text-zinc-400' : completed ? 'text-zinc-500' : 'text-zinc-700'
        } ${completed ? 'line-through' : ''}`}>
          {block.title}
          <span className="sr-only"> ({meta?.label ?? block.block_type}, {status})</span>
        </span>
        {Icon && <Icon className={`h-[18px] w-[18px] flex-shrink-0 ${meta.text} ${locked ? 'opacity-40' : ''}`} aria-hidden="true" />}
      </button>
    </li>
  );
}
