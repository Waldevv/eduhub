import { CircleCheckBig, CircleX, Info, TriangleAlert } from 'lucide-react';
import { feedbackPalette, type FeedbackType } from '@/lib/feedback-palette';

const icons = {
  success: CircleCheckBig,
  error: CircleX,
  warning: TriangleAlert,
  info: Info,
} as const;

export interface ToastContentProps {
  type: FeedbackType;
  title: string;
  /** texto, lista de mensagens (vira tópicos) ou qualquer conteúdo */
  description?: React.ReactNode | string[];
}

/** Conteúdo de um toast: ícone, título e descrição, nas cores do tipo. O título e o ícone garantem que a cor não é o único sinal. */
export function ToastContent({ type, title, description }: ToastContentProps) {
  const style = feedbackPalette[type];
  const Icon = icons[type];

  const messages = Array.isArray(description)
    ? description.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
    : null;

  return (
    <div className={`flex w-full items-center gap-3 rounded-md border p-4 text-sm ${style.surface}`}>
      <Icon className={`h-5 w-5 flex-shrink-0 ${style.icon}`} aria-hidden="true" />
      <div className="min-w-0">
        <p className={`font-semibold ${style.title}`}>{title}</p>
        {messages ? (
          messages.length > 1 ? (
            <ul className={`mt-1.5 list-disc space-y-1 pl-5 ${style.body}`}>
              {messages.map((message, index) => <li key={`${message}-${index}`}>{message}</li>)}
            </ul>
          ) : messages.length === 1 ? (
            <p className={`mt-1.5 ${style.body}`}>{messages[0]}</p>
          ) : null
        ) : description ? (
          <div className={`mt-1.5 ${style.body}`}>{description}</div>
        ) : null}
      </div>
    </div>
  );
}
