'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { studentApi, coursesApi, StudentCourse } from '@/lib/api';
import { JoinCourseBanner } from '@/modules/student/components/JoinCourseBanner';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { notify } from '@/lib/notify';
import { BookOpen, Users, GraduationCap, Search } from 'lucide-react';

/** Cartão de curso em carregamento, com o mesmo formato do cartão real. */
function CourseCardSkeleton() {
  return (
    <Card aria-hidden="true">
      <CardHeader>
        <Skeleton className="mb-2 h-5 w-20 rounded-full" />
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="mt-2 h-4 w-full" />
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-3 w-16" />
          </div>
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-3 w-40" />
        </div>
      </CardContent>
    </Card>
  );
}

/** Atraso antes de mostrar o esqueleto numa atualização: resposta rápida não pisca um cartão de carregamento. */
const SKELETON_DELAY_MS = 150;

export default function StudentDashboard() {
  const [courses, setCourses] = useState<StudentCourse[]>([]);
  // primeira carga (ainda não há nada para mostrar) e atualizações seguintes (ex.: depois de entrar num curso)
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showRefreshSkeleton, setShowRefreshSkeleton] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const skeletonTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = async () => {
    setRefreshing(true);
    if (skeletonTimer.current) clearTimeout(skeletonTimer.current);
    // se a resposta demorar, aparece um cartão em carregamento no lugar do curso que está chegando
    skeletonTimer.current = setTimeout(() => setShowRefreshSkeleton(true), SKELETON_DELAY_MS);
    try {
      setCourses(await studentApi.getCourses());
    } catch {
      notify.error('Não foi possível carregar seus cursos', 'Atualize a página para tentar de novo.');
    } finally {
      if (skeletonTimer.current) clearTimeout(skeletonTimer.current);
      setShowRefreshSkeleton(false);
      setRefreshing(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => { if (skeletonTimer.current) clearTimeout(skeletonTimer.current); };
  }, []);

  const filtered = courses.filter(c =>
    c.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.description ?? '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Seus Cursos</h1>
          <p className="text-sm text-slate-600 mt-1">Acompanhe seu progresso e acesse suas aulas</p>
        </div>
      </div>

      <JoinCourseBanner onJoined={load} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600">Cursos Matriculados</p>
                {loading ? <Skeleton className="mt-2 h-8 w-10" /> : <p className="text-3xl font-semibold text-slate-900 mt-1">{courses.length}</p>}
              </div>
              <BookOpen className="w-8 h-8 text-primary" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600">Cursos Concluídos</p>
                {loading ? <Skeleton className="mt-2 h-8 w-10" /> : (
                  <p className="text-3xl font-semibold text-slate-900 mt-1">
                    {courses.filter(c => c.progress === 100).length}
                  </p>
                )}
              </div>
              <GraduationCap className="w-8 h-8 text-green-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-600">Progresso Médio</p>
                {loading ? <Skeleton className="mt-2 h-8 w-14" /> : (
                  <p className="text-3xl font-semibold text-slate-900 mt-1">
                    {courses.length > 0
                      ? Math.round(courses.reduce((s, c) => s + c.progress, 0) / courses.length)
                      : 0}%
                  </p>
                )}
              </div>
              <Users className="w-8 h-8 text-amber-500" />
            </div>
          </CardContent>
        </Card>
      </div>

      {courses.length > 0 && (
        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <Input aria-label="Buscar cursos"
                placeholder="Buscar por nome ou descrição..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {loading && (
        <div role="status" aria-label="Carregando seus cursos">
          <Skeleton className="mb-4 h-7 w-56" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map(i => <CourseCardSkeleton key={i} />)}
          </div>
        </div>
      )}

      {/* durante uma atualização o estado vazio não aparece: o curso novo está a caminho */}
      {!loading && !refreshing && filtered.length === 0 && courses.length === 0 && (
        <Card>
          <CardContent className="pt-12 pb-12 text-center">
            <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <GraduationCap className="w-8 h-8 text-slate-500" />
            </div>
            <h3 className="font-medium text-slate-900 mb-2">Nenhum curso ainda</h3>
            <p className="text-sm text-slate-600">Use o código de convite acima para entrar no seu primeiro curso.</p>
          </CardContent>
        </Card>
      )}

      {!loading && courses.length === 0 && showRefreshSkeleton && (
        <div role="status" aria-label="Carregando seu novo curso" className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          <CourseCardSkeleton />
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div>
          <h2 className="text-xl font-semibold text-slate-900 mb-4">
            Todos os Cursos ({filtered.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map(course => (
              <Card key={course.id} className="hover:shadow-lg transition-shadow">
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      {course.category && (
                        <Badge variant="outline" className="mb-2 bg-green-50 text-green-700 border-green-200">
                          {course.category}
                        </Badge>
                      )}
                      <CardTitle className="text-lg mb-1">{course.title}</CardTitle>
                      <CardDescription className="line-clamp-2">{course.description}</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-sm text-slate-600">
                      <span><BookOpen className="w-4 h-4 inline mr-1" />{course.total_units} aulas</span>
                      <span className="text-slate-500 text-xs">{course.teacher.name}</span>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>Progresso</span>
                        <span className="font-medium text-primary">{course.progress}%</span>
                      </div>
                      <Progress value={course.progress} className="h-2" />
                    </div>
                    <div className="flex gap-2 mt-4">
                      <Link href={`/student/courses/${course.id}`} className="flex-1">
                        <Button variant="outline" size="sm" className="w-full">Ver Curso</Button>
                      </Link>
                    </div>
                    <p className="text-xs text-slate-500">
                      Matriculado em {new Date(course.enrolled_at).toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
            {showRefreshSkeleton && <CourseCardSkeleton />}
          </div>
        </div>
      )}
    </div>
  );
}
