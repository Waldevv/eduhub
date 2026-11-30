'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { differenceInYears, format, isValid, parse } from 'date-fns';
import { Loader2 } from 'lucide-react';
import { AuthShell, Steps } from '@/components/auth/AuthShell';
import { RoleChoice, type Role } from '@/components/auth/RoleChoice';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { takeReturnTo } from '@/lib/return-to';
const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

function calcAge(text: string): number | null {
  const date = parse(text, 'yyyy-MM-dd', new Date());
  if (!isValid(date)) return null;
  const age = differenceInYears(new Date(), date);
  return age >= 0 && age < 120 ? age : null;
}

export default function CompleteProfilePage() {
  const router = useRouter();

  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ field: 'name' | 'role' | 'form'; text: string } | null>(null);
  const [ready, setReady] = useState(false);

  const age = calcAge(birthDate);

  useEffect(() => {
    const token = localStorage.getItem('auth_token');

    if (!token) {
      router.replace('/login');
      return;
    }

    try {
      const payload = JSON.parse(atob(token.split('.')[1]));

      if (payload.profile_completed) {
        router.replace(payload.role === 'student' ? '/student' : '/courses');
        return;
      }
    } catch {
      localStorage.removeItem('auth_token');
      router.replace('/login');
      return;
    }

    fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((user) => {
        setName(user.name ?? '');
        if (user.birth_date) setBirthDate(user.birth_date.split('T')[0]);
        if (user.gender) setGender(user.gender);
        if (user.role === 'teacher' || user.role === 'student') setRole(user.role);
      })
      .catch(() => {})
      .finally(() => {
        const storedRole = sessionStorage.getItem('signup_role') as Role | null;
        if (storedRole) setRole(storedRole);
        setReady(true);
      });
  }, [router]);

  const handleConfirm = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!role) return setError({ field: 'role', text: 'Selecione seu perfil para continuar.' });
    if (!name.trim()) return setError({ field: 'name', text: 'Informe seu nome.' });

    setSaving(true);
    setError(null);

    try {
      const token = localStorage.getItem('auth_token')!;

      const res = await fetch(`${BASE_URL}/api/auth/complete-profile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          role,
          name: name.trim(),
          birth_date: birthDate || undefined,
          gender: gender || undefined,
        }),
      });

      if (!res.ok) throw new Error('Falha ao salvar');

      const { token: newToken } = await res.json();
      localStorage.setItem('auth_token', newToken);
      sessionStorage.removeItem('signup_role');

      // aluno que chegou por um link (aula, convite) volta para ele; professor segue para os cursos
      const back = takeReturnTo();
      window.location.href = role === 'student' ? (back ?? '/student') : '/courses';
    } catch {
      setError({ field: 'form', text: 'Não foi possível salvar. Tente novamente.' });
      setSaving(false);
    }
  };

  if (!ready) {
    return (
      <AuthShell backTo={null}>
        <div role="status" className="flex justify-center py-10">
          <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Carregando" />
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell backTo={null} width="max-w-xl">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-semibold text-slate-900">Complete seu perfil</h1>
        <p className="mt-2 text-sm text-slate-600">Precisamos de mais algumas informações para configurar sua conta.</p>
      </div>

      <Steps current={3} labels={['Escolha seu perfil', 'Entre com Google ou Discord', 'Complete o cadastro']} />

      <form onSubmit={handleConfirm} noValidate className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="profile-name">Nome *</Label>
          <Input
            id="profile-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Seu nome completo"
            autoComplete="name"
            aria-invalid={error?.field === 'name' || undefined}
            aria-describedby={error?.field === 'name' ? 'profile-error profile-name-hint' : 'profile-name-hint'}
          />
          <p id="profile-name-hint" className="text-xs text-slate-600">
            Veio da sua conta Google ou Discord. Você pode editar: é o nome que professores e colegas veem.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="profile-birth">Data de nascimento</Label>
            <DatePicker
              id="profile-birth"
              value={birthDate}
              onChange={setBirthDate}
              placeholder="Selecionar data"
              max={format(new Date(), 'yyyy-MM-dd')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-age">Idade</Label>
            <div
              id="profile-age"
              className="flex h-9 items-center rounded-md border border-input bg-slate-50 px-3 text-sm text-slate-700"
            >
              {age !== null ? `${age} anos` : 'Calculada pela data'}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="profile-gender">Gênero</Label>
          <Select value={gender} onValueChange={setGender}>
            <SelectTrigger id="profile-gender" className="w-full">
              <SelectValue placeholder="Selecione..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="masculino">Masculino</SelectItem>
              <SelectItem value="feminino">Feminino</SelectItem>
              <SelectItem value="outro">Outro</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <RoleChoice
          value={role}
          onChange={setRole}
          legend="Perfil *"
          name="profile-role"
          invalid={error?.field === 'role'}
          describedBy={error?.field === 'role' ? 'profile-error' : undefined}
        />

        {error && (
          <p id="profile-error" role="alert" className="text-center text-sm font-medium text-red-700">
            {error.text}
          </p>
        )}

        <Button type="submit" disabled={saving} className="h-12 w-full bg-primary text-base text-white hover:bg-primary-hover">
          {saving ? 'Salvando...' : 'Confirmar e entrar'}
        </Button>
        <p className="text-center text-xs text-slate-600">
          Você pode editar essas informações depois nas configurações do perfil.
        </p>
      </form>
    </AuthShell>
  );
}
