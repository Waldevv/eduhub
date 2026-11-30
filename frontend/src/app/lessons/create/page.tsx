'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Loader2 } from 'lucide-react';
import { LessonFlowActions, LessonFlowHeader } from '@/modules/lessons/components/LessonFlowHeader';
import { useLessonSave } from '@/modules/lessons/useLessonSave';
import { ProgressLossDialog } from '@/modules/lessons/components/ProgressLossDialog';
import { lessonLinks, lockedField, useLessonMode } from '@/lib/lesson-flow';
import { useLessonFlow } from '@/lib/lesson-flow-store';
import { coursesApi, type Course } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

function CreateLessonInner() {
  const router = useRouter();
  const params = useSearchParams();
  const existingId = params.get('edit');
  const presetCourseId = params.get('courseId') ?? '';
  const { mode, readOnly, creating, startEditing, stopEditing } = useLessonMode(!existingId);
  const flow = useLessonFlow();
  const { state, loading, loadError, ready } = flow;
  const save = useLessonSave();

  const [courses, setCourses] = useState<Course[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);

  useEffect(() => {
    coursesApi.list().then(setCourses).catch(() => {}).finally(() => setLoadingCourses(false));
  }, []);

  useEffect(() => {
    if (ready && existingId) void flow.loadLesson(existingId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingId, ready]);

  const fresh = params.get('fresh') === '1';
  useEffect(() => {
    if (!ready || existingId) return;
    flow.startNew(presetCourseId, undefined, fresh);
    if (fresh) {
      // a limpeza vale uma vez só: tira o parâmetro da URL
      const next = new URLSearchParams(params.toString());
      next.delete('fresh');
      router.replace(`/lessons/create?${next.toString()}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, existingId, presetCourseId, fresh]);

  const courseName = courses.find((course) => course.id === state.courseId)?.title ?? state.courseName;
  const courseLocked = !!existingId || !!presetCourseId || (!!state.courseId && (state.blocks.length > 0 || state.lessonId !== null));
  const valid = Boolean(state.courseId && state.info.title.trim());
  const backTo = state.courseId ? `/courses/${state.courseId}` : '/courses';
  const lessonId = state.lessonId;

  const cancelCreation = () => {
    flow.discard();
    router.push(backTo);
  };
  const cancelEditing = () => {
    flow.discard();
    stopEditing();
  };
  const next = () => {
    if (!valid) return;
    router.push(lessonLinks.structure(lessonId, mode));
  };

  if (existingId && (loading || !state.loaded || state.lessonId !== existingId)) {
    return (
      <div className="min-h-screen bg-background">
        <div role="status" className="flex justify-center py-24">
          {loadError ? <p className="text-sm text-red-700">{loadError}</p> : <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Carregando" />}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <LessonFlowHeader
        current={1}
        title={creating ? 'Nova Aula' : state.info.title || 'Aula'}
        subtitle={creating ? 'Defina os dados iniciais da aula antes de configurar a estrutura' : 'Informações da aula'}
        backTo={backTo}
      />
      {!creating && (
        <LessonFlowActions
          readOnly={readOnly}
          onEdit={startEditing}
          onCancel={cancelEditing}
          onSave={save.save}
          saveDisabled={!valid}
          saving={save.saving}
        />
      )}

      <main className={`mx-auto max-w-4xl px-6 ${creating ? 'py-8' : 'pb-8 pt-4'}`}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            next();
          }}
        >
          <Card>
            <CardHeader>
              <CardTitle>Informações da Aula</CardTitle>
              <CardDescription>Preencha os dados usados na identificação e no planejamento da aula.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {courseLocked ? (
                <div className="space-y-2">
                  <Label htmlFor="course-name">Curso</Label>
                  <p id="course-name" className="cursor-not-allowed rounded-md bg-slate-200 px-3 py-2 text-sm text-slate-600">
                    {courseName || 'Carregando...'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="course">Curso *</Label>
                  <Select
                    value={state.courseId}
                    onValueChange={(courseId) => flow.setCourse(courseId, courses.find((c) => c.id === courseId)?.title)}
                    disabled={loadingCourses}
                  >
                    <SelectTrigger id="course" className="w-full">
                      <SelectValue placeholder={loadingCourses ? 'Carregando cursos...' : 'Selecione um curso'} />
                    </SelectTrigger>
                    <SelectContent>
                      {courses.map((course) => <SelectItem key={course.id} value={course.id}>{course.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="lesson-title">Título da Aula *</Label>
                <Input
                  id="lesson-title"
                  placeholder="Ex: Introdução ao HTML e CSS"
                  value={state.info.title}
                  readOnly={readOnly}
                  className={lockedField}
                  onChange={(event) => flow.setInfo({ title: event.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lesson-description">Descrição</Label>
                <Textarea
                  id="lesson-description"
                  aria-describedby="lesson-description-help"
                  placeholder="Descreva o conteúdo e os objetivos desta aula..."
                  value={state.info.description}
                  readOnly={readOnly}
                  className={lockedField}
                  onChange={(event) => flow.setInfo({ description: event.target.value })}
                  rows={4}
                />
                <p id="lesson-description-help" className="text-xs text-slate-600">Esta descrição será visível para os estudantes</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="lesson-guidance">Orientações Pedagógicas</Label>
                <Textarea
                  id="lesson-guidance"
                  aria-describedby="lesson-guidance-help"
                  placeholder="Metodologia, abordagem de aprendizado, observações para o professor..."
                  value={state.info.pedagogicalGuidance}
                  readOnly={readOnly}
                  className={lockedField}
                  onChange={(event) => flow.setInfo({ pedagogicalGuidance: event.target.value })}
                  rows={4}
                />
                <p id="lesson-guidance-help" className="text-xs text-slate-600">
                  Visível apenas para o professor como suporte ao planejamento didático
                </p>
              </div>
            </CardContent>
          </Card>

          {save.error && <p role="alert" className="mt-4 text-sm font-medium text-red-700">{save.error}</p>}

          {creating ? (
            <div className="mt-6 flex items-center justify-between gap-3">
              <Button type="button" variant="ghost" onClick={cancelCreation}>Cancelar</Button>
              <div className="flex gap-3">
                <Button type="button" variant="outline" disabled={!valid || save.saving} onClick={save.save}>
                  {save.saving ? 'Criando...' : 'Criar Aula'}
                </Button>
                <Button type="submit" disabled={!valid}>Próximo<ArrowRight /></Button>
              </div>
            </div>
          ) : (
            <div className="mt-6 flex justify-end">
              <Button type="submit" disabled={!valid}>Próximo<ArrowRight /></Button>
            </div>
          )}
        </form>
      </main>

      <ProgressLossDialog conflict={save.conflict} onConfirm={save.confirmConflict} onCancel={save.dismissConflict} />
    </div>
  );
}

export default function CreateLesson() {
  return (
    <Suspense fallback={null}>
      <CreateLessonInner />
    </Suspense>
  );
}
