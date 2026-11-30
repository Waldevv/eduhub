'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams, useRouter } from 'next/navigation';
import { studentApi, StudentCourseDetail, StudentUnit } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { startDiscordLink } from '@/lib/discord-link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  ArrowLeft, BookOpen, CheckCircle2, Clock, Loader2, GraduationCap,
  CalendarDays, CalendarRange, ServerIcon, ExternalLink, KeyRound,
  Copy, Check as CheckIcon, Lock, LogOut, Link2,
} from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

import { notify } from '@/lib/notify';
import { ModalIllustration } from '@/components/feedback/ModalIllustration';
function UnitRow({ unit, index, courseId }: { unit: StudentUnit; index: number; courseId: string }) {
  const isLocked = unit.is_locked;
  return (
    <div className="flex items-start gap-4">
      <div className={`flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm ${isLocked ? 'bg-slate-200 text-slate-500' : 'bg-violet-500 text-white'}`}>
        {isLocked ? <Lock className="w-4 h-4" /> : index + 1}
      </div>
      <div className={`flex-1 border rounded-lg p-4 transition-all ${isLocked ? 'border-slate-200 opacity-60' : 'border-slate-200 hover:border-primary-soft-border hover:shadow-sm'}`}>
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-slate-800">{unit.title}</h3>
              {unit.is_complete && (
                <Badge className="bg-green-100 text-green-700 border-green-200 text-xs">
                  <CheckCircle2 className="w-3 h-3 mr-1" />Concluída
                </Badge>
              )}
              {isLocked && (
                <Badge className="bg-slate-100 text-slate-500 border-slate-200 text-xs">
                  <Lock className="w-3 h-3 mr-1" />Bloqueada
                </Badge>
              )}
            </div>
            {unit.description && (
              <p className="text-sm text-slate-500 mt-1 line-clamp-2">{unit.description}</p>
            )}
          </div>
        </div>
        <div className="mb-3 space-y-1">
          <div className="flex justify-between text-xs text-slate-500">
            <span>{unit.completed_blocks}/{unit.countable_blocks} blocos concluídos</span>
            <span className={`font-medium ${unit.is_complete ? 'text-green-600' : 'text-primary'}`}>{unit.progress}%</span>
          </div>
          <Progress value={unit.progress} className="h-1.5" />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-500">
            <BookOpen className="w-3.5 h-3.5 inline mr-1" />
            {unit.total_blocks} bloco{unit.total_blocks !== 1 ? 's' : ''}
          </span>
          {isLocked ? (
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Lock className="w-3 h-3" />Conclua a aula anterior
            </span>
          ) : (
            <Link href={`/student/courses/${courseId}/lessons/${unit.id}`}>
              <Button variant="outline" size="sm">Ver Aula</Button>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export default function StudentCoursePage() {
  const { courseId } = useParams<{ courseId: string }>();
  const [course, setCourse] = useState<StudentCourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { user } = useAuth();
  const router = useRouter();
  const [leaveCourseOpen, setLeaveCourseOpen] = useState(false);
  const [leavingCourse, setLeavingCourse] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const [inServer, setInServer] = useState<boolean | null>(null);
  const [checkingMembership, setCheckingMembership] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [leavingServer, setLeavingServer] = useState(false);
  const joiningRef = useRef(false);

  useEffect(() => {
    studentApi.getCourse(courseId)
      .then(setCourse)
      .catch(() => setError('Não foi possível carregar o curso.'))
      .finally(() => setLoading(false));
  }, [courseId]);

  const checkMembership = async (courseData?: StudentCourseDetail | null) => {
    const c = courseData ?? course;
    if (!c?.discord_server?.is_active || !c.requires_discord) return;
    setCheckingMembership(true);
    try {
      const result = await studentApi.checkDiscordMembership(courseId);
      setInServer(result.inServer);
    } catch {
      setInServer(null);
    } finally {
      setCheckingMembership(false);
    }
  };

  useEffect(() => {
    if (course?.discord_server?.is_active && course.requires_discord) {
      checkMembership(course);
    }
  }, [course]);

  useEffect(() => {
    const handleVisibility = () => {
      if (!document.hidden && joiningRef.current) {
        joiningRef.current = false;
        checkMembership();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [course]);

  const handleJoin = () => {
    if (!course?.discord_server) return;
    const url = course.discord_server.discord_invite_url
      || `https://discord.com/channels/${course.discord_server.discord_guild_id}`;
    window.open(url, '_blank');
    joiningRef.current = true;
  };

  const handleLeaveConfirm = async () => {
    setLeavingServer(true);
    try {
      await studentApi.leaveDiscordServer(courseId);
      setInServer(false);
    } catch {
    } finally {
      setLeavingServer(false);
      setLeaveDialogOpen(false);
    }
  };

  if (loading) return (
    <div className="flex justify-center py-16">
      <Loader2 className="w-6 h-6 animate-spin text-violet-600" />
    </div>
  );

  if (error || !course) return (
    <div className="text-center py-16 text-slate-500">
      {error ?? 'Curso não encontrado.'}
      <div className="mt-4">
        <Link href="/student" className="text-primary hover:underline text-sm">
          Voltar aos meus cursos
        </Link>
      </div>
    </div>
  );

  const handleLeaveCourse = async () => {
    setLeavingCourse(true);
    setLeaveError(null);
    try {
      await studentApi.leaveCourse(courseId);
      notify.success('Você saiu do curso', `"${course.title}". Para voltar, use o mesmo código de convite.`);
      router.push('/student');
    } catch (err) {
      setLeaveError(err instanceof Error ? err.message : 'Não foi possível sair do curso. Tente de novo.');
      setLeavingCourse(false);
    }
  };

  const completedUnits = course.units.filter(u => u.is_complete).length;
  const formatDate = (d: string | null) =>
    d ? format(new Date(d), "dd 'de' MMM 'de' yyyy", { locale: ptBR }) : '—';

  const serverActive = !!course.discord_server?.is_active;
  // o servidor só aparece quando o curso tem bloco de interação (ou o aluno já está nele)
  const showServerCard = serverActive && (course.requires_discord || inServer === true);
  const needsDiscordAccount = !!user && !user.discord_id;

  return (
    <div>
      <Link
        href="/student"
        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-primary transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Meus Cursos
      </Link>

      <Card className="mb-6 overflow-hidden">
        <CardContent className="p-8">
          {/* faixa de ponta a ponta atrás do título e da tag */}
          <div className="-mx-8 -mt-8 mb-6 flex items-center justify-between gap-3 border-b border-primary/10 bg-gradient-to-r from-primary-soft via-primary-soft/60 to-primary-soft/20 px-8 py-6">
            <h1 className="text-2xl font-bold text-slate-900">{course.title}</h1>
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
                <p className="text-2xl font-bold text-slate-900">{course.units.length}</p>
                <p className="text-xs text-slate-500">Aulas</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-green-100 flex items-center justify-center">
                <GraduationCap className="w-5 h-5 text-green-600" />
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900">{completedUnits}</p>
                <p className="text-xs text-slate-500">Concluídas</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-blue-100 flex items-center justify-center">
                <CalendarDays className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">{formatDate(course.start_date)}</p>
                <p className="text-xs text-slate-500">Início</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-amber-100 flex items-center justify-center">
                <CalendarRange className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">{formatDate(course.end_date)}</p>
                <p className="text-xs text-slate-500">Término</p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">{completedUnits} de {course.units.length} aulas concluídas</span>
              <span className="font-semibold text-primary">{course.progress}%</span>
            </div>
            <Progress value={course.progress} className="h-2" />
          </div>

          <p className="text-xs text-slate-500 mt-4">
            Professor: <span className="text-slate-600">{course.teacher.name}</span>
          </p>

          {/* o professor em pré-visualização não está matriculado, então não há de onde sair */}
          {!course.preview && (
            <div className="flex flex-wrap gap-3 mt-4">
              <Button
                variant="outline"
                className="text-red-600 border-red-200 hover:bg-red-50 ml-auto"
                onClick={() => { setLeaveError(null); setLeaveCourseOpen(true); }}
              >
                <LogOut className="w-4 h-4 mr-2" aria-hidden="true" />Sair do curso
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {course.invite_code && (
        <Card className="mb-6">
          <CardContent className="p-6">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-lg bg-primary-soft flex items-center justify-center">
                <KeyRound className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-800">Código da Turma</p>
                <p className="text-xs text-slate-500">Compartilhe com outros estudantes</p>
              </div>
            </div>
            <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
              <span className="text-lg font-bold text-primary tracking-widest font-mono">
                {course.invite_code}
              </span>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(course.invite_code!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="ml-auto text-slate-500 hover:text-primary transition-colors"
              >
                {copied
                  ? <CheckIcon className="w-4 h-4 text-green-600" />
                  : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </CardContent>
        </Card>
      )}

      {showServerCard && (
        <Card className="mb-6">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-primary-soft flex items-center justify-center">
                  <ServerIcon className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800">Servidor Discord</p>
                  <p className="text-sm text-slate-500">{course.discord_server!.server_name}</p>
                  {course.requires_discord && inServer !== true && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      {needsDiscordAccount
                        ? 'Este curso tem atividades no Discord. Conecte sua conta para participar delas.'
                        : 'Este curso tem atividades no Discord. Entre no servidor para participar delas.'}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {needsDiscordAccount ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => startDiscordLink().catch(() => notify.error('Não foi possível conectar o Discord', 'Tente novamente em instantes.'))}
                  >
                    <Link2 className="w-4 h-4 mr-2" />
                    Conectar Discord
                  </Button>
                ) : checkingMembership ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                ) : inServer === true ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                    onClick={() => setLeaveDialogOpen(true)}
                  >
                    <LogOut className="w-4 h-4 mr-2" />
                    Sair do Servidor
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={handleJoin}>
                    <ExternalLink className="w-4 h-4 mr-2" />
                    Entrar no Servidor
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="relative">
        <Card>
          <CardHeader>
            <CardTitle>Aulas do Curso ({course.units.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {course.units.length === 0 ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
                  <Clock className="w-8 h-8 text-slate-500" />
                </div>
                <p className="text-slate-600">Nenhuma aula publicada ainda.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {course.units.map((unit, i) => (
                  <UnitRow key={unit.id} unit={unit} index={i} courseId={courseId} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

      </div>

      <AlertDialog open={leaveCourseOpen} onOpenChange={(open) => { if (!leavingCourse) setLeaveCourseOpen(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair do curso?</AlertDialogTitle>
            <ModalIllustration name="sairDoCurso" />
            <AlertDialogDescription>
              Você perde o acesso às aulas de &ldquo;{course.title}&rdquo; e ao Discord do curso. Seu progresso fica guardado:
              para voltar, é só usar o mesmo código de convite.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {leaveError && <p role="alert" className="text-sm text-red-700">{leaveError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={leavingCourse}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleLeaveCourse(); }}
              disabled={leavingCourse}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
            >
              {leavingCourse && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              Sair do curso
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair do Servidor Discord?</AlertDialogTitle>
            <ModalIllustration name="sairDiscord" />
            <AlertDialogDescription>
              Você será removido do servidor Discord do curso. Para acessar as aulas novamente,
              precisará entrar no servidor.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={leavingServer}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleLeaveConfirm}
              disabled={leavingServer}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
            >
              {leavingServer && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              Sair do Servidor
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
