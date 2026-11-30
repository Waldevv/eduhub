'use client';

import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle, Edit, Loader2 } from 'lucide-react';
import { LessonFlowActions, LessonFlowHeader } from '@/modules/lessons/components/LessonFlowHeader';
import { ProgressLossDialog } from '@/modules/lessons/components/ProgressLossDialog';
import { useLessonSave } from '@/modules/lessons/useLessonSave';
import { blockTypes } from '@/lib/block-types';
import { getBlockIssues } from '@/lib/block-issues';
import { NEW_LESSON, lessonLinks, useLessonMode } from '@/lib/lesson-flow';
import { useLessonFlow } from '@/lib/lesson-flow-store';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

function ReviewLessonInner() {
  const params = useParams();
  const router = useRouter();
  const lessonParam = params.lessonId as string;
  const isNewRoute = lessonParam === NEW_LESSON;

  const { mode, readOnly, creating, startEditing, stopEditing } = useLessonMode(isNewRoute);
  const flow = useLessonFlow();
  const { state, loading, loadError, ready } = flow;
  const save = useLessonSave();

  useEffect(() => {
    if (ready && !isNewRoute) void flow.loadLesson(lessonParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonParam, ready]);

  useEffect(() => {
    if (ready && isNewRoute && !loading && !save.done && (!state.loaded || state.lessonId !== null)) {
      router.replace(lessonLinks.info(null, 'new'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNewRoute, state.loaded, state.lessonId, loading, save.done]);

  const waiting = !ready || save.done || (isNewRoute ? !state.loaded || state.lessonId !== null : loading || !state.loaded || state.lessonId !== lessonParam);
  if (waiting) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div role="status" className="flex justify-center py-24">
          {loadError ? <p className="text-sm text-red-700">{loadError}</p> : <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Carregando" />}
        </div>
      </div>
    );
  }

  const lessonId = state.lessonId;
  const backTo = state.courseId ? `/courses/${state.courseId}` : '/courses';
  const blocks = state.blocks;
  const pending = blocks
    .filter((block) => block.enabled)
    .map((block) => ({ block, issues: getBlockIssues(block) }))
    .filter((item) => item.issues.length > 0);

  const cancelEditing = () => {
    flow.discard();
    stopEditing();
  };
  const cancelCreation = () => {
    flow.discard();
    router.push(backTo);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <LessonFlowHeader
        current={3}
        title={creating ? 'Nova Aula' : state.info.title}
        subtitle="Confira os detalhes da aula"
        backTo={backTo}
      />
      {!creating && (
        <LessonFlowActions
          readOnly={readOnly}
          onEdit={startEditing}
          onCancel={cancelEditing}
          onSave={save.save}
          saving={save.saving}
        />
      )}

      <main className={`mx-auto max-w-4xl space-y-6 px-6 ${creating ? 'py-8' : 'pb-8 pt-4'}`}>
        <Card>
          <CardContent className="p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-semibold text-slate-900">{state.info.title}</h2>
                  {state.isPublished && <Badge className="bg-green-100 text-green-700">Publicada</Badge>}
                </div>
                {state.info.description && <p className="mt-2 text-slate-600">{state.info.description}</p>}
              </div>
              {!readOnly && (
                <Button variant="ghost" size="icon" asChild>
                  <Link href={lessonLinks.info(lessonId, mode)} aria-label="Editar informações da aula"><Edit /></Link>
                </Button>
              )}
            </div>
            {state.info.pedagogicalGuidance && (
              <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4">
                <h3 className="mb-1 text-sm font-medium text-blue-900">Orientações Pedagógicas</h3>
                <p className="text-sm text-blue-800">{state.info.pedagogicalGuidance}</p>
              </div>
            )}
          </CardContent>
        </Card>

        {pending.length > 0 && (
          <Card role="alert" className="border-amber-200 bg-amber-50">
            <CardContent className="p-5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-700" aria-hidden="true" />
                <div className="flex-1">
                  <h2 className="font-semibold text-amber-900">
                    {pending.length} bloco{pending.length === 1 ? '' : 's'} com pendências de configuração
                  </h2>
                  <ul className="my-2 list-disc pl-5 text-sm text-amber-800">
                    {pending.map(({ block, issues }) => (
                      <li key={block.id}>{block.title}: {issues.join('; ').toLowerCase()}</li>
                    ))}
                  </ul>
                  <p className="mb-3 text-sm text-amber-800">Você pode publicar mesmo assim, se for de propósito.</p>
                  <Button variant="outline" size="sm" className="border-amber-300 bg-white text-amber-800" asChild>
                    <Link href={lessonLinks.structure(lessonId, mode)}>Voltar e configurar</Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Fluxo da Aula</CardTitle>
            <p className="text-sm text-slate-600">Sequência pedagógica configurada</p>
          </CardHeader>
          <CardContent>
            {blocks.length === 0 ? (
              <div className="py-10 text-center">
                <p className="mb-3 text-slate-600">Nenhum bloco configurado.</p>
                <Button asChild><Link href={lessonLinks.structure(lessonId, mode)}>Adicionar Blocos</Link></Button>
              </div>
            ) : (
              <div className="space-y-3">
                {blocks.map((block, index) => {
                  const type = blockTypes[block.type];
                  const Icon = type.icon;
                  const configured = getBlockIssues(block).length === 0;
                  return (
                    <div key={block.id} className="flex gap-4">
                      <div className="flex flex-col items-center">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary font-semibold text-white">{index + 1}</span>
                        {index < blocks.length - 1 && <span className="my-2 h-10 w-0.5 bg-slate-200" />}
                      </div>
                      <div className={`mb-2 flex flex-1 items-center gap-3 rounded-lg border border-slate-200 bg-white p-4 ${block.enabled ? '' : 'opacity-60'}`}>
                        <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${type.style}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
                        <div className="flex-1">
                          <div className="mb-1 flex flex-wrap gap-2">
                            <Badge variant="outline" className={type.style}>{type.label}</Badge>
                            {block.required && <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">Obrigatório</Badge>}
                            {!block.enabled && <Badge variant="outline" className="bg-slate-100 text-slate-600">Inativo</Badge>}
                          </div>
                          <p className="font-medium text-slate-900">{block.title}</p>
                        </div>
                        {configured && (
                          <span className="flex items-center gap-1 text-sm text-green-700"><CheckCircle className="h-4 w-4" aria-hidden="true" />Configurado</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
          {[
            ['Total de Blocos', blocks.length],
            ['Obrigatórios', blocks.filter((block) => block.required).length],
            ['Ativos', blocks.filter((block) => block.enabled).length],
            ['Status', state.isPublished ? 'Publicada' : 'Rascunho'],
          ].map(([label, value]) => (
            <Card key={label}>
              <CardContent className="pt-6">
                <p className="text-sm text-slate-600">{label}</p>
                <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {save.error && <p role="alert" className="text-sm font-medium text-red-700">{save.error}</p>}

        {readOnly ? (
          <div className="flex items-center justify-between pt-2">
            <Button variant="outline" asChild><Link href={lessonLinks.structure(lessonId, mode)}><ArrowLeft />Anterior</Link></Button>
            <Button onClick={() => router.push(backTo)}>Concluir</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex gap-3">
              {creating && <Button variant="ghost" onClick={cancelCreation}>Cancelar</Button>}
              <Button variant="outline" asChild><Link href={lessonLinks.structure(lessonId, mode)}><ArrowLeft />Anterior</Link></Button>
            </div>
            {creating && (
              <Button onClick={save.save} disabled={save.saving}>{save.saving ? 'Criando...' : 'Criar Aula'}</Button>
            )}
          </div>
        )}
      </main>

      <ProgressLossDialog conflict={save.conflict} onConfirm={save.confirmConflict} onCancel={save.dismissConflict} />
    </div>
  );
}

export default function ReviewLesson() {
  return (
    <Suspense fallback={null}>
      <ReviewLessonInner />
    </Suspense>
  );
}
