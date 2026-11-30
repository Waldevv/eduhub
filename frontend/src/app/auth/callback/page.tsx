'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { takeReturnTo } from '@/lib/return-to';
import { AuthShell } from '@/components/auth/AuthShell';

function AuthCallbackInner() {
  const searchParams = useSearchParams();

  useEffect(() => {
    const token = searchParams.get('token');
    const error = searchParams.get('error');

    if (error) {
      window.location.href = '/login?error=' + error;
      return;
    }

    if (!token) {
      window.location.href = '/login';
      return;
    }

    localStorage.setItem('auth_token', token);

    try {
      const payload = JSON.parse(atob(token.split('.')[1]));

      if (!payload.profile_completed) {
        window.location.href = '/complete-profile';
        return;
      }

      const redirect = takeReturnTo();

      if (redirect) {
        window.location.href = redirect;
      } else {
        window.location.href =
          payload.role === 'student' ? '/student' : '/courses';
      }
    } catch {
      window.location.href = '/courses';
    }
  }, [searchParams]);

  return (
    <AuthShell width="max-w-md" backTo={null}>
      <div role="status" className="flex flex-col items-center gap-4 py-6 text-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden="true" />
        <p className="text-sm font-medium text-slate-900">Autenticando...</p>
      </div>
    </AuthShell>
  );
}

export default function AuthCallback() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white">
          <div className="flex flex-col items-center gap-4">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-violet-200 border-t-violet-950" />

            <p className="text-sm font-medium text-violet-950">
              Autenticando...
            </p>
          </div>
        </div>
      }
    >
      <AuthCallbackInner />
    </Suspense>
  );
}