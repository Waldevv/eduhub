'use client';

import { useEffect } from 'react';
import { notify } from '@/lib/notify';

const MESSAGES: Record<string, () => void> = {
  linked: () => notify.success('Discord conectado', 'Sua conta do Discord foi vinculada ao EduHub.'),
  conflict: () => notify.error('Conta do Discord já vinculada', 'Esta conta já está vinculada a outro usuário do EduHub.'),
  cancelled: () => notify.info('Conexão cancelada', 'Você cancelou a conexão com o Discord.'),
  error: () => notify.error('Não foi possível conectar o Discord', 'Tente novamente.'),
};

/** Mostra o resultado do vínculo do Discord (?discord=...) como toast e limpa o parâmetro da URL. */
export function DiscordLinkFeedback() {
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('discord');
    if (!result || !MESSAGES[result]) return;
    MESSAGES[result]();
    url.searchParams.delete('discord');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, []);

  return null;
}
