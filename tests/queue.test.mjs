import { describe, expect, it } from 'vitest';
import { JobQueue } from '../electron/engine/jobs.mjs';

function makeQueue() {
  return new JobQueue({
    app: { getPath: () => process.cwd() },
    getTools: async () => ({}),
  });
}

function fakeJob(overrides = {}) {
  return {
    id: 'job-1',
    type: 'merge-pdf',
    status: 'running',
    progress: 0.4,
    message: '合并…',
    output: null,
    error: '',
    input: { name: '3 个文件' },
    startedAt: Date.now(),
    controller: new AbortController(),
    ...overrides,
  };
}

describe('job queue cancellation', () => {
  it('marks a running job cancelled immediately instead of waiting for the task', () => {
    const queue = makeQueue();
    const job = fakeJob();
    queue.jobs.set(job.id, job);

    expect(queue.cancel(job.id)).toBe(true);
    expect(job.status).toBe('cancelled');
    expect(job.message).toBe('已取消');
    expect(job.controller.signal.aborted).toBe(true);
    expect(job.finishedAt).toBeTypeOf('number');
  });

  it('drops a queued job from the waiting list', () => {
    const queue = makeQueue();
    const job = fakeJob({ status: 'queued' });
    queue.jobs.set(job.id, job);
    queue.waiting.push(job);

    expect(queue.cancel(job.id)).toBe(true);
    expect(queue.waiting).toHaveLength(0);
    expect(job.status).toBe('cancelled');
  });

  it('cancelAll stops both running and queued jobs', () => {
    const queue = makeQueue();
    const running = fakeJob();
    const queued = fakeJob({ id: 'job-2', status: 'queued' });
    queue.jobs.set(running.id, running);
    queue.jobs.set(queued.id, queued);
    queue.waiting.push(queued);

    expect(queue.cancelAll()).toBe(2);
    expect(running.status).toBe('cancelled');
    expect(queued.status).toBe('cancelled');
    expect(queue.waiting).toHaveLength(0);
  });

  it('ignores unknown or already finished jobs', () => {
    const queue = makeQueue();
    expect(queue.cancel('missing')).toBe(false);
    const done = fakeJob({ status: 'done' });
    queue.jobs.set(done.id, done);
    expect(queue.cancel(done.id)).toBe(false);
  });
});
