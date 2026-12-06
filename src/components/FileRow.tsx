import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { duration, extLabel, humanSize } from '../lib/format';
import type { Job, QueueItem } from '../types';

const GROUP_LABEL: Record<string, string> = {
  audio: '音频',
  video: '视频',
  image: '图片',
  document: '文档',
  doc: '文本',
  data: '数据',
};

interface FileRowProps {
  item: QueueItem;
  index: number;
  job?: Job;
  mergeMode: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onRemove: () => void;
  onChangeTarget: (targetId: string) => void;
  onMove: (direction: -1 | 1) => void;
  onReveal?: () => void;
}

export function FileRow({
  item,
  index,
  job,
  mergeMode,
  canMoveUp,
  canMoveDown,
  onRemove,
  onChangeTarget,
  onMove,
  onReveal,
}: FileRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const target = item.file.targets.find((entry) => entry.id === item.targetId);
  const status = job?.status;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (rowRef.current && !rowRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const groups = item.file.targets.reduce<Record<string, typeof item.file.targets>>((acc, entry) => {
    const key = entry.group || 'other';
    acc[key] = acc[key] || [];
    acc[key].push(entry);
    return acc;
  }, {});

  const meta = [
    humanSize(item.file.size),
    item.file.summary,
    item.file.duration ? duration(item.file.duration) : '',
  ].filter(Boolean);

  const progress = job && status === 'running' ? Math.max(0.03, job.progress) : 0;

  return (
    <div className="row" ref={rowRef}>
      <div className="row-index mono">
        {mergeMode ? String(index + 1).padStart(2, '0') : String(index + 1).padStart(2, '0')}
      </div>
      <div className="thumb">
        {item.thumb ? <img src={item.thumb} alt="" /> : <span className="ext">{extLabel(item.file.ext || item.file.kind)}</span>}
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="file-name" title={item.file.name}>
          {item.file.name}
        </div>
        <div className="file-meta">
          {meta.map((part, position) => (
            <span key={part}>
              {position > 0 && <span className="sep"> · </span>}
              {part}
            </span>
          ))}
          {item.file.kind === 'unknown' && <span style={{ color: 'var(--danger-600)' }}> · 不支持的格式</span>}
        </div>
        {status === 'error' && job?.error && <div className="row-error">{job.error}</div>}
      </div>

      <div className="row-actions">
        {mergeMode ? (
          <>
            <button
              type="button"
              className="btn-icon"
              disabled={!canMoveUp}
              onClick={() => onMove(-1)}
              aria-label="上移"
            >
              <Icon name="chevron" size={14} style={{ transform: 'rotate(180deg)' }} />
            </button>
            <button type="button" className="btn-icon" disabled={!canMoveDown} onClick={() => onMove(1)} aria-label="下移">
              <Icon name="chevron" size={14} />
            </button>
          </>
        ) : (
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`target-btn ${menuOpen ? 'is-open' : ''}`}
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
            >
              <span className="arrow">→</span>
              {target ? target.label : item.file.defaultTarget ? extLabel(item.file.defaultTarget) : '选择'}
              <Icon name="chevron" size={11} />
            </button>
            {menuOpen && (
              <div className="menu" style={{ top: 32, right: 0 }} role="menu">
                {Object.entries(groups).map(([group, entries]) => (
                  <div key={group}>
                    <div className="menu-group">{GROUP_LABEL[group] || group}</div>
                    {entries.map((entry) => (
                      <button
                        key={`${group}-${entry.id}`}
                        type="button"
                        role="menuitem"
                        className={`menu-item ${entry.id === item.targetId ? 'is-active' : ''}`}
                        onClick={() => {
                          onChangeTarget(entry.id);
                          setMenuOpen(false);
                        }}
                      >
                        <span className="ext">{entry.label}</span>
                        <span className="desc">{entry.desc}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <span
          className={`row-status ${status === 'running' ? 'is-running' : ''} ${status === 'done' ? 'is-done' : ''} ${
            status === 'error' ? 'is-error' : ''
          }`}
        >
          {status === 'queued' && '排队'}
          {status === 'running' && `${Math.round(progress * 100)}%`}
          {status === 'done' && '完成'}
          {status === 'error' && '失败'}
          {status === 'cancelled' && '已取消'}
          {!status && (mergeMode ? '' : '待转')}
        </span>

        {status === 'done' && onReveal ? (
          <button type="button" className="btn-icon" onClick={onReveal} aria-label="显示文件">
            <Icon name="folder" size={15} />
          </button>
        ) : (
          <button
            type="button"
            className="btn-icon"
            onClick={onRemove}
            aria-label="移除"
            disabled={status === 'running'}
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </div>

      {job && (status === 'running' || status === 'queued') && (
        <div className="row-progress">
          <div className="bar" style={{ width: `${status === 'queued' ? 3 : progress * 100}%` }} />
        </div>
      )}
    </div>
  );
}
