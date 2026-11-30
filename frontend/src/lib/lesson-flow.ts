'use client';

// Modos do fluxo da aula, guardados na URL:
//   view  somente leitura, navega com Anterior e Próximo, botão Editar no topo
//   edit  aula existente em edição, Cancelar e Salvar no topo, navegação embaixo
//   new   criação, Cancelar, Anterior, Criar Aula e Próximo embaixo
import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export type LessonMode = 'view' | 'edit' | 'new';

/** Na criação ainda não existe id: as etapas usam este valor no lugar do id da aula. */
export const NEW_LESSON = 'new';

const suffix = (mode: LessonMode, first: '?' | '&') => (mode === 'edit' ? '' : `${first}mode=${mode}`);

/** Link para começar uma aula nova (descarta qualquer rascunho aberto no navegador). */
export const newLessonLink = (courseId: string) => `/lessons/create?mode=new&courseId=${courseId}&fresh=1`;

export const lessonLinks = {
  info: (id: string | null, mode: LessonMode = 'edit', courseId?: string) => {
    if (mode === 'new' || !id) return `/lessons/create?mode=new${courseId ? `&courseId=${courseId}` : ''}`;
    return `/lessons/create?edit=${id}${suffix(mode, '&')}`;
  },
  structure: (id: string | null, mode: LessonMode = 'edit') => `/lessons/${id ?? NEW_LESSON}/configure${suffix(mode, '?')}`,
  review: (id: string | null, mode: LessonMode = 'edit') => `/lessons/${id ?? NEW_LESSON}/review${suffix(mode, '?')}`,
};

export function useLessonMode(forceNew = false) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get('mode');
  const mode: LessonMode = forceNew || raw === 'new' ? 'new' : raw === 'view' ? 'view' : 'edit';

  const setMode = useCallback(
    (next: 'view' | 'edit') => {
      const query = new URLSearchParams(params.toString());
      if (next === 'edit') query.delete('mode');
      else query.set('mode', next);
      const text = query.toString();
      router.replace(text ? `${pathname}?${text}` : pathname);
    },
    [params, pathname, router],
  );

  return {
    mode,
    readOnly: mode === 'view',
    creating: mode === 'new',
    startEditing: () => setMode('edit'),
    stopEditing: () => setMode('view'),
  };
}

/** Campos bloqueados ficam foscos e sem foco visual, para ficar claro que não dá para editar. */
export const lockedField =
  'read-only:cursor-not-allowed read-only:bg-slate-200 read-only:text-slate-600 read-only:focus-visible:border-input read-only:focus-visible:ring-0';
