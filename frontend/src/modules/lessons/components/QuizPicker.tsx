'use client';

import { useState } from "react";
import { ExternalLink, Plus, RefreshCw } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { quizzesApi, type Quiz } from "@/lib/api";
import { CreateQuizModal } from "@/modules/quiz-library/components/CreateQuizModal";

interface QuizPickerProps {
  quizzes: Quiz[];
  value?: string;
  onChange: (quizId: string) => void;
  /** Recarrega a lista de quizzes do professor. */
  onReload: () => Promise<void> | void;
}

/**
 * Escolha de quiz dentro da configuração do bloco, com atalho para criar um quiz novo
 * sem sair da montagem da aula. As perguntas são adicionadas no editor do quiz, em outra aba.
 */
export function QuizPicker({ quizzes, value, onChange, onReload }: QuizPickerProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [reloading, setReloading] = useState(false);
  const selected = quizzes.find((q) => q.id === value);

  const handleCreate = async (data: { title: string; description?: string }) => {
    const quiz = await quizzesApi.create(data);
    await onReload();
    onChange(quiz.id);
    setCreateOpen(false);
  };

  const handleReload = async () => {
    setReloading(true);
    try { await onReload(); } finally { setReloading(false); }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor="qp-1">Selecionar Quiz</Label>
      <Select value={value || ''} onValueChange={onChange}>
        <SelectTrigger id="qp-1">
          <SelectValue placeholder={quizzes.length === 0 ? 'Nenhum quiz ainda — crie um abaixo' : 'Escolha um quiz'} />
        </SelectTrigger>
        <SelectContent>
          {quizzes.map((q) => (
            <SelectItem key={q.id} value={q.id}>
              {q.title} ({q._count?.questions ?? 0} questões)
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          <Plus className="h-3 w-3" />Criar novo quiz
        </button>
        {selected && (
          <a href={`/quiz-library/${selected.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            <ExternalLink className="h-3 w-3" />Adicionar ou editar perguntas
          </a>
        )}
        <button type="button" onClick={handleReload} disabled={reloading} className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-700">
          <RefreshCw className={`h-3 w-3 ${reloading ? 'animate-spin' : ''}`} />Atualizar lista
        </button>
      </div>

      {selected && (selected._count?.questions ?? 0) === 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Este quiz ainda não tem perguntas. Adicione-as na outra aba e volte aqui: a lista atualiza sozinha.
        </p>
      )}

      <CreateQuizModal isOpen={createOpen} onClose={() => setCreateOpen(false)} onSave={handleCreate} />
    </div>
  );
}
