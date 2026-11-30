// Peças da animação de onda (faixa roxa que varre a tela da esquerda para a direita), usadas pelo banner de matrícula
// e pelo modal de publicação no Discord.

/** Largura da faixa da onda, em px. */
export const WAVE_W = 200;
/** A borda do recorte fica atrás da frente da onda, escondida dentro da faixa opaca. */
export const MASK_LAG = 60;

/** Estados fixos do recorte: camada inteira ou totalmente escondida. */
export const SHOW = 'linear-gradient(#000, #000)';
export const HIDE = 'linear-gradient(transparent, transparent)';

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Faixa da onda: duas camadas, uma clara atrás e uma roxa na frente, com a borda direita ondulada e uma "cauda" que some. */
export function WaveBand() {
  return (
    <svg width={WAVE_W} height="100%" viewBox={`0 0 ${WAVE_W} 100`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="wave-front" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#7c3aed" stopOpacity="0" />
          <stop offset="0.45" stopColor="#7c3aed" stopOpacity="0.95" />
          <stop offset="1" stopColor="#6d28d9" stopOpacity="1" />
        </linearGradient>
        <linearGradient id="wave-back" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#c4b5fd" stopOpacity="0" />
          <stop offset="0.5" stopColor="#c4b5fd" stopOpacity="0.9" />
          <stop offset="1" stopColor="#a78bfa" stopOpacity="1" />
        </linearGradient>
      </defs>
      {/* camada de trás: borda um pouco mais à frente */}
      <path
        d={`M0 0 H190 C204 10 176 22 190 34 S204 58 190 70 S176 88 190 100 H0 Z`}
        fill="url(#wave-back)"
      />
      {/* camada da frente: borda defasada */}
      <path
        d={`M0 0 H168 C182 12 154 26 168 38 S182 62 168 74 S154 90 168 100 H0 Z`}
        fill="url(#wave-front)"
      />
    </svg>
  );
}

export function setMask(el: HTMLElement | null, value: string | null) {
  if (!el) return;
  if (value === null) {
    el.style.removeProperty('mask-image');
    el.style.removeProperty('-webkit-mask-image');
  } else {
    el.style.setProperty('mask-image', value);
    el.style.setProperty('-webkit-mask-image', value);
  }
}
