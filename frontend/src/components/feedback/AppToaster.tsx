'use client';

import { Slide, ToastContainer } from 'react-toastify';

/**
 * Contêiner único dos toasts, montado no layout raiz (vale para professor e estudante).
 * Todos somem em 5 segundos, com uma barra de tempo que encolhe; a contagem (e a barra) para com o mouse ou o foco em cima.
 * O conteúdo traz a própria cor (ver `ToastContent`), então o contêiner do toast fica sem estilo.
 */
export function AppToaster() {
  return (
    <ToastContainer
      position="top-right"
      autoClose={5000}
      limit={3}
      newestOnTop
      closeOnClick
      pauseOnHover
      pauseOnFocusLoss
      theme="light"
      transition={Slide}
      toastClassName="relative! flex! min-h-10! cursor-pointer! overflow-hidden! rounded-md! bg-transparent! p-0! shadow-lg!"
      className="w-[min(24rem,calc(100vw-2rem))]!"
    />
  );
}
