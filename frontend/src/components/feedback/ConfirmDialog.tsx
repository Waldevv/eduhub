'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ModalIllustration } from '@/components/feedback/ModalIllustration';
import type { ModalImageKey } from '@/lib/modal-images';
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

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  /** texto do botão que confirma (padrão: "Confirmar") */
  confirmLabel?: string;
  /** ação que apaga ou desfaz algo: o botão fica vermelho */
  destructive?: boolean;
  /** ilustração entre o título e o texto (ver `lib/modal-images.ts`) */
  image?: ModalImageKey;
  /** segundos que o botão de confirmar fica travado, com contagem regressiva, depois que o diálogo abre (ações destrutivas) */
  confirmDelaySeconds?: number;
  /** roda ao confirmar; o diálogo fecha quando ela termina e se mantém aberto, sem fechar, se ela lançar erro */
  onConfirm: () => void | Promise<void>;
}

/** Confirmação padrão, no lugar do `window.confirm` do navegador. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirmar',
  destructive = false,
  image,
  confirmDelaySeconds = 0,
  onConfirm,
}: ConfirmDialogProps) {
  const [working, setWorking] = useState(false);
  const [remaining, setRemaining] = useState(confirmDelaySeconds);

  // a contagem recomeça toda vez que o diálogo abre
  useEffect(() => {
    if (!open) return;
    setRemaining(confirmDelaySeconds);
    if (confirmDelaySeconds <= 0) return;
    const timer = setInterval(() => {
      setRemaining((value) => {
        if (value <= 1) { clearInterval(timer); return 0; }
        return value - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [open, confirmDelaySeconds]);

  const handleConfirm = async () => {
    setWorking(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // quem chamou já mostra o erro (toast); o diálogo continua aberto para tentar de novo ou cancelar
    } finally {
      setWorking(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!working) onOpenChange(next); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {image && <ModalIllustration name={image} />}
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => { event.preventDefault(); void handleConfirm(); }}
            disabled={working || remaining > 0}
            className={destructive ? 'bg-red-600 hover:bg-red-700 focus:ring-red-600' : undefined}
          >
            {working && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {remaining > 0 ? `${confirmLabel} (${remaining})` : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
