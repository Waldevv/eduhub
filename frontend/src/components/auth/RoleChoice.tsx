'use client';

import { BookOpen, Users } from 'lucide-react';

export type Role = 'teacher' | 'student';

const options = [
  { value: 'teacher' as Role, label: 'Professor', icon: BookOpen, description: 'Crio cursos, configuro aulas e acompanho estudantes.' },
  { value: 'student' as Role, label: 'Estudante', icon: Users, description: 'Acesso os cursos pelos quais fui convidado.' },
];

/** Escolha entre professor e estudante. Usa radios nativos, então o teclado e o leitor de tela funcionam. */
export function RoleChoice({
  value,
  onChange,
  legend,
  name = 'role',
  invalid,
  describedBy,
}: {
  value: Role | '';
  onChange: (role: Role) => void;
  legend: string;
  name?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <fieldset aria-describedby={describedBy}>
      <legend className="mb-2 text-sm font-medium text-slate-900">{legend}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.map(({ value: option, label, icon: Icon, description }) => (
          <label key={option} className="relative cursor-pointer">
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              aria-invalid={invalid || undefined}
              className="peer sr-only"
            />
            <div className="flex h-full flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white p-5 text-center transition-colors hover:bg-slate-50 peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50">
              <div className={`flex h-12 w-12 items-center justify-center rounded-xl transition-colors ${value === option ? 'bg-violet-100 text-primary-soft-foreground' : 'bg-slate-100 text-slate-600'}`}>
                <Icon className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <p className="font-semibold text-slate-900">{label}</p>
                <p className="mt-1 text-sm text-slate-600">{description}</p>
              </div>
            </div>
            <span
              aria-hidden="true"
              className={`absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full border ${value === option ? 'border-primary bg-primary' : 'border-slate-300 bg-white'}`}
            >
              {value === option && <span className="h-2 w-2 rounded-full bg-white" />}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
