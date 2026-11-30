'use client';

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
import type { ProgressConflict } from '@/lib/lesson-flow-store';

import { ModalIllustration } from '@/components/feedback/ModalIllustration';
/** Pede confirmação antes de remover blocos em que estudantes já têm progresso. */
export function ProgressLossDialog({
  conflict,
  onConfirm,
  onCancel,
}: {
  conflict: ProgressConflict | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <AlertDialog open={!!conflict} onOpenChange={(open) => { if (!open) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remover blocos com progresso?</AlertDialogTitle>
          <ModalIllustration name="removerBlocos" />
          <AlertDialogDescription>
            {conflict?.students} estudante{conflict?.students === 1 ? '' : 's'} já tem progresso nos blocos que você removeu.
            Ao salvar, esse progresso será apagado e não poderá ser recuperado.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {conflict && conflict.blocks.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {conflict.blocks.map((block) => (
              <li key={block.id}>
                {block.title || 'Bloco sem título'}: {block.students} estudante{block.students === 1 ? '' : 's'}
              </li>
            ))}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar e revisar</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 text-white hover:bg-red-700">Remover e salvar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
