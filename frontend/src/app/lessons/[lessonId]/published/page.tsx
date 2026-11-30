'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Crumbs } from '@/components/layout/Crumbs';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  ArrowLeft, FileText, CheckSquare, MessageSquare, Target,
  Lock, Unlock, Users, BarChart3, ExternalLink, Loader2, Eye,
} from 'lucide-react';
import { teacherApi, type UnitProgressData } from '@/lib/api';
import { blockTypes } from '@/lib/block-types';
import { lessonLinks } from '@/lib/lesson-flow';
import { AttendanceDialog } from '@/modules/lessons/components/AttendanceDialog';
import type { BlockType } from '@/types/lesson';

export default function PublishedLesson() {
  const params = useParams();
  const lessonId = params.lessonId as string;

  const [data, setData] = useState<UnitProgressData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attendanceBlock, setAttendanceBlock] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    teacherApi.getUnitProgress(lessonId)
      .then(setData)
      .catch(() => setError('Não foi possível carregar a aula.'))
      .finally(() => setLoading(false));
  }, [lessonId]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Carregando" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-red-700">{error ?? 'Aula não encontrada.'}</p>
      </div>
    );
  }

  const { unit, course, blocks, summary, discord } = data;
  const enrolled = summary.total;
  const completionRate = enrolled > 0 ? Math.round((summary.completed / enrolled) * 100) : 0;
  const percent = (value: number) => (enrolled > 0 ? (value / enrolled) * 100 : 0);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-4">
          <Crumbs className="mb-3" items={[{ label: 'Cursos', href: '/courses' }, { label: course.title, href: `/courses/${course.id}` }, { label: unit.title }]} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/courses/${course.id}`}><ArrowLeft className="mr-2 h-4 w-4" />Voltar ao Curso</Link>
              </Button>
              <div>
                <div className="flex items-center gap-3">
                  <h1 className="text-2xl font-semibold text-slate-900">{unit.title}</h1>
                  {unit.is_published
                    ? <Badge className="border-green-200 bg-green-100 text-green-700">Publicada</Badge>
                    : <Badge variant="outline" className="border-slate-200 bg-slate-100 text-slate-700">Rascunho</Badge>}
                </div>
                <p className="mt-1 text-sm text-slate-600">{course.title}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" asChild>
                <Link href={`/student/courses/${course.id}/lessons/${lessonId}?preview=1`}><Eye className="mr-2 h-4 w-4" />Visualizar como Estudante</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href={`/lessons/${lessonId}/monitoring`}><BarChart3 className="mr-2 h-4 w-4" />Monitoramento</Link>
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-8 grid grid-cols-1 gap-6 md:grid-cols-4">
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div><p className="text-sm text-slate-600">Estudantes Matriculados</p><p className="mt-1 text-3xl font-semibold text-slate-900">{enrolled}</p></div>
                <Users className="h-8 w-8 text-slate-500" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div><p className="text-sm text-slate-600">Concluíram</p><p className="mt-1 text-3xl font-semibold text-slate-900">{summary.completed}</p></div>
                <CheckSquare className="h-8 w-8 text-success" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div><p className="text-sm text-slate-600">Taxa de Conclusão</p><p className="mt-1 text-3xl font-semibold text-slate-900">{completionRate}%</p></div>
                <Target className="h-8 w-8 text-primary" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div><p className="text-sm text-slate-600">Blocos Ativos</p><p className="mt-1 text-3xl font-semibold text-slate-900">{blocks.length}</p></div>
                <FileText className="h-8 w-8 text-blue-600" aria-hidden="true" />
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="mb-8">
          <CardHeader>
            <CardTitle>Fluxo da Aula (Visão do Estudante)</CardTitle>
            <p className="text-sm text-slate-600">Como os estudantes visualizam e acessam os blocos da aula</p>
          </CardHeader>
          <CardContent>
            {blocks.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-600">Esta aula ainda não tem blocos ativos.</p>
            ) : (
              <div className="space-y-4">
                {blocks.map((block, index) => {
                  const meta = blockTypes[block.block_type as BlockType] ?? blockTypes.content;
                  const Icon = meta.icon;
                  const gated = block.requires.length > 0;

                  return (
                    <div key={block.id} className={`rounded-lg border-2 p-5 ${meta.card}`}>
                      <div className="flex items-start gap-4">
                        <div className="flex flex-col items-center gap-2">
                          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white">
                            <Icon className={`h-6 w-6 ${meta.text}`} aria-hidden="true" />
                          </div>
                          <span className="text-xs font-medium text-slate-600">#{index + 1}</span>
                        </div>
                        <div className="flex-1">
                          <div className="mb-3">
                            <div className="mb-2 flex flex-wrap items-center gap-2">
                              <Badge variant="outline" className="bg-white">{meta.label}</Badge>
                              {block.is_required && <Badge variant="outline" className="border-red-200 bg-white text-red-700">Obrigatório</Badge>}
                              {gated ? (
                                <Badge variant="outline" className="bg-white"><Lock className="mr-1 h-3 w-3" aria-hidden="true" />Depende de blocos anteriores</Badge>
                              ) : (
                                <Badge variant="outline" className="border-green-200 bg-white text-green-700"><Unlock className="mr-1 h-3 w-3" aria-hidden="true" />Liberado desde o início</Badge>
                              )}
                            </div>
                            <h4 className="text-lg font-medium text-slate-900">{block.title}</h4>
                          </div>

                          <div className="mb-4 grid grid-cols-2 gap-4">
                            <div>
                              <p className="mb-1 text-sm text-slate-600">Acessaram: {block.students_accessed}/{enrolled}</p>
                              <Progress value={percent(block.students_accessed)} className="h-2" />
                            </div>
                            <div>
                              <p className="mb-1 text-sm text-slate-600">Completaram: {block.students_completed}/{enrolled}</p>
                              <Progress value={percent(block.students_completed)} className="h-2" />
                            </div>
                          </div>

                          {block.discord_url && (
                            <a href={block.discord_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-green-800 hover:text-green-900">
                              <MessageSquare className="h-4 w-4" aria-hidden="true" />Abrir no Discord<ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}

                          {block.has_attendance && (
                            <div className="mt-2">
                              <Button variant="outline" size="sm" onClick={() => setAttendanceBlock({ id: block.id, title: block.title })}>
                                <Users className="mr-2 h-4 w-4" aria-hidden="true" />Ver presença
                              </Button>
                            </div>
                          )}

                          {gated && (
                            <p className="mt-2 text-sm text-slate-600">
                              Liberado depois de concluir: {block.requires.join(', ')}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <Card>
            <CardContent className="pt-6">
              <BarChart3 className="mb-3 h-8 w-8 text-primary" aria-hidden="true" />
              <h3 className="mb-2 font-medium text-slate-900">Monitoramento Detalhado</h3>
              <p className="mb-4 text-sm text-slate-600">Acompanhe o progresso individual de cada estudante</p>
              <Button variant="outline" size="sm" className="w-full" asChild>
                <Link href={`/lessons/${lessonId}/monitoring`}>Ver Detalhes</Link>
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <MessageSquare className="mb-3 h-8 w-8 text-green-700" aria-hidden="true" />
              <h3 className="mb-2 font-medium text-slate-900">Discussões no Discord</h3>
              <p className="mb-4 text-sm text-slate-600">
                {discord ? 'Acesse as conversas e interações dos estudantes' : 'Nenhum servidor Discord vinculado a este curso'}
              </p>
              {discord ? (
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <a href={discord.server_url} target="_blank" rel="noopener noreferrer">Abrir Discord<ExternalLink /></a>
                </Button>
              ) : (
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href={`/courses/${course.id}`}>Vincular servidor</Link>
                </Button>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <Target className="mb-3 h-8 w-8 text-orange-700" aria-hidden="true" />
              <h3 className="mb-2 font-medium text-slate-900">Editar Aula</h3>
              <p className="mb-4 text-sm text-slate-600">Modificar blocos, regras ou conteúdo da aula</p>
              <Button variant="outline" size="sm" className="w-full" asChild>
                <Link href={lessonLinks.info(lessonId)}>Editar</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </main>

      {attendanceBlock && (
        <AttendanceDialog blockId={attendanceBlock.id} title={attendanceBlock.title} open onClose={() => setAttendanceBlock(null)} />
      )}
    </div>
  );
}
