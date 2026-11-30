'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthShell, Steps } from '@/components/auth/AuthShell';
import { RoleChoice, type Role } from '@/components/auth/RoleChoice';
import { DiscordIcon, GoogleIcon } from '@/components/auth/provider-icons';
import { Button } from '@/components/ui/button';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const AUTH_URLS = {
  google: `${API_URL}/api/auth/google`,
  discord: `${API_URL}/api/auth/discord`,
};

export default function SignupPage() {
  const router = useRouter();
  const [role, setRole] = useState<Role | ''>('');

  useEffect(() => {
    const token = localStorage.getItem('auth_token');
    if (!token) return;

    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (payload.profile_completed) {
        router.replace(payload.role === 'student' ? '/student' : '/courses');
      } else {
        router.replace('/complete-profile');
      }
    } catch {
      localStorage.removeItem('auth_token');
    }
  }, [router]);

  const handleContinue = (provider: 'google' | 'discord') => {
    if (!role) return;
    sessionStorage.setItem('signup_role', role);
    window.location.href = AUTH_URLS[provider];
  };

  return (
    <AuthShell>
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-semibold text-slate-900">Criar conta</h1>
        <p className="mt-2 text-sm text-slate-600">Primeiro, nos diga como você vai usar a plataforma.</p>
      </div>

      <Steps current={1} labels={['Escolha seu perfil', 'Entre com Google ou Discord', 'Complete o cadastro']} />

      <RoleChoice value={role} onChange={setRole} legend="Como você vai usar o EduHub?" />

      <div className="mt-6 space-y-3">
        <Button
          onClick={() => handleContinue('google')}
          disabled={!role}
          variant="outline"
          className="h-12 w-full gap-3 bg-white text-base text-slate-800 hover:bg-slate-50"
        >
          <GoogleIcon />Continuar com Google
        </Button>
        <Button
          onClick={() => handleContinue('discord')}
          disabled={!role}
          className="h-12 w-full gap-3 bg-[#5865F2] text-base text-white hover:bg-[#4752C4]"
        >
          <DiscordIcon />Continuar com Discord
        </Button>
      </div>
      {!role && <p className="mt-2 text-center text-xs text-slate-600">Escolha um perfil para continuar.</p>}

      <ul className="mt-5 space-y-1.5 rounded-lg bg-slate-50 p-4 text-xs text-slate-600">
        <li><strong className="text-slate-800">Google:</strong> usamos o nome e o e-mail da conta, que precisa ter o e-mail verificado.</li>
        <li><strong className="text-slate-800">Discord:</strong> usamos o nome de exibição da conta. Com o e-mail verificado no Discord, ele é ligado a uma conta que você já tenha com esse e-mail.</li>
        <li>O Discord só é exigido nos cursos com blocos de interação ou revisão guiada. Você pode conectá-lo depois, quando precisar.</li>
      </ul>

      <p className="mt-6 text-center text-sm text-slate-600">
        Já tem conta?{' '}
        <Link href="/" className="font-semibold text-primary-soft-foreground underline underline-offset-2 hover:text-primary">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
