'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { BookOpen, Users, CalendarDays, Edit, Trash2, Plus, UserPlus, CalendarRange, GripVertical, ChevronUp, ChevronDown, CheckCircle2, ServerIcon, Link2, Link2Off, Copy, Check as CheckIcon, Loader2, RefreshCw, MoreHorizontal } from 'lucide-react';
import { LessonCard } from '@/modules/courses/components/LessonCard';
import { EditCourseModal } from '@/modules/courses/components/EditCourseModal';
import { DeleteConfirmationModal } from '@/modules/courses/components/DeleteConfirmationModal';
import { ApiError, coursesApi, unitsApi, discordApi, type Course, type Unit, type DiscordServer, type PublishLessonResult } from '@/lib/api';
import { PublishReportDialog } from '@/modules/courses/components/PublishReportDialog';
import { LinkDiscordServerModal } from '@/modules/courses/components/LinkDiscordServerModal';
import { DndProvider, useDrag, useDrop } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { newLessonLink } from '@/lib/lesson-flow';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { InfoTip } from '@/components/ui/info-tip';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { notify, errorMessage } from '@/lib/notify';
import Image from 'next/image';
const DRAG_TYPE = 'LESSON';

interface DraggableLessonRowProps {
  unit: Unit;
  index: number;
  courseId: string;
  onMove: (dragIndex: number, hoverIndex: number) => void;
  onDragEnd: () => void;
  onDelete: (unit: Unit) => void;
  onPublish: (unit: Unit) => void;
  onUnarchive: (unit: Unit) => void;
  onMoveBy: (index: number, delta: -1 | 1) => void;
  total: number;
  publishing: boolean;
  discordServerLinked: boolean | null;
}

function DraggableLessonRow({ unit, index, courseId, onMove, onDragEnd, onDelete, onPublish, onUnarchive, onMoveBy, total, publishing, discordServerLinked }: DraggableLessonRowProps) {
  const ref = useRef<HTMLDivElement>(null);

  const [{ isDragging }, drag, dragPreview] = useDrag({
    type: DRAG_TYPE,
    item: { index },
    collect: (monitor) => ({ isDragging: monitor.isDragging() }),
    end: onDragEnd,
  });

  const [, drop] = useDrop({
    accept: DRAG_TYPE,
    hover(item: { index: number }) {
      if (item.index === index) return;
      onMove(item.index, index);
      item.index = index;
    },
  });

  drop(dragPreview(ref));

  return (
    <div ref={ref} className={`flex items-start gap-4 ${isDragging ? 'opacity-40' : ''}`}>
      <div className="flex-shrink-0 flex flex-col items-center justify-center self-stretch gap-0.5">
        <button
          type="button"
          onClick={() => onMoveBy(index, -1)}
          disabled={index === 0}
          aria-label={`Mover ${unit.title} para cima`}
          className="rounded p-0.5 text-slate-500 hover:text-primary disabled:opacity-30 disabled:hover:text-slate-500"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <div
          ref={drag as unknown as React.Ref<HTMLDivElement>}
          className="flex items-center cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-600 transition-colors"
          aria-hidden="true"
        >
          <GripVertical className="w-5 h-5" />
        </div>
        <button
          type="button"
          onClick={() => onMoveBy(index, 1)}
          disabled={index === total - 1}
          aria-label={`Mover ${unit.title} para baixo`}
          className="rounded p-0.5 text-slate-500 hover:text-primary disabled:opacity-30 disabled:hover:text-slate-500"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-shrink-0 w-10 h-10 rounded-full bg-violet-500 text-white flex items-center justify-center font-bold">
        {index + 1}
      </div>
      <div className="flex-1">
        <LessonCard
          courseId={courseId}
          unit={unit}
          index={index + 1}
          onDelete={onDelete}
          onPublish={onPublish}
          onUnarchive={onUnarchive}
          publishing={publishing}
          discordServerLinked={discordServerLinked}
        />
      </div>
    </div>
  );
}

