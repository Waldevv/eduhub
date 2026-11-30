'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { BookOpen } from 'lucide-react';
import { rememberReturnTo } from '@/lib/return-to';
import { UserMenu } from '@/components/layout/UserMenu';

import { notify } from '@/lib/notify';
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // professor vendo o curso como estudante: o modo fica guardado na sessão para valer em todas as telas
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    if (!token) {
      // volta para esta página depois do login (a pré-visualização do professor não é guardada)
      const params = new URLSearchParams(window.location.search);
      params.delete('preview');
      const query = params.toString();
      rememberReturnTo(window.location.pathname + (query ? `?${query}` : ''));
      router.replace('/?login=1');
      return;
    }
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (!payload.profile_completed) { router.replace('/complete-profile'); return; }
      let previewing = false;
      try {
        if (new URLSearchParams(window.location.search).get('preview') === '1') sessionStorage.setItem('eduhub_preview', '1');
        previewing = payload.role === 'teacher' && sessionStorage.getItem('eduhub_preview') === '1';
      } catch { /* sem sessionStorage: a pré-visualização só vale na tela aberta com ?preview=1 */ }
      if (payload.role !== 'student' && !previewing) { router.replace('/courses'); return; }
      setPreview(previewing);
    } catch {
      localStorage.removeItem('auth_token');
      router.replace('/');
      return;
    }
  }, [router]);

  // ação tentada na pré-visualização: a API recusa e um toast avisa (a faixa de cima continua fixa, é um estado)
  useEffect(() => {
    const onReadonly = () => notify.warning('Ação não registrada', 'Você está em pré-visualização: nada do que você faz aqui é salvo.', { id: 'preview-readonly' });
    window.addEventListener('eduhub:preview-readonly', onReadonly);
    return () => window.removeEventListener('eduhub:preview-readonly', onReadonly);
  }, []);

  const exitPreview = () => {
    try { sessionStorage.removeItem('eduhub_preview'); } catch { /* ignora */ }
    router.push('/courses');
  };

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');

  return (
    <div className="min-h-screen bg-[#f7f8fa] flex flex-col">
      <nav className="bg-violet-600 shadow-sm sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-4">
          <Link href="/student" aria-label="EduHub, meus cursos" className="flex items-center mr-4 flex-shrink-0">
            <Image
              src="/logo-lateral.png"
              alt="EduHub"
              width={100}
              height={28}
              className="object-contain brightness-0 invert"
            />
          </Link>

          <Link
            href="/student"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors
              ${isActive('/student') ? 'bg-white/20 text-white' : 'text-violet-100 hover:text-white hover:bg-white/10'}`}
          >
            <BookOpen className="w-4 h-4" />
            Meus Cursos
          </Link>

          <div className="ml-auto">
            <UserMenu />
          </div>
        </div>
      </nav>

      {preview && (
        <div role="status" className="border-b border-amber-200 bg-amber-50">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm text-amber-900">
            <span>Pré-visualização como estudante. Nada que você fizer aqui é salvo.</span>
            <button onClick={exitPreview} className="font-medium underline hover:no-underline">Sair da pré-visualização</button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-6">
        {children}
      </main>
    </div>
  );
}
