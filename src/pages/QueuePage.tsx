import { useEffect, useState } from 'react';
import { elapsed, humanSize } from '../lib/format';
import type { Job } from '../types';

interface QueuePageProps {
  jobs: Job[];
  onReveal: (path: string) => void;
  onCancel: (id: string) => void;
  onCancelAll: () => void;
}

const TYPE_LABEL: Record<Job['type'], string> = {
  convert: '转换',
  'merge-pdf': '合并 PDF',
  'merge-pptx': '合并 PPT',
  deck: '大纲成稿',
  'deck-style': '封面成稿',
  'scan-pdf': '扫描 PDF',
};

const STATUS_LABEL: Record<Job['status'], string> = {
  queued: '排队中',
  running: '进行中',
  done: '完成',
  error: '失败',
  cancelled: '已取消',
};

export function QueuePage({ jobs, onReveal, onCancel, onCancelAll }: QueuePageProps) {
  const [, force] = useState(0);
  const running = jobs.some((job) => job.status === 'running');

  // Keep elapsed times honest while something is running.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => force((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const ordered = [...jobs].sort((a, b) => (b.startedAt || b.finishedAt || 0) - (a.startedAt || a.finishedAt || 0));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">队列</h1>
          <p className="page-sub">这次打开应用之后的所有任务。结果都在输出文件夹里，随时可以翻出来。</p>
        </div>
        <div className="head-actions">
          <span className="label">{jobs.length} 条记录</span>
          {jobs.some((job) => job.status === 'running' || job.status === 'queued') && (
            <button type="button" className="btn btn-sm" onClick={onCancelAll}>
              全部取消
            </button>
          )}
        </div>
      </header>

      {ordered.length === 0 ? (
        <div className="empty-line">
          还没有任务。回到转换台拖入文件，或从模板库挑一条。
        </div>
      ) : (
        <div className="jobs">
          {ordered.map((job) => (
            <div className="job" key={job.id}>
              <span className="job-type">{TYPE_LABEL[job.type]}</span>
              <div style={{ minWidth: 0 }}>
                <div className="job-name" title={job.input.path || job.input.name}>
                  {job.input.name}
                </div>
                <div className="job-sub">
                  {job.target ? `${job.target.label} · ` : ''}
                  {humanSize(job.input.size)}
                  {job.output ? ` → ${humanSize(job.output.size)}` : ''}
                  {job.status === 'error' && job.error ? ` · ${job.error}` : ''}
                </div>
              </div>
              <div>
                <span
                  className={`status ${job.status === 'done' ? 'is-done' : ''} ${job.status === 'error' ? 'is-error' : ''} ${
                    job.status === 'running' ? 'is-running' : ''
                  }`}
                >
                  <span
                    className={`dot ${
                      job.status === 'done' ? 'is-ok' : job.status === 'error' ? 'is-warn' : job.status === 'running' ? 'is-warn' : ''
                    }`}
                  />
                  {job.status === 'running' ? `${STATUS_LABEL[job.status]} ${Math.round(job.progress * 100)}%` : STATUS_LABEL[job.status]}
                </span>
              </div>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--color-text-muted)' }}>
                {job.startedAt ? elapsed(job.startedAt, job.finishedAt) : '—'}
              </span>
              {job.status === 'done' && job.output ? (
                <button
                  type="button"
                  className="job-out"
                  title={job.output.path}
                  onClick={() => onReveal(job.output!.path)}
                >
                  {job.output.name}
                </button>
              ) : job.status === 'running' || job.status === 'queued' ? (
                <button type="button" className="job-cancel" onClick={() => onCancel(job.id)}>
                  取消
                </button>
              ) : (
                <span className="job-out" style={{ opacity: 0.5 }}>
                  {job.status === 'cancelled' ? '已取消' : '—'}
                </span>
              )}
              {(job.status === 'running' || job.status === 'queued') && (
                <span className="job-progress">
                  <span className="bar" style={{ width: `${job.status === 'queued' ? 2 : Math.max(3, job.progress * 100)}%` }} />
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
