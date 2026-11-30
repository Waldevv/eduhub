/**
 * Publicação de aula em segundo plano: a rota responde na hora e a tela consulta o andamento.
 * Isso evita que uma publicação longa (muitos canais) estoure o tempo limite de proxy/navegador.
 * O estado fica na memória do processo, o mesmo lugar onde já ficava a trava de "uma publicação por aula".
 */

export interface PublishOutcome {
  httpStatus: number;
  body: unknown;
}

export interface PublishJob {
  status: 'running' | 'done';
  startedAt: number;
  finishedAt?: number;
  httpStatus?: number;
  body?: unknown;
}

const KEEP_FINISHED_MS = 10 * 60 * 1000;
const jobs = new Map<string, PublishJob>();

function prune(now: number) {
  for (const [id, job] of jobs) {
    if (job.status === 'done' && job.finishedAt && now - job.finishedAt > KEEP_FINISHED_MS) jobs.delete(id);
  }
}

export function getPublishJob(unitId: string, now = Date.now()): PublishJob | null {
  prune(now);
  return jobs.get(unitId) ?? null;
}

/** Inicia a publicação. Devolve false se já há uma em andamento para a aula. */
export function startPublishJob(unitId: string, run: () => Promise<PublishOutcome>): boolean {
  if (jobs.get(unitId)?.status === 'running') return false;
  const job: PublishJob = { status: 'running', startedAt: Date.now() };
  jobs.set(unitId, job);
  run()
    .then((outcome) => { job.httpStatus = outcome.httpStatus; job.body = outcome.body; })
    .catch((err: any) => { job.httpStatus = 500; job.body = { error: err?.message ?? 'Failed to publish lesson channels' }; })
    .finally(() => { job.status = 'done'; job.finishedAt = Date.now(); });
  return true;
}

/** Só para testes. */
export function clearPublishJobs() {
  jobs.clear();
}
