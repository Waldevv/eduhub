'use client';

import type { ReactNode } from 'react';
import { LessonFlowProvider } from '@/lib/lesson-flow-store';

/** O estado do fluxo da aula (informações e blocos) vive aqui para sobreviver à troca de etapa. */
export default function LessonsLayout({ children }: { children: ReactNode }) {
  return <LessonFlowProvider>{children}</LessonFlowProvider>;
}
