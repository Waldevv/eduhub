'use client';

import { useEffect, useState } from 'react';
import { Link2, Server, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/contexts/AuthContext';
import { discordApi } from '@/lib/api';
import { startDiscordLink } from '@/lib/discord-link';
import { LinkDiscordServerModal } from '@/modules/courses/components/LinkDiscordServerModal';

import { notify } from '@/lib/notify';
interface Props {
  open: boolean;
  courseId: string;
  /** Chave usada para retomar a ação depois que o professor volta do Discord */
  resumeKey?: string;
  /** Chamado antes de sair para autorizar o Discord (ex.: guardar o que está sendo editado). */
  onBeforeConnect?: () => void;
  onReady: () => void;
  onClose: () => void;
}

/**
 * Garante que o professor tenha a conta do Discord conectada e um servidor vinculado ao curso
 * antes de usar recursos que dependem do Discord (bloco de interação, revisão guiada).
 * Se tudo já estiver pronto, chama `onReady` direto.
 */
export function DiscordRequirementDialog({ open, courseId, resumeKey, onBeforeConnect, onReady, onClose }: Props) {
  const { user, loading: authLoading } = useAuth();
  const [serverLinked, setServerLinked] = useState<boolean | 'loading'>('loading');
  const [linkOpen, setLinkOpen] = useState(false);
  const [starting, setStarting] = useState(false);

  const checkServer = () => {
    setServerLinked('loading');
    discordApi.getServer(courseId)
      .then(() => setServerLinked(true))
      .catch(() => setServerLinked(false));
  };

  useEffect(() => {
    if (open && !authLoading) checkServer();
  }, [open, authLoading, courseId]);

  const ready = !!user?.discord_id && serverLinked === true;
  useEffect(() => {
    if (open && ready) onReady();
  }, [open, ready]);

  const handleConnect = async () => {
    setStarting(true);
    try {
      if (resumeKey) sessionStorage.setItem(resumeKey, '1');
      onBeforeConnect?.();
      await startDiscordLink(window.location.pathname);
    } catch {
      setStarting(false);
      notify.error('Não foi possível conectar o Discord', 'Tente novamente em instantes.');
    }
  };

  if (!open || ready) return null;

  const checking = authLoading || serverLinked === 'loading';
  const needsAccount = !user?.discord_id;

  return (
    <>
      <Dialog open={open && !linkOpen} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Este bloco usa o Discord</DialogTitle>
            <DialogDescription>
              Este tipo de bloco cria canais ou chamadas no Discord. Para usá-lo, falta concluir
              {needsAccount ? ' a conexão da sua conta e ' : ' '}
              a vinculação de um servidor ao curso.
            </DialogDescription>
          </DialogHeader>

          {checking ? (
            <p className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Verificando...
            </p>
          ) : (
            <div className="space-y-3 py-2">
              <div className={`flex items-start gap-3 rounded-lg border p-3 ${needsAccount ? 'border-amber-200 bg-amber-50' : 'border-green-200 bg-green-50'}`}>
                <Link2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="flex-1 text-sm">
                  <p className="font-medium">1. Conectar sua conta do Discord</p>
                  <p className="text-xs opacity-80">{needsAccount ? 'Necessário para listar e vincular seus servidores.' : 'Conta conectada.'}</p>
                </div>
                {needsAccount && (
                  <Button size="sm" onClick={handleConnect} disabled={starting}>
                    {starting ? 'Abrindo...' : 'Conectar'}
                  </Button>
                )}
              </div>

              <div className={`flex items-start gap-3 rounded-lg border p-3 ${needsAccount ? 'border-slate-200 bg-slate-50 opacity-60' : 'border-amber-200 bg-amber-50'}`}>
                <Server className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="flex-1 text-sm">
                  <p className="font-medium">2. Vincular um servidor ao curso</p>
                  <p className="text-xs opacity-80">O bot do EduHub precisa estar no servidor.</p>
                </div>
                <Button size="sm" disabled={needsAccount} onClick={() => setLinkOpen(true)}>
                  Vincular
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {linkOpen && (
        <LinkDiscordServerModal
          courseId={courseId}
          onLinked={() => { setLinkOpen(false); checkServer(); }}
          onClose={() => setLinkOpen(false)}
        />
      )}
    </>
  );
}
