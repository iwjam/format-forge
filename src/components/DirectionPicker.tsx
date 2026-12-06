import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { ALL_TARGETS, FAMILY_LABEL, SOURCE_FORMATS, targetsForSource } from '../data/templates';

interface DirectionPickerProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  onOpenLibrary: (seed?: string) => void;
}

export function DirectionPicker({ from, to, onChange, onOpenLibrary }: DirectionPickerProps) {
  const [open, setOpen] = useState<'from' | 'to' | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const targets = from === 'auto' ? ALL_TARGETS : targetsForSource(from);
  const fromLabel = from === 'auto' ? '自动识别' : from.toUpperCase();
  const toLabel = to === 'auto' ? '自动' : targets.find((entry) => entry.to === to)?.label || to.toUpperCase();

  return (
    <div className="direction" ref={ref}>
      <div className="dir-row">
        <div className="dir-field-wrap">
          <button
            type="button"
            className="dir-field"
            onClick={() => setOpen(open === 'from' ? null : 'from')}
            aria-expanded={open === 'from'}
          >
            <span className="k">从</span>
            <span className="v">{fromLabel}</span>
            <Icon name="chevron" size={11} className="chev" />
          </button>
          {open === 'from' && (
            <div className="menu dir-menu" role="menu">
              <div className="menu-group">源格式</div>
              <button
                type="button"
                className={`menu-item ${from === 'auto' ? 'is-active' : ''}`}
                onClick={() => {
                  onChange('auto', to);
                  setOpen(null);
                }}
              >
                自动识别
                <span className="desc">按文件判断</span>
              </button>
              {SOURCE_FORMATS.map((format) => (
                <button
                  key={format.ext}
                  type="button"
                  className={`menu-item ${from === format.ext ? 'is-active' : ''}`}
                  onClick={() => {
                    const next = targetsForSource(format.ext);
                    onChange(format.ext, next.some((entry) => entry.to === to) ? to : 'auto');
                    setOpen(null);
                  }}
                >
                  {format.label}
                  <span className="desc">
                    {FAMILY_LABEL[format.family]} · {format.count} 条
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <Icon name="arrow" size={16} className="dir-arrow" />

        <div className="dir-field-wrap">
          <button
            type="button"
            className="dir-field"
            onClick={() => setOpen(open === 'to' ? null : 'to')}
            aria-expanded={open === 'to'}
          >
            <span className="k">到</span>
            <span className="v">{toLabel}</span>
            <Icon name="chevron" size={11} className="chev" />
          </button>
          {open === 'to' && (
            <div className="menu dir-menu is-right" role="menu">
              <div className="menu-group">目标格式</div>
              <button
                type="button"
                className={`menu-item ${to === 'auto' ? 'is-active' : ''}`}
                onClick={() => {
                  onChange(from, 'auto');
                  setOpen(null);
                }}
              >
                自动
                <span className="desc">用每个文件的默认值</span>
              </button>
              {targets.map((target) => (
                <button
                  key={target.to}
                  type="button"
                  className={`menu-item ${to === target.to ? 'is-active' : ''}`}
                  onClick={() => {
                    onChange(from, target.to);
                    setOpen(null);
                  }}
                >
                  {target.label}
                  <span className="desc">{target.count} 条模板</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="dir-hint">
        <span>
          {from === 'auto'
            ? to === 'auto'
              ? '按文件自动判断方向'
              : `所有兼容文件 → ${toLabel}`
            : `${fromLabel} 支持 ${targets.length} 个目标格式`}
        </span>
        <button
          type="button"
          className="link"
          onClick={() => onOpenLibrary(from !== 'auto' && to !== 'auto' ? `${from} ${to}` : '')}
        >
          看模板
        </button>
      </div>
    </div>
  );
}
