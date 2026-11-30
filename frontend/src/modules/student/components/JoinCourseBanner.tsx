'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Loader2, Plus } from 'lucide-react';
import { coursesApi } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HIDE, MASK_LAG, SHOW, WAVE_W, WaveBand, easeInOut, setMask } from '@/components/feedback/wave';

type Phase = 'idle' | 'sweep-in' | 'success' | 'sweep-out';

const SWEEP_MS = 1100;
const HOLD_MS = 2800;

/**
 * "Entrar em um curso" com animação de matrícula: ao entrar com o código, uma onda passa da esquerda para a direita
 * apagando o conteúdo e revelando a imagem de matrícula efetuada com a mensagem; depois outra onda traz o conteúdo de volta.
 */
export function JoinCourseBanner({ onJoined }: { onJoined: () => void }) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');

  const stageRef = useRef<HTMLDivElement>(null);
  const originalRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const rafId = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      if (rafId.current !== null) cancelAnimationFrame(rafId.current);
      if (timer.current) clearTimeout(timer.current);
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    };
  }, []);

  const wait = (ms: number) => new Promise<void>((resolve) => { timer.current = setTimeout(resolve, ms); });

  /**
   * Passa a onda uma vez. `entering`: a onda leva o conteúdo original embora e traz o sucesso; falso faz o contrário.
   * O fim não depende dos quadros de animação: se o navegador os pausar (aba em segundo plano), um temporizador conclui.
   */
  const sweep = (entering: boolean) => new Promise<void>((resolve) => {
    const stage = stageRef.current;
    const wave = waveRef.current;
    if (!stage || !wave) { resolve(); return; }
    const width = stage.clientWidth;
    const end = width + WAVE_W + 20;
    const start = performance.now();
    let done = false;

    const apply = (t: number) => {
      const edge = easeInOut(t) * end;
      const cut = edge - MASK_LAG;
      wave.style.transform = `translateX(${edge - WAVE_W}px)`;
      // à esquerda da onda: o que acabou de passar; à direita: o que ainda não foi alcançado
      const passed = `linear-gradient(to right, #000 ${cut}px, transparent ${cut}px)`;
      const ahead = `linear-gradient(to right, transparent ${cut}px, #000 ${cut}px)`;
      setMask(originalRef.current, entering ? ahead : passed);
      setMask(successRef.current, entering ? passed : ahead);
    };

    const finish = () => {
      if (done) return;
      done = true;
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
      if (rafId.current !== null) cancelAnimationFrame(rafId.current);
      wave.style.opacity = '0';
      // estado final gravado de forma explícita e permanente: a camada que saiu continua escondida pelo recorte,
      // sem depender de o React trocar classes ou limpar estilos no momento certo (era isso que fazia piscar)
      setMask(originalRef.current, entering ? HIDE : SHOW);
      setMask(successRef.current, entering ? SHOW : HIDE);
      resolve();
    };

    const frame = (now: number) => {
      if (done) return;
      if (cancelled.current) { finish(); return; }
      const t = Math.min(1, (now - start) / SWEEP_MS);
      apply(t);
      if (t < 1) rafId.current = requestAnimationFrame(frame); else finish();
    };

    // estado inicial já na primeira pintura (evita um instante com as duas camadas sobrepostas)
    wave.style.opacity = '1';
    apply(0);
    fallbackTimer.current = setTimeout(finish, SWEEP_MS + 250);
    rafId.current = requestAnimationFrame(frame);
  });

  // de volta ao normal o recorte "mostrar tudo" do original equivale a nenhum recorte; o do sucesso fica escondendo
  useLayoutEffect(() => {
    if (phase === 'idle') setMask(originalRef.current, null);
  }, [phase]);

  const playEnrollment = async () => {
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      // sem movimento: só troca o conteúdo
      setMask(originalRef.current, HIDE);
      setMask(successRef.current, SHOW);
      setPhase('success');
      await wait(HOLD_MS);
      if (cancelled.current) return;
      setMask(originalRef.current, SHOW);
      setMask(successRef.current, HIDE);
    } else {
      setPhase('sweep-in');
      await sweep(true);
      if (cancelled.current) return;
      setPhase('success');
      await wait(HOLD_MS);
      if (cancelled.current) return;
      setPhase('sweep-out');
      await sweep(false);
    }
    if (cancelled.current) return;
    setPhase('idle');
  };

  const handleJoin = async () => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed || loading || phase !== 'idle') return;
    setLoading(true);
    setError(null);
    try {
      await coursesApi.joinByCode(trimmed);
      setCode('');
      setLoading(false);
      // a lista de cursos atualiza já, sem esperar a animação terminar
      onJoined();
      void playEnrollment();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro ao entrar no curso';
      setError(msg === 'Already enrolled' ? 'Você já está matriculado neste curso.' : msg);
      setLoading(false);
    }
  };

  // o conteúdo original nunca é escondido por classe: só pelo recorte (ver `finish`). A camada de sucesso começa
  // escondida por classe, mas o recorte já a esconde antes de a classe sair (ver `sweep`).
  const successHidden = phase === 'idle';

  return (
    <Card className="mb-8 overflow-hidden border-slate-200/80 py-0 shadow-none">
      <div ref={stageRef} className="relative grid min-h-[200px]">
        <div
          ref={originalRef}
          inert={phase !== 'idle'}
          className={`col-start-1 row-start-1 flex flex-col items-center gap-6 p-6 md:flex-row md:justify-between md:py-5 md:pl-8 md:pr-4 `}
        >
          <div className="w-full md:max-w-md">
            <h2 className="text-xl font-semibold text-zinc-900">Entrar em um curso</h2>
            <p className="mt-1 text-sm text-zinc-600">Insira o código de convite fornecido pelo seu professor.</p>

            <div className="mt-4 flex gap-2">
              <Input aria-label="Código de convite"
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                onKeyDown={e => e.key === 'Enter' && handleJoin()}
                placeholder="Ex: AB1C23"
                maxLength={8}
                className="h-11 font-mono tracking-widest uppercase"
              />
              <Button
                onClick={handleJoin}
                disabled={loading || !code.trim()}
                className="h-11 flex-shrink-0 px-5"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Entrar
              </Button>
            </div>
            <div aria-live="polite" className="min-h-5">
              {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
            </div>
          </div>

          {/* ilustração decorativa: some no celular para não ocupar a tela */}
          <Image
            src="/convite.png"
            alt=""
            aria-hidden="true"
            width={1086}
            height={362}
            className="hidden h-auto w-full max-w-[420px] select-none md:block"
            priority
          />
        </div>

        <div
          ref={successRef}
          aria-hidden="true"
          className={`col-start-1 row-start-1 flex flex-col items-center justify-center px-6 py-4 text-center ${successHidden ? 'invisible' : ''}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/matricula_efetuada.gif" alt="" width={887} height={443} className="h-auto w-full max-w-[200px] select-none" draggable={false} />
          <p className="mt-1 text-lg font-semibold text-zinc-900">Matrícula efetuada!</p>
          <p className="text-sm text-zinc-600">O curso já está na sua lista.</p>
        </div>

        <div
          ref={waveRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 opacity-0 will-change-transform"
          style={{ width: WAVE_W, transform: `translateX(${-WAVE_W}px)` }}
        >
          <WaveBand />
        </div>

        {/* anúncio para leitor de tela (a camada visual é decorativa) */}
        <p role="status" className="sr-only">{phase === 'success' ? 'Matrícula efetuada com sucesso. O curso já está na sua lista.' : ''}</p>
      </div>
    </Card>
  );
}
