'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { discordApi } from '@/lib/api';
import { notify } from '@/lib/notify';
import { ProgressConflictError, useLessonFlow, type ProgressConflict } from '@/lib/lesson-flow-store';

/**
 * Salvar/Criar a aula a partir de qualquer etapa do fluxo: grava tudo de uma vez,
 * pede confirmação se houver progresso a perder e volta para o curso.
 */
export function useLessonSave() {
  const flow = useLessonFlow();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ProgressConflict | null>(null);

  const run = useCallback(async (force = false) => {
    const creating = flow.state.lessonId === null;
    const courseId = flow.state.courseId;
    setSaving(true);
    setError(null);
    try {
      const outcome = await flow.save({ force });
      // aula já publicada: avisa o Discord dos tipos de bloco novos (melhor esforço)
      if (outcome.wasPublished) {
        await discordApi.publishLesson(outcome.lessonId, { newBlockTypes: outcome.newBlockTypes }).catch(() => {});
      }
      setDone(true);
      notify.success(creating ? 'Aula criada' : 'Aula atualizada', `"${outcome.title}"`);
      router.push(courseId ? `/courses/${courseId}` : '/courses');
    } catch (err) {
      if (err instanceof ProgressConflictError) {
        setConflict(err.conflict);
      } else {
        setError(err instanceof Error ? err.message : 'Não foi possível salvar a aula.');
      }
    } finally {
      setSaving(false);
    }
  }, [flow, router]);

  return {
    saving,
    /** true depois de gravar com sucesso, enquanto volta para o curso */
    done,
    error,
    conflict,
    save: () => run(false),
    confirmConflict: () => { setConflict(null); void run(true); },
    dismissConflict: () => setConflict(null),
  };
}
