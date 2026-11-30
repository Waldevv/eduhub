/**
 * Paleta única de feedback do EduHub: quatro tipos, cada um com fundo suave, borda, textos e ícone.
 * Toasts e (aos poucos) os avisos dentro das páginas usam as mesmas classes, para parecerem da mesma família.
 * O roxo não entra aqui: é cor de marca e de ação, não de resultado.
 *
 * As classes aparecem escritas por inteiro porque o Tailwind só gera o que encontra no código.
 */
export type FeedbackType = 'success' | 'error' | 'warning' | 'info';

export interface FeedbackStyle {
  /** fundo + borda do contêiner */
  surface: string;
  /** título */
  title: string;
  /** descrição */
  body: string;
  /** ícone */
  icon: string;
  /** barra de tempo do toast (mais forte que o fundo, para ler como "tempo acabando"); `bg-none` tira o gradiente arco-íris padrão da biblioteca */
  bar: string;
  /** como um leitor de tela deve tratar: erro e aviso interrompem; sucesso e informação esperam a vez */
  role: 'status' | 'alert';
}

export const feedbackPalette: Record<FeedbackType, FeedbackStyle> = {
  success: {
    surface: 'border-green-200 bg-success-soft',
    title: 'text-green-900',
    body: 'text-green-800',
    icon: 'text-success',
    bar: 'bg-none! bg-green-600! h-1!',
    role: 'status',
  },
  error: {
    surface: 'border-red-200 bg-destructive-soft',
    title: 'text-red-900',
    body: 'text-red-800',
    icon: 'text-destructive',
    bar: 'bg-none! bg-red-600! h-1!',
    role: 'alert',
  },
  warning: {
    surface: 'border-amber-200 bg-warning-soft',
    title: 'text-amber-900',
    body: 'text-amber-800',
    icon: 'text-amber-600',
    bar: 'bg-none! bg-amber-500! h-1!',
    role: 'alert',
  },
  info: {
    surface: 'border-blue-200 bg-info-soft',
    title: 'text-blue-900',
    body: 'text-blue-800',
    icon: 'text-info',
    bar: 'bg-none! bg-blue-600! h-1!',
    role: 'status',
  },
};
