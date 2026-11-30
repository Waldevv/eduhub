'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AlertCircle, BookOpen, CalendarDays, CheckCircle, Clock, Loader2, LogIn, Users } from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AuthShell } from '@/components/auth/AuthShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { rememberReturnTo } from '@/lib/return-to';
import { ApiError, coursesApi, type CoursePublic } from '@/lib/api';

type Problem = 'invalid' | 'expired' | null;

export default function JoinCoursePage() {
  const params = useParams();
  const router = useRouter();
  const code = (params.code as string).toUpperCase();

  const [course, setCourse] = useState<CoursePublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<Problem>(null);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState<{ alreadyMember: boolean; courseId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    coursesApi.getByInviteCode(code)
      .then(setCourse)
      .catch((err: unknown) => setProblem(err instanceof ApiError && err.code === 'expired' ? 'expired' : 'invalid'))
      .finally(() => setLoading(false));
  }, [code]);

  const handleJoin = async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    if (!token) {
      rememberReturnTo(`/join/${code}`);
      router.push('/login');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const result = await coursesApi.joinByCode(code);
      setJoined({ alreadyMember: false, courseId: result.course_id });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'already_enrolled') {
        setJoined({ alreadyMember: true, courseId: String(err.data?.course_id ?? course?.id ?? '') });
      } else if (err instanceof ApiError && err.code === 'expired') {
        setProblem('expired');
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao entrar no curso');
      }
    } finally {
      setJoining(false);
    }
  };

  const isLogged = typeof window !== 'undefined' && !!localStorage.getItem('auth_token');

  if (loading) {
    return (
      <AuthShell width="max-w-lg" backTo={null}>
        <div role="status" className="flex flex-col items-center gap-3 py-8 text-sm text-slate-600">
          <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />Buscando o curso...
        </div>
      </AuthShell>
    );
  }

  if (problem || !course) {
    const expired = problem === 'expired';
    return (
      <AuthShell width="max-w-md" backTo={null}>
        <div role="alert" className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-50">
            {expired ? <Clock className="h-7 w-7 text-red-700" aria-hidden="true" /> : <AlertCircle className="h-7 w-7 text-red-700" aria-hidden="true" />}
          </div>
          <h1 className="text-xl font-semibold text-slate-900">{expired ? 'Convite expirado' : 'Código inválido'}</h1>
          <p className="text-sm text-slate-600">
            {expired
              ? <>O convite <strong className="text-slate-900">{code}</strong> não está mais disponível. Peça um novo código ao seu professor.</>
              : <>O código <strong className="text-slate-900">{code}</strong> não corresponde a nenhum curso.</>}
          </p>
          <Button asChild variant="outline" className="mt-2">
            <Link href="/student">Digitar outro código</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  // só a parte da data, para o fuso horário não empurrar o dia
  const startDate = course.start_date
    ? format(new Date(`${course.start_date.slice(0, 10)}T00:00:00`), "dd 'de' MMM yyyy", { locale: ptBR })
    : null;

  return (
    <AuthShell width="max-w-lg" backTo={null}>
      <div className="mb-6 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft">
          <BookOpen className="h-8 w-8 text-primary-soft-foreground" aria-hidden="true" />
        </div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary-soft-foreground">Convite para o curso</p>
        <h1 className="mb-2 text-2xl font-semibold text-slate-900">{course.title}</h1>
        {course.category && (
          <Badge variant="outline" className="border-primary-soft-border bg-primary-soft text-primary-soft-foreground">
            {course.category}
          </Badge>
        )}
      </div>

      {course.description && <p className="mb-6 text-center text-sm text-slate-700">{course.description}</p>}

      <div className="mb-6 flex justify-center gap-6 text-sm text-slate-600">
        <span className="flex items-center gap-1.5">
          <Users className="h-4 w-4" aria-hidden="true" />
          {course.enrollments} estudante{course.enrollments !== 1 ? 's' : ''}
        </span>
        {startDate && (
          <span className="flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            {startDate}
          </span>
        )}
      </div>

      <div className="mb-6 flex items-center gap-3 rounded-lg bg-slate-50 p-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-100 text-sm font-bold text-primary-soft-foreground" aria-hidden="true">
          {course.teacher.name?.[0]?.toUpperCase() ?? 'P'}
        </div>
        <div>
          <p className="text-xs text-slate-600">Professor</p>
          <p className="text-sm font-medium text-slate-900">{course.teacher.name}</p>
        </div>
      </div>

      {joined ? (
        <div role="status" className="text-center">
          <CheckCircle className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden="true" />
          <p className="mb-1 font-semibold text-slate-900">
            {joined.alreadyMember ? 'Você já faz parte deste curso.' : 'Você entrou no curso!'}
          </p>
          <p className="mb-4 text-sm text-slate-600">Ele aparece na sua lista de cursos.</p>
          <Button
            className="w-full bg-primary text-white hover:bg-primary-hover"
            onClick={() => router.push(joined.courseId ? `/student/courses/${joined.courseId}` : '/student')}
          >
            Abrir o curso
          </Button>
        </div>
      ) : (
        <>
          {error && <p role="alert" className="mb-3 text-center text-sm text-red-700">{error}</p>}
          <Button className="h-11 w-full bg-primary text-white hover:bg-primary-hover" onClick={handleJoin} disabled={joining}>
            <LogIn aria-hidden="true" />
            {joining ? 'Entrando...' : 'Entrar no Curso'}
          </Button>
          {!isLogged && (
            <p className="mt-3 text-center text-xs text-slate-600">
              É necessário entrar com sua conta Google ou Discord para fazer parte do curso.
            </p>
          )}
        </>
      )}
    </AuthShell>
  );
}
