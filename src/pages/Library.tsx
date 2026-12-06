import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { FAMILIES, FAMILY_LABEL, ENGINE_LABEL } from '../data/templates';
import { humanSize, sampleUrl } from '../lib/format';
import sizes from '../data/samples.json';
import type { Family, Template } from '../types';

const SIZE_TABLE = sizes as Record<string, { size: number }>;

function fileSize(path?: string): number | undefined {
  if (!path) return undefined;
  const name = path.split('/').pop() || '';
  return SIZE_TABLE[name]?.size;
}

function deltaLabel(template: Template): string | null {
  const before = fileSize(template.sample.before);
  const after = fileSize(template.sample.after);
  if (!before || !after) return null;
  const change = Math.round((1 - after / before) * 100);
  const sign = change > 0 ? `−${change}%` : change < 0 ? `+${Math.abs(change)}%` : '持平';
  return `${humanSize(before)} → ${humanSize(after)} · ${sign}`;
}

interface LibraryProps {
  templates: Template[];
  onUse: (template: Template) => void;
  initialQuery?: string;
}

export function Library({ templates, onUse, initialQuery = '' }: LibraryProps) {
  const [family, setFamily] = useState<Family | 'all'>('all');
  const [query, setQuery] = useState(initialQuery);
  const [active, setActive] = useState<Template | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  // Deep link used by the README screenshots and by future "open this recipe" links.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('open');
    if (!wanted) return;
    const match = templates.find((template) => template.id === wanted);
    if (match) setActive(match);
  }, [templates]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setActive(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return templates.filter((template) => {
      if (family !== 'all' && template.family !== family) return false;
      if (!needle) return true;
      const haystack = [
        template.title,
        template.blurb,
        template.note,
        ...template.tags,
        ...template.from,
        template.to,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [templates, family, query]);

  return (
    <div className="page">
      <header className="lib-head">
        <div>
          <div className="lib-title-row">
            <h1 className="page-title">模板库</h1>
            <span className="lib-count">
              {templates.length} 个转换 · 5 类
            </span>
          </div>
          <p className="page-sub" style={{ marginTop: 6 }}>
            每个卡片都是一条真实可跑的转换，样张由本机引擎转出，不是示意图。
          </p>
        </div>
        <div className="search">
          <Icon name="search" size={15} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜格式、用途或关键词"
            aria-label="搜索模板"
          />
          <kbd>Ctrl K</kbd>
        </div>
      </header>

      <div className="tabs" role="tablist" aria-label="分类">
        {FAMILIES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={family === item.id}
            className={`tab ${family === item.id ? 'is-active' : ''}`}
            onClick={() => setFamily(item.id)}
          >
            {item.label}
            <span className="mono" style={{ marginLeft: 6, fontSize: 10, color: 'var(--color-text-muted)' }}>
              {item.id === 'all' ? templates.length : templates.filter((template) => template.family === item.id).length}
            </span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-line">
          没有匹配「{query}」的模板。
          <button type="button" className="link" style={{ marginLeft: 8 }} onClick={() => { setQuery(''); setFamily('all'); }}>
            清空筛选
          </button>
        </div>
      ) : (
        <div className="cards">
          {filtered.map((template, index) => (
            <TemplateCard
              key={template.id}
              template={template}
              index={index}
              onOpen={() => setActive(template)}
            />
          ))}
        </div>
      )}

      {active && (
        <>
          <div className="sheet-backdrop" onClick={() => setActive(null)} />
          <aside className="sheet" role="dialog" aria-label={active.title}>
            <div className="sheet-head">
              <div className="grow">
                <div className="sheet-kicker">
                  {FAMILY_LABEL[active.family]} · {ENGINE_LABEL[active.engine]}
                </div>
                <h2 className="sheet-title">{active.title}</h2>
              </div>
              <button type="button" className="btn-icon" onClick={() => setActive(null)} aria-label="关闭">
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="sheet-body">
              <div className="sheet-preview">
                <Preview template={active} detailed />
              </div>
              <p className="sheet-note">{active.note}</p>
              <div>
                <div className="sheet-row">
                  <span className="k">源格式</span>
                  <span className="v mono">{active.from.map((ext) => ext.toUpperCase()).join(' / ')}</span>
                </div>
                <div className="sheet-row" style={{ marginTop: 6 }}>
                  <span className="k">输出</span>
                  <span className="v mono">{active.to.toUpperCase()}</span>
                </div>
                <div className="sheet-row" style={{ marginTop: 6 }}>
                  <span className="k">引擎</span>
                  <span className="v">{ENGINE_LABEL[active.engine]}</span>
                </div>
              </div>
              <div className="tag-list">
                {active.tags.map((tag) => (
                  <span className="tag" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
              <p style={{ fontSize: 11, color: 'var(--color-text-muted)', display: 'flex', gap: 6 }}>
                <Icon name="info" size={13} />
                样张由本机引擎实测生成，体积与时长可能因源文件不同而变化。
              </p>
            </div>
            <div className="sheet-foot">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const template = active;
                  setActive(null);
                  onUse(template);
                }}
              >
                {active.action.type === 'merge'
                  ? '选择文件并合并'
                  : active.action.type === 'deck'
                    ? '选择大纲生成 PPT'
                    : `选择文件 · 转为 ${active.to.toUpperCase()}`}
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setActive(null)}>
                再看看
              </button>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

function TemplateCard({ template, index, onOpen }: { template: Template; index: number; onOpen: () => void }) {
  const delta = deltaLabel(template);
  return (
    <article
      className="card"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      style={{ animationDelay: `${Math.min(index, 12) * 18}ms` }}
    >
      <div className="card-preview">
        <span className="card-tag left">{template.sample.afterMeta || `转后 · ${template.to.toUpperCase()}`}</span>
        <Preview template={template} />
      </div>
      <div className="card-body">
        <div className="card-title">{template.title}</div>
        <div className="card-blurb">{template.blurb}</div>
        <div className="card-foot">
          <span>{FAMILY_LABEL[template.family]}</span>
          <span>·</span>
          <span>{ENGINE_LABEL[template.engine]}</span>
          {delta && (
            <>
              <span>·</span>
              <span>{delta}</span>
            </>
          )}
          <span className="spacer" />
          <span className="card-go">使用</span>
        </div>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ preview */

function Preview({ template, detailed = false }: { template: Template; detailed?: boolean }) {
  const sample = template.sample;

  if (sample.kind === 'code' && sample.code) {
    return (
      <div className="code-preview">
        <div className="code-label">{sample.code.label || 'BEFORE → AFTER'}</div>
        <div className="code-pair">
          <pre className="code-block">{sample.code.before}</pre>
          <pre className="code-block is-after">{sample.code.after}</pre>
        </div>
      </div>
    );
  }

  if (sample.kind === 'audio') {
    return <AudioPreview template={template} />;
  }

  if (sample.kind === 'doc') {
    const src = sampleUrl(sample.after);
    return (
      <div className="preview-stage">
        {src ? <img className="doc-shot" src={src} alt={`${template.title} 样张`} loading="lazy" /> : <Placeholder template={template} />}
      </div>
    );
  }

  if (sample.kind === 'merge') {
    const stack = sample.stack || ['covers/d-word.png', 'covers/d-sheet.png', 'covers/d-deck.png'];
    return (
      <div className="preview-stage">
        <div className="merge-stack">
          {stack.slice(0, 3).map((path) => (
            <img key={path} src={sampleUrl(path)} alt="" loading="lazy" />
          ))}
        </div>
      </div>
    );
  }

  if (sample.kind === 'video') {
    const motion = sample.motion || (sample.after?.endsWith('.gif') ? sample.after : sample.after?.endsWith('.mp4') ? sample.after : '');
    return <MotionPreview template={template} motion={motion} detailed={detailed} />;
  }

  // image: show the converted file full-bleed; the card tags carry before/after.
  const after = sampleUrl(sample.after);
  if (!after) return <Placeholder template={template} />;
  // Vary the crop so a wall of image recipes does not read as one repeated asset.
  const crops = ['50% 50%', '34% 42%', '66% 58%', '50% 32%'];
  const crop = crops[template.id.length % crops.length];
  return (
    <div className="preview-stage" style={{ padding: 0 }}>
      <img
        className="preview-img"
        style={{ objectPosition: crop }}
        src={after}
        alt={`${template.title} 样张`}
        loading="lazy"
      />
    </div>
  );
}

function MotionPreview({ template, motion, detailed }: { template: Template; motion?: string; detailed: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const poster = sampleUrl(template.sample.poster || 'covers/v-mp4-gif.jpg');
  const source = sampleUrl(motion);
  const isVideo = motion?.endsWith('.mp4') || motion?.endsWith('.webm');

  if (!source) return <Placeholder template={template} />;

  if (isVideo) {
    return (
      <video
        ref={videoRef}
        className="preview-video"
        src={source}
        poster={poster}
        muted
        loop
        playsInline
        preload="none"
        onPointerEnter={() => {
          setPlaying(true);
          videoRef.current?.play().catch(() => {});
        }}
        onPointerLeave={() => {
          setPlaying(false);
          videoRef.current?.pause();
        }}
      />
    );
  }

  return (
    <>
      <img
        className="preview-video"
        src={playing || detailed ? source : poster || source}
        alt={`${template.title} 动图样张`}
        loading="lazy"
        onPointerEnter={() => setPlaying(true)}
        onPointerLeave={() => setPlaying(false)}
      />
      {!detailed && (
        <span className="card-tag right" style={{ bottom: 8, top: 'auto', background: 'rgb(7 13 38 / 0.78)' }}>
          GIF
        </span>
      )}
    </>
  );
}

function AudioPreview({ template }: { template: Template }) {
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const wave = sampleUrl(template.sample.wave || 'covers/a-1.png');
  const source = sampleUrl(template.sample.audio || 'covers/a-1.mp3');

  return (
    <div className="preview-stage" style={{ padding: '12px 14px' }}>
      <div className="wave-wrap">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn-icon"
            style={{ borderColor: 'var(--color-stage-line)', color: 'var(--color-stage-text)', width: 28, height: 28, flex: '0 0 auto' }}
            onClick={(event) => {
              event.stopPropagation();
              const audio = audioRef.current;
              if (!audio) return;
              if (playing) {
                audio.pause();
                setPlaying(false);
              } else {
                audio.currentTime = 0;
                audio.play().then(() => setPlaying(true)).catch(() => {});
              }
            }}
            aria-label={playing ? '暂停' : '试听'}
          >
            <Icon name={playing ? 'stop' : 'play'} size={12} />
          </button>
          {wave ? <img src={wave} alt="波形" loading="lazy" /> : null}
        </div>
        <div className="wave-meta">
          <span>{template.sample.beforeMeta}</span>
          <span>→</span>
          <span>{template.sample.afterMeta}</span>
        </div>
      </div>
      {source && <audio ref={audioRef} src={source} onEnded={() => setPlaying(false)} preload="none" />}
    </div>
  );
}

function Placeholder({ template }: { template: Template }) {
  return (
    <div className="preview-stage">
      <div style={{ textAlign: 'center', color: 'var(--color-stage-muted)' }}>
        <div className="mono" style={{ fontSize: 11, letterSpacing: '0.12em' }}>
          {template.from[0]?.toUpperCase()} → {template.to.toUpperCase()}
        </div>
        <div style={{ fontSize: 10, marginTop: 6 }}>样张待生成</div>
      </div>
    </div>
  );
}
