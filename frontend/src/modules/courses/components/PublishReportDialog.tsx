'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HIDE, MASK_LAG, SHOW, WAVE_W, WaveBand, easeInOut, setMask } from '@/components/feedback/wave';
import type { PublishLessonResult, PublishedChannel } from '@/lib/api';

type Phase = 'check' | 'sweep' | 'content';

/** Quanto o check fica na tela antes da onda, e quanto a onda leva para atravessar o modal. */
const CHECK_MS = 1500;
const SWEEP_MS = 1100;

const kindLabel: Record<PublishedChannel['kind'], [string, string]> = {
  interaction: ['canal de interação', 'canais de interação'],
  guided_stage: ['chamada de revisão guiada', 'chamadas de revisão guiada'],
  announcement: ['canal de avisos', 'canais de avisos'],
};

const failureLabel: Record<PublishedChannel['kind'], string> = {
  interaction: 'Canal de interação',
  guided_stage: 'Chamada da revisão guiada',
  announcement: 'Canal de avisos',
};

/** Resume o que foi publicado: "1 canal de interação e 2 canais de avisos" e quantos já existiam. */
function summarize(channels: PublishedChannel[]): { created: string | null; reused: number } {
  const created = new Map<PublishedChannel['kind'], number>();
  let reused = 0;
  for (const channel of channels) {
    if (channel.status === 'created') created.set(channel.kind, (created.get(channel.kind) ?? 0) + 1);
    else reused++;
  }
  const parts = [...created.entries()].map(([kind, n]) => `${n} ${kindLabel[kind][n === 1 ? 0 : 1]}`);
  const text = parts.length <= 1 ? parts[0] ?? null : `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
  return { created: text, reused };
}

function Body({
  lessonTitle,
  result,
  retrying,
  serverUrl,
  onRetry,
}: {
  lessonTitle: string;
  result: PublishLessonResult;
  retrying: boolean;
  serverUrl: string | null;
  onRetry: () => void;
}) {
  const failed = result.failures.length > 0;
  // com pendências não há o que comemorar: vai direto ao conteúdo
  const [phase, setPhase] = useState<Phase>(failed ? 'content' : 'check');

  const stageRef = useRef<HTMLDivElement>(null);
  const checkRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const rafId = useRef<number | null>(null);

  useEffect(() => {
    cancelled.current = false;
    const wait = (ms: number) => new Promise<void>((resolve) => { timers.current.push(setTimeout(resolve, ms)); });

    // passa a onda uma vez: o check sai e o conteúdo entra. O fim não depende dos quadros de animação (há um temporizador)
    const sweep = () => new Promise<void>((resolve) => {
      const stage = stageRef.current;
      const wave = waveRef.current;
      if (!stage || !wave) { resolve(); return; }
      const end = stage.clientWidth + WAVE_W + 20;
      const start = performance.now();
      let done = false;

      const apply = (t: number) => {
        const edge = easeInOut(t) * end;
        const cut = edge - MASK_LAG;
        wave.style.transform = `translateX(${edge - WAVE_W}px)`;
        setMask(checkRef.current, `linear-gradient(to right, transparent ${cut}px, #000 ${cut}px)`);
        setMask(contentRef.current, `linear-gradient(to right, #000 ${cut}px, transparent ${cut}px)`);
      };
      const finish = () => {
        if (done) return;
        done = true;
        if (rafId.current !== null) cancelAnimationFrame(rafId.current);
        wave.style.opacity = '0';
        setMask(checkRef.current, HIDE);
        setMask(contentRef.current, SHOW);
        resolve();
      };
      const frame = (now: number) => {
        if (done) return;
        if (cancelled.current) { finish(); return; }
        const t = Math.min(1, (now - start) / SWEEP_MS);
        apply(t);
        if (t < 1) rafId.current = requestAnimationFrame(frame); else finish();
      };

      wave.style.opacity = '1';
      apply(0);
      timers.current.push(setTimeout(finish, SWEEP_MS + 250));
      rafId.current = requestAnimationFrame(frame);
    });

    const run = async () => {
      if (failed) { setMask(contentRef.current, SHOW); return; }
      setMask(contentRef.current, HIDE);
      await wait(CHECK_MS);
      if (cancelled.current) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setMask(checkRef.current, HIDE);
        setMask(contentRef.current, SHOW);
      } else {
        setPhase('sweep');
        await sweep();
      }
      if (!cancelled.current) setPhase('content');
    };
    void run();

    return () => {
      cancelled.current = true;
      timers.current.forEach(clearTimeout);
      if (rafId.current !== null) cancelAnimationFrame(rafId.current);
    };
    // roda uma vez por abertura do modal; refazer a publicação não repete a animação
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { created, reused } = summarize(result.channels);
  const summary = created
    ? `Os canais da aula "${lessonTitle}" foram criados no Discord: ${created}.${reused > 0 ? ` ${reused === 1 ? '1 já existia e foi reaproveitado' : `${reused} já existiam e foram reaproveitados`}.` : ''}`
    : `Os canais da aula "${lessonTitle}" já estavam prontos no Discord.`;

  return (
    <>
      <div ref={stageRef} className="relative -m-6 grid overflow-hidden p-6">
        <div
          ref={checkRef}
          aria-hidden="true"
          inert={phase !== 'check'}
          className="col-start-1 row-start-1 flex flex-col items-center justify-center gap-3"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/modais/check_publicacao.gif" alt="" width={518} height={512} className="h-auto w-full max-w-[200px] select-none" draggable={false} />
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
        </div>

        <div
          ref={contentRef}
          className={`col-start-1 row-start-1 flex flex-col items-center gap-4 text-center ${phase === 'check' ? 'invisible' : ''}`}
        >
          <DialogHeader className="items-center gap-2 text-center sm:text-center">
            <DialogTitle>{failed ? 'Aula publicada, com pendências no Discord' : 'Aula publicada no Discord'}</DialogTitle>
            {!failed && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/modais/publicado_discord.gif" alt="" width={768} height={512} className="mx-auto h-auto w-full max-w-[260px] select-none" draggable={false} />
            )}
            <DialogDescription className="text-center">
              {failed
                ? `A aula "${lessonTitle}" foi publicada, mas alguns canais do Discord não foram criados. O que deu certo foi mantido; tentar de novo cria só o que faltou.`
                : summary}
            </DialogDescription>
          </DialogHeader>

          {failed && (
            <ul role="status" className="max-h-56 w-full space-y-2 overflow-y-auto text-left text-sm">
              {result.failures.map((failure) => (
                <li key={`f-${failure.kind}-${failure.label}`} className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>{failure.label}</strong>
                    <span className="block text-xs text-red-800">{failureLabel[failure.kind]} · {failure.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {serverUrl && (
            <a
              href={serverUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              Ver as publicações no servidor<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}

          {failed && (
            <DialogFooter className="w-full sm:justify-center">
              <Button variant="outline" onClick={onRetry} disabled={retrying}>
                {retrying ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                {retrying ? 'Tentando...' : 'Tentar de novo'}
              </Button>
            </DialogFooter>
          )}
        </div>

        <div
          ref={waveRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 opacity-0 will-change-transform"
          style={{ width: WAVE_W, transform: `translateX(${-WAVE_W}px)` }}
        >
          <WaveBand />
        </div>
      </div>
      <p role="status" className="sr-only">{phase === 'content' ? (failed ? 'Aula publicada com pendências no Discord.' : summary) : ''}</p>
    </>
  );
}

/**
 * Resultado da publicação da aula no Discord. Sem pendências: mostra o check, uma onda leva para o resumo.
 * Com pendências: vai direto ao conteúdo, com a opção de tentar de novo o que falhou.
 */
export function PublishReportDialog({
  lessonTitle,
  result,
  retrying,
  serverUrl = null,
  onRetry,
  onClose,
}: {
  lessonTitle: string;
  result: PublishLessonResult | null;
  retrying: boolean;
  /** link do servidor no Discord, para o professor ver as publicações */
  serverUrl?: string | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!result} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="max-w-md overflow-hidden focus:outline-none"
        // sem isto o foco inicial cai no X de fechar e ele aparece contornado; o foco fica no próprio modal
        onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus({ preventScroll: true }); }}
      >
        {result && (
          <Body lessonTitle={lessonTitle} result={result} retrying={retrying} serverUrl={serverUrl} onRetry={onRetry} />
        )}
      </DialogContent>
    </Dialog>
  );
}
