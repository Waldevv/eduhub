import { toast } from 'react-toastify';
import { ToastContent } from '@/components/feedback/ToastContent';
import { feedbackPalette, type FeedbackType } from '@/lib/feedback-palette';

type Description = React.ReactNode | string[];

interface NotifyOptions {
  /** o mesmo id não empilha: enquanto um toast com ele estiver na tela, outro igual é ignorado */
  id?: string;
}

function show(type: FeedbackType, title: string, description?: Description, options: NotifyOptions = {}) {
  // sem id explícito, repetir o mesmo aviso (ex.: clique duplo) não gera dois toasts
  const fallbackId = typeof description === 'string' ? `${type}:${title}:${description}` : `${type}:${title}`;
  return toast(<ToastContent type={type} title={title} description={description} />, {
    toastId: options.id ?? fallbackId,
    // erro e aviso interrompem o leitor de tela; sucesso e informação esperam a vez
    role: feedbackPalette[type].role,
    // barra de tempo na cor do tipo (encolhe da direita para a esquerda enquanto o toast está na tela)
    progressClassName: feedbackPalette[type].bar,
    // sem o estilo padrão do tipo: a cor vem do conteúdo
    type: 'default',
    icon: false,
    closeButton: false,
  });
}

/**
 * Avisos passageiros: o resultado de uma ação ou um evento ("Aula publicada", "Não foi possível salvar").
 * Para estados que continuam valendo (pré-visualização, "conecte seu Discord") e erros de campo, use o próprio lugar na tela.
 */
export const notify = {
  success: (title: string, description?: Description, options?: NotifyOptions) => show('success', title, description, options),
  error: (title: string, description?: Description, options?: NotifyOptions) => show('error', title, description, options),
  warning: (title: string, description?: Description, options?: NotifyOptions) => show('warning', title, description, options),
  info: (title: string, description?: Description, options?: NotifyOptions) => show('info', title, description, options),
};

/** Mensagem legível de um erro qualquer, com texto de reserva. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
