/** Publicação em segundo plano: trava por aula, resultado guardado, falha inesperada e limpeza. */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearPublishJobs, getPublishJob, startPublishJob } from '../src/lib/publish-jobs';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('publicação em segundo plano', () => {
  beforeEach(() => clearPublishJobs());

  it('começa em andamento e guarda o resultado quando termina', async () => {
    let finish!: (v: { httpStatus: number; body: unknown }) => void;
    assert.equal(startPublishJob('u1', () => new Promise((resolve) => { finish = resolve; })), true);
    assert.equal(getPublishJob('u1')?.status, 'running');

    finish({ httpStatus: 200, body: { ok: true, created: 2 } });
    await tick();
    const job = getPublishJob('u1')!;
    assert.equal(job.status, 'done');
    assert.equal(job.httpStatus, 200);
    assert.deepEqual(job.body, { ok: true, created: 2 });
  });

  it('não deixa publicar a mesma aula duas vezes ao mesmo tempo, mas aulas diferentes podem', async () => {
    let finish!: (v: { httpStatus: number; body: unknown }) => void;
    assert.equal(startPublishJob('u1', () => new Promise((resolve) => { finish = resolve; })), true);
    assert.equal(startPublishJob('u1', async () => ({ httpStatus: 200, body: {} })), false);
    assert.equal(startPublishJob('u2', async () => ({ httpStatus: 200, body: {} })), true);

    finish({ httpStatus: 200, body: {} });
    await tick();
    assert.equal(startPublishJob('u1', async () => ({ httpStatus: 200, body: {} })), true); // depois de terminar, pode de novo
  });

  it('falha inesperada vira resultado 500, sem derrubar nada', async () => {
    startPublishJob('u1', async () => { throw new Error('Discord caiu'); });
    await tick();
    const job = getPublishJob('u1')!;
    assert.equal(job.status, 'done');
    assert.equal(job.httpStatus, 500);
    assert.deepEqual(job.body, { error: 'Discord caiu' });
  });

  it('resultado antigo é esquecido depois de 10 minutos, o em andamento nunca', async () => {
    startPublishJob('u1', async () => ({ httpStatus: 200, body: {} }));
    let hold!: (v: { httpStatus: number; body: unknown }) => void;
    startPublishJob('u2', () => new Promise((resolve) => { hold = resolve; }));
    await tick();
    const later = Date.now() + 11 * 60 * 1000;
    assert.equal(getPublishJob('u1', later), null);
    assert.equal(getPublishJob('u2', later)?.status, 'running');
    hold({ httpStatus: 200, body: {} });
  });

  it('aula sem publicação conhecida não tem andamento', () => {
    assert.equal(getPublishJob('nunca'), null);
  });
});