export default function CourseDetails() {
  const params = useParams();
  const router = useRouter();
  const courseId = params.courseId as string;

  const [course, setCourse] = useState<Course | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editCourseOpen, setEditCourseOpen] = useState(false);
  const [deleteCourseOpen, setDeleteCourseOpen] = useState(false);
  const [publishReport, setPublishReport] = useState<{ unit: Unit; result: PublishLessonResult } | null>(null);
  const [retryingPublish, setRetryingPublish] = useState(false);
  const [deletingUnit, setDeletingUnit] = useState<Unit | null>(null);
  const [discordServer, setDiscordServer] = useState<DiscordServer | null>(null);
  const [botMissing, setBotMissing] = useState(false);
  // só avisa "servidor não vinculado" depois de saber a resposta (evita piscar o aviso enquanto carrega)
  const [discordChecked, setDiscordChecked] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [linkDiscordOpen, setLinkDiscordOpen] = useState(false);
  const [publishingUnitId, setPublishingUnitId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [generatingInvite, setGeneratingInvite] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [courseData, unitsData] = await Promise.all([
        coursesApi.get(courseId),
        unitsApi.listByCourse(courseId),
      ]);
      setCourse(courseData);
      setUnits(unitsData);
      discordApi.getServer(courseId)
        .then(async (server) => {
          setDiscordServer(server);
          setDiscordChecked(true);
          const { inGuild } = await discordApi.checkBotStatus(server.discord_guild_id);
          setBotMissing(!inGuild);
        })
        .catch((err) => {
          // 404 = sem servidor vinculado; qualquer outro erro não prova nada, então não mostra o aviso
          setDiscordServer(null);
          setBotMissing(false);
          setDiscordChecked(err instanceof ApiError && err.status === 404);
        });
    } catch {
      setError('Não foi possível carregar o curso.');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  // Publica os canais do Discord (quando há servidor) e marca a aula como publicada.
  // O resultado do Discord aparece num relatório, com opção de tentar de novo o que falhou.
  const runDiscordPublish = async (unit: Unit): Promise<PublishLessonResult | null> => {
    try {
      return await discordApi.publishLesson(unit.id);
    } catch (err) {
      const data = err instanceof ApiError ? (err.data as Record<string, any> | undefined) : undefined;
      if (data && Array.isArray(data.failures)) {
        return { created: Number(data.created ?? 0), channels: data.channels ?? [], failures: data.failures };
      }
      // curso sem servidor Discord: não é erro, a aula só não usa o Discord
      if (err instanceof ApiError && err.status === 400) return null;
      return {
        created: 0,
        channels: [],
        failures: [{ label: 'Discord', kind: 'interaction', message: err instanceof Error ? err.message : 'Falha ao falar com o Discord' }],
      };
    }
  };

  const handlePublishLesson = async (unit: Unit) => {
    // aula com blocos do Discord precisa de servidor vinculado (o servidor também recusa)
    if ((unit.discord_blocks ?? 0) > 0 && !discordServer) {
      notify.warning('Vincule um servidor antes', 'Esta aula usa o Discord. Vincule um servidor ao curso e publique de novo.');
      return;
    }
    setPublishingUnitId(unit.id);
    try {
      const result = await runDiscordPublish(unit);
      await unitsApi.update(unit.id, { is_published: true, status: 'published' });
      fetchData();
      if (result && (result.channels.length > 0 || result.failures.length > 0)) {
        setPublishReport({ unit, result });
      } else {
        notify.success('Aula publicada', `"${unit.title}" já está disponível para os estudantes.`);
      }
    } catch (err) {
      notify.error('Não foi possível publicar', errorMessage(err, 'Tente novamente.'));
    } finally {
      setPublishingUnitId(null);
    }
  };

  const handleRetryPublish = async () => {
    if (!publishReport) return;
    setRetryingPublish(true);
    try {
      const result = await runDiscordPublish(publishReport.unit);
      if (result) setPublishReport({ unit: publishReport.unit, result });
    } finally {
      setRetryingPublish(false);
    }
  };

  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [unlinkDeleteChannels, setUnlinkDeleteChannels] = useState(false);

  // abre o aviso, com a opção de apagar os canais desmarcada
  const askUnlinkServer = () => {
    setUnlinkDeleteChannels(false);
    setUnlinkOpen(true);
  };

  const handleUnlinkServer = async () => {
    try {
      await discordApi.unlinkServer(courseId, { deleteChannels: unlinkDeleteChannels });
    } catch (err) {
      notify.error('Não foi possível desvincular', errorMessage(err, 'Tente novamente.'));
      throw err;
    }
    setDiscordServer(null);
    // as aulas com Discord voltaram a rascunho no servidor: recarrega a lista para mostrar o estado novo
    void fetchData();
    notify.success('Servidor desvinculado', 'Vincule outro servidor e publique as aulas de novo para recriar os canais.');
  };

  const handleRegenerateInvite = async () => {
    if (!discordServer) return;
    setGeneratingInvite(true);
    try {
      const { discord_invite_url } = await discordApi.regenerateInvite(courseId);
      setDiscordServer(prev => prev ? { ...prev, discord_invite_url } : prev);
      notify.success('Novo link gerado', 'O link de entrada do servidor foi atualizado.');
    } catch (err) {
      notify.error('Não foi possível gerar o link', errorMessage(err, 'Confira se o bot está no servidor e tente novamente.'));
    } finally {
      setGeneratingInvite(false);
    }
  };

  const [syncing, setSyncing] = useState(false);

  const handleSyncAccess = async () => {
    setSyncing(true);
    try {
      const r = await discordApi.syncAccess(courseId);
      const lessons = `${r.synced_units} aula${r.synced_units === 1 ? '' : 's'} sincronizada${r.synced_units === 1 ? '' : 's'}`;
      const missing = r.students_without_discord.length;
      if (missing > 0) {
        notify.warning(
          `${lessons}`,
          `${missing} estudante${missing === 1 ? ' ainda não vinculou' : 's ainda não vincularam'} o Discord: ${r.students_without_discord.join(', ')}.`,
        );
      } else {
        notify.success(lessons, 'Todos os estudantes matriculados já vincularam o Discord.');
      }
    } catch (err) {
      notify.error('Não foi possível sincronizar', errorMessage(err, 'Tente novamente em instantes.'));
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleEditCourse = async (formData: {
    name: string; category: string; description: string;
    learningObjectives: string; start_date: string; end_date: string;
  }) => {
    if (!course) return;
    await coursesApi.update(course.id, {
      title: formData.name,
      description: formData.description,
      category: formData.category,
      objectives: formData.learningObjectives,
      start_date: formData.start_date || undefined,
      end_date: formData.end_date || undefined,
    });
    setEditCourseOpen(false);
    fetchData();
  };

  const handleDeleteCourse = async () => {
    if (!course) return;
    await coursesApi.delete(course.id);
    router.push('/courses');
  };

  const handleUnarchiveUnit = async (unit: Unit) => {
    await unitsApi.update(unit.id, { status: 'draft' }).catch(() => {});
    fetchData();
  };

  const handleDeleteUnit = async () => {
    if (!deletingUnit) return;
    await unitsApi.delete(deletingUnit.id);
    setDeletingUnit(null);
    fetchData();
  };

  const handleMove = useCallback((dragIndex: number, hoverIndex: number) => {
    setUnits((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIndex, 1);
      next.splice(hoverIndex, 0, moved);
      return next;
    });
  }, []);

  // alternativa ao arrastar: sobe ou desce uma aula por vez (teclado e celular)
  const handleMoveBy = useCallback(async (index: number, delta: -1 | 1) => {
    const to = index + delta;
    if (to < 0 || to >= units.length) return;
    const next = [...units];
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved);
    setUnits(next);
    await unitsApi.reorder(next.map((u, i) => ({ id: u.id, sequence_order: i + 1 }))).catch(() => fetchData());
  }, [units, fetchData]);

  const handleDragEnd = useCallback(async () => {
    await unitsApi.reorder(
      units.map((u, i) => ({ id: u.id, sequence_order: i + 1 }))
    ).catch(() => {});
  }, [units]);

  const formatDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return null;
    return format(new Date(dateStr), "dd 'de' MMM 'de' yyyy", { locale: ptBR });
  };

  if (loading) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <Loader2 className="w-8 h-8 animate-spin text-violet-600" />
    </div>
  );

  if (error || !course) return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="text-center">
        <p className="text-red-600 font-medium mb-4">{error ?? 'Curso não encontrado'}</p>
        <Button variant="outline" asChild><Link href="/courses">Voltar aos Cursos</Link></Button>
      </div>
    </div>
  );

  return (
    <DndProvider backend={HTML5Backend}>
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-7xl mx-auto px-6 py-8">
        <Breadcrumb className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild><Link href="/courses">Cursos</Link></BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{course.title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <Card className="mb-8 overflow-hidden">
          <CardContent className="p-8">
            {/* faixa de ponta a ponta atrás do título e da tag */}
            <div className="-mx-8 -mt-8 mb-6 flex items-center justify-between gap-3 border-b border-primary/10 bg-gradient-to-r from-primary-soft via-primary-soft/60 to-primary-soft/20 px-8 py-6">
              <h1 className="text-3xl font-bold text-slate-900">{course.title}</h1>
              {course.category && (
                <Badge className="flex-shrink-0 border border-primary/20 bg-white px-3.5 py-1.5 text-sm text-primary-soft-foreground shadow-sm">{course.category}</Badge>
              )}
            </div>

            {(course.description || course.objectives) && (
              <div className={`grid grid-cols-1 gap-4 mb-8 ${course.description && course.objectives ? 'md:grid-cols-[11rem_1fr_1fr]' : 'md:grid-cols-[11rem_1fr]'}`}>
                {/* ilustração decorativa, na altura dos dois containers */}
                <div className="relative hidden md:block" aria-hidden="true">
                  <Image src="/tela_curso.webp" alt="" fill sizes="176px" className="object-contain select-none" draggable={false} />
                </div>
                {course.description && (
                  <section className="flex flex-col">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-primary mb-2">Descrição</h2>
                    <div className="flex-1 min-h-[8rem] max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="text-sm text-slate-600 whitespace-pre-line break-words">{course.description}</p>
                    </div>
                  </section>
                )}
                {course.objectives && (
                  <section className="flex flex-col">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-primary mb-2">Objetivos de Aprendizagem</h2>
                    <div className="flex-1 min-h-[8rem] max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                      <p className="text-sm text-slate-600 whitespace-pre-line break-words">{course.objectives}</p>
                    </div>
                  </section>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-lg bg-primary-soft flex items-center justify-center">
                  <BookOpen className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-900">{units.length}</p>
                  <p className="text-xs text-slate-500">Aulas</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-lg bg-green-100 flex items-center justify-center">
                  <Users className="w-5 h-5 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-900">{course._count.enrollments}</p>
                  <p className="text-xs text-slate-500">Alunos</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-lg bg-blue-100 flex items-center justify-center">
                  <CalendarDays className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{formatDate(course.start_date) ?? '—'}</p>
                  <p className="text-xs text-slate-500">Início</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-lg bg-amber-100 flex items-center justify-center">
                  <CalendarRange className="w-5 h-5 text-amber-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{formatDate(course.end_date) ?? '—'}</p>
                  <p className="text-xs text-slate-500">Fim</p>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-500 mb-5">
              Criado em {formatDate(course.created_at)}
            </p>

            <div className="flex flex-wrap gap-3">
              <Button onClick={() => setEditCourseOpen(true)}>
                <Edit className="w-4 h-4 mr-2" />Editar Curso
              </Button>
              <Button variant="outline" asChild>
                <Link href={`/courses/${courseId}/students`}>
                  <UserPlus className="w-4 h-4 mr-2" />Gerenciar Alunos
                </Link>
              </Button>
              <Button
                variant="outline"
                className="text-red-600 border-red-200 hover:bg-red-50 ml-auto"
                onClick={() => setDeleteCourseOpen(true)}
              >
                <Trash2 className="w-4 h-4 mr-2" />Excluir Curso
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className={`mb-8 ${botMissing ? 'border-red-300' : ''}`}>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${botMissing ? 'bg-red-100' : 'bg-primary-soft'}`}>
                  <ServerIcon className={`w-5 h-5 ${botMissing ? 'text-red-600' : 'text-primary'}`} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800">Servidor Discord <span className="font-normal text-slate-500">(opcional)</span></p>
                  {discordServer ? (
                    <p className="text-sm text-slate-500">{discordServer.server_name}</p>
                  ) : (
                    <p className="text-sm text-slate-500">Nenhum servidor vinculado — necessário apenas para blocos de interação</p>
                  )}
                </div>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Ações do servidor Discord">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {discordServer ? (
                    <>
                      <DropdownMenuItem onClick={handleRegenerateInvite} disabled={generatingInvite}>
                        {generatingInvite ? <Loader2 className="animate-spin" /> : <Link2 />}
                        {discordServer.discord_invite_url ? 'Regerar link' : 'Gerar link de entrada'}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={handleSyncAccess} disabled={syncing}>
                        {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                        Sincronizar acessos
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={askUnlinkServer}>
                        <Link2Off />Desvincular
                      </DropdownMenuItem>
                    </>
                  ) : (
                    <DropdownMenuItem onClick={() => setLinkDiscordOpen(true)}>
                      <Link2 />Vincular servidor
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {discordServer?.discord_invite_url && !botMissing && (
              <div className="mt-4 flex items-center gap-3 bg-primary-soft border border-primary-soft-border rounded-lg px-4 py-3">
                <span className="text-xs text-slate-500">Link de entrada:</span>
                <span className="text-sm font-mono text-primary flex-1 truncate">{discordServer.discord_invite_url}</span>
                <button onClick={() => navigator.clipboard.writeText(discordServer.discord_invite_url!)}
                  className="text-slate-500 hover:text-primary transition-colors">
                  <Copy className="w-4 h-4" />
                </button>
              </div>
            )}

            {botMissing && discordServer && (
              <div className="mt-4 flex items-center justify-between rounded-lg bg-red-50 border border-red-200 px-4 py-3">
                <div className="flex items-center gap-2 text-red-700 text-sm">
                  <span className="font-semibold">⚠ Bot ausente do servidor.</span>
                  <span className="text-red-600">As funcionalidades de interação estão desativadas.</span>
                </div>
                <Button size="sm" className="bg-red-600 hover:bg-red-700 text-white ml-4 flex-shrink-0"
                  onClick={() => setLinkDiscordOpen(true)}>
                  Reabilitar Bot
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {course.invite_code && (
          <Card className="mb-8">
            <CardContent className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-lg bg-primary-soft flex items-center justify-center">
                  <UserPlus className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800">Convite para Alunos</p>
                  <p className="text-xs text-slate-500">Compartilhe o código ou link abaixo</p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex items-center gap-2 flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                  <span className="text-xs text-slate-500 font-medium">Código:</span>
                  <span className="text-lg font-bold text-primary tracking-widest">{course.invite_code}</span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(course.invite_code!);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                    className="ml-auto text-slate-500 hover:text-primary transition-colors"
                    title="Copiar código"
                  >
                    {copiedCode ? <CheckIcon className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <div className="flex items-center gap-2 flex-1 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
                  <span className="text-xs text-slate-500 font-medium">Link:</span>
                  <span className="text-sm text-slate-700 truncate flex-1">/join/{course.invite_code}</span>
                  <button
                    onClick={() => {
                      const url = `${window.location.origin}/join/${course.invite_code}`;
                      navigator.clipboard.writeText(url);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }}
                    className="ml-auto text-slate-500 hover:text-primary transition-colors"
                    title="Copiar link"
                  >
                    {copiedLink ? <CheckIcon className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" onClick={() => setRegenerateOpen(true)}>
                  Gerar novo código
                </Button>
                <ConfirmDialog
                  open={unlinkOpen}
                  onOpenChange={setUnlinkOpen}
                  title="Desvincular o servidor do Discord?"
                  image="desvincularServidor"
                  confirmLabel="Desvincular"
                  confirmDelaySeconds={5}
                  destructive
                  description={
                    <span className="block space-y-2">
                      <span className="block">
                        O vínculo deste curso com o servidor será quebrado, e as aulas já publicadas deixam de funcionar no Discord.
                      </span>
                      <span className="flex items-center justify-center gap-2 pt-1">
                        <Checkbox
                          id="unlink-delete-channels"
                          checked={unlinkDeleteChannels}
                          onCheckedChange={(checked) => setUnlinkDeleteChannels(checked === true)}
                        />
                        <label htmlFor="unlink-delete-channels" className="cursor-pointer text-sm text-slate-700">
                          Também apagar os canais do servidor
                        </label>
                        <InfoTip label="Sobre apagar os canais do servidor" side="top">
                          Apaga no Discord os canais e as categorias que a plataforma criou para as aulas. Não pode ser desfeito e as mensagens são perdidas. Canais que já existiam no servidor não são apagados.
                        </InfoTip>
                      </span>
                    </span>
                  }
                  onConfirm={handleUnlinkServer}
                />
                <ConfirmDialog
                  open={regenerateOpen}
                  onOpenChange={setRegenerateOpen}
                  title="Gerar um novo código?"
                  description="O código e o link de convite atuais deixam de funcionar. Quem já está no curso continua nele."
                  confirmLabel="Gerar novo código"
                  image="trocarCodigoCurso"
                  onConfirm={async () => {
                    try {
                      const { invite_code } = await coursesApi.regenerateInviteCode(courseId);
                      setCourse(prev => prev ? { ...prev, invite_code } : prev);
                      notify.success('Novo código gerado', 'O código anterior não funciona mais.');
                    } catch (err) {
                      notify.error('Não foi possível gerar um novo código', errorMessage(err, 'Tente novamente.'));
                      throw err;
                    }
                  }}
                />
                <Link href={`/courses/${courseId}/students`} className="text-sm text-primary hover:underline">Gerenciar alunos</Link>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Aulas do Curso ({units.length})</span>
              <Button asChild>
                <Link href={newLessonLink(courseId)}><Plus className="w-4 h-4 mr-2" />Adicionar Aula</Link>
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {units.length === 0 ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
                  <BookOpen className="w-8 h-8 text-slate-500" />
                </div>
                <p className="text-slate-600">Este curso ainda não possui aulas cadastradas</p>
              </div>
            ) : (
              <div className="space-y-4">
                {units.map((unit, index) => (
                  <DraggableLessonRow
                    key={unit.id}
                    unit={unit}
                    index={index}
                    courseId={courseId}
                    onMove={handleMove}
                    onDragEnd={handleDragEnd}
                    total={units.length}
                    onMoveBy={handleMoveBy}
                    onUnarchive={handleUnarchiveUnit}
                    onDelete={(u) => setDeletingUnit(u)}
                    onPublish={handlePublishLesson}
                    publishing={publishingUnitId === unit.id}
                    discordServerLinked={discordChecked ? discordServer !== null : null}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <PublishReportDialog
        lessonTitle={publishReport?.unit.title ?? ''}
        result={publishReport?.result ?? null}
        retrying={retryingPublish}
        serverUrl={discordServer ? `https://discord.com/channels/${discordServer.discord_guild_id}` : null}
        onRetry={handleRetryPublish}
        onClose={() => setPublishReport(null)}
      />

      {deletingUnit && (
        <DeleteConfirmationModal
          open={true}
          onOpenChange={(open) => !open && setDeletingUnit(null)}
          onConfirm={handleDeleteUnit}
          title="Excluir Aula"
          description="Você está prestes a excluir esta aula permanentemente."
          itemName={deletingUnit.title}
          warningMessage="Todos os blocos desta aula e os canais do Discord criados para ela também serão removidos."
        />
      )}

      {course && (
        <EditCourseModal
          open={editCourseOpen}
          onOpenChange={setEditCourseOpen}
          course={{
            id: course.id,
            name: course.title,
            category: course.category ?? '',
            description: course.description ?? '',
            learningObjectives: course.objectives ?? '',
            start_date: course.start_date,
            end_date: course.end_date,
          }}
          onSave={handleEditCourse}
        />
      )}

      <DeleteConfirmationModal
        open={deleteCourseOpen}
        onOpenChange={setDeleteCourseOpen}
        onConfirm={handleDeleteCourse}
        title="Excluir Curso"
        description="Você está prestes a excluir este curso permanentemente."
        itemName={course.title}
        warningMessage="Todas as aulas e blocos vinculados também serão removidos."
      />
    </div>

    {linkDiscordOpen && (
      <LinkDiscordServerModal
        courseId={courseId}
        onLinked={() => { setLinkDiscordOpen(false); fetchData(); }}
        onClose={() => setLinkDiscordOpen(false)}
        preselectedGuild={botMissing && discordServer ? {
          id: discordServer.discord_guild_id,
          name: discordServer.server_name,
          icon: null,
        } : undefined}
      />
    )}
    </DndProvider>
  );
}
