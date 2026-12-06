import { useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { FileRow } from '../components/FileRow';
import { DirectionPicker } from '../components/DirectionPicker';
import { humanSize, shortenPath } from '../lib/format';
import { TEMPLATES } from '../data/templates';
import type { AppInfo, Job, QueueItem, Settings, Template } from '../types';

const QUICK = ['mp4-to-gif', 'ncm-to-mp3', 'docx-to-pdf', 'md-to-html']
  .map((id) => TEMPLATES.find((template) => template.id === id))
  .filter((template): template is Template => Boolean(template));

interface ConverterProps {
  items: QueueItem[];
  jobs: Job[];
  batch: { mode: 'convert' } | { mode: 'merge'; target: 'pdf' | 'pptx' };
  quality: Settings['quality'];
  settings: Settings | null;
  tools: AppInfo['tools'] | null;
  onAddFiles: () => void;
  onDrop: (files: File[]) => void;
  onStartAll: () => void;
  onStartMerge: () => void;
  onCancelMerge: () => void;
  onRemove: (id: string) => void;
  onChangeTarget: (id: string, targetId: string) => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onQuality: (quality: Settings['quality']) => void;
  onOpenLibrary: (seed?: string) => void;
  onUseTemplate: (template: Template) => void;
  direction: { from: string; to: string };
  onDirection: (from: string, to: string) => void;
  onChangeOutput: () => void;
}

const QUALITY_OPTIONS: { id: Settings['quality']; label: string; hint: string }[] = [
  { id: 'high', label: '高', hint: '原尺寸 · 320 kbps' },
  { id: 'medium', label: '标准', hint: '≤1080p · 192 kbps' },
  { id: 'low', label: '小', hint: '≤720p · 128 kbps' },
];

const MERGE_ACCEPT = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'docx', 'doc', 'xlsx', 'pptx', 'ppt'];

export function Converter({
  items,
  jobs,
  batch,
  quality,
  settings,
  tools,
  onAddFiles,
  onDrop,
  onStartAll,
  onStartMerge,
  onCancelMerge,
  onRemove,
  onChangeTarget,
  onMove,
  onQuality,
  onOpenLibrary,
  onUseTemplate,
  direction,
  onDirection,
  onChangeOutput,
}: ConverterProps) {
  const [over, setOver] = useState(false);
  const dragDepth = useRef(0);
  const mergeMode = batch.mode === 'merge';

  const jobById = useMemo(() => {
    const map = new Map<string, Job>();
    for (const job of jobs) map.set(job.id, job);
    return map;
  }, [jobs]);

  const pending = items.filter((item) => !item.jobId && item.targetId);
  const totalSize = items.reduce((sum, item) => sum + (item.file.size || 0), 0);

  const needsFfmpeg = items.some((item) => {
    const target = item.file.targets.find((entry) => entry.id === item.targetId);
    if (item.file.ncm) return true;
    return target ? ['audio', 'video', 'image'].includes(target.kind) : false;
  });
  const needsOffice = items.some((item) => {
    const target = item.file.targets.find((entry) => entry.id === item.targetId);
    if (mergeMode) return !MERGE_ACCEPT.slice(0, 5).includes(item.file.ext);
    return target?.kind === 'document' && item.file.ext !== 'pdf';
  });

  const canStart = mergeMode ? items.length >= 2 : pending.length > 0;

  const dropHandlers = {
    onDragEnter: (event: React.DragEvent) => {
      event.preventDefault();
      dragDepth.current += 1;
      setOver(true);
    },
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (event: React.DragEvent) => {
      event.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setOver(false);
    },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      dragDepth.current = 0;
      setOver(false);
      const files = Array.from(event.dataTransfer.files || []);
      if (files.length) onDrop(files);
    },
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">{mergeMode ? (batch.target === 'pdf' ? '合并成 PDF' : '合并成 PPT') : '转换台'}</h1>
          <p className="page-sub">
            {mergeMode
              ? '按列表顺序拼合。用上下箭头调整先后，顺序就是最终页序。'
              : '拖入文件，给每个文件挑一个目标格式。文件不经过任何服务器。'}
          </p>
        </div>
        <div className="head-actions">
          {mergeMode ? (
            <button type="button" className="btn btn-quiet" onClick={onCancelMerge}>
              退出合并
            </button>
          ) : (
            <button type="button" className="btn btn-quiet" onClick={onOpenLibrary}>
              <Icon name="library" size={15} />
              模板库
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onAddFiles}>
            <Icon name="plus" size={15} />
            添加文件
          </button>
        </div>
      </header>

      <div className="converter">
        <div className="queue-col">
          {items.length === 0 ? (
            <>
              <div
                className={`drop ${over ? 'is-over' : ''}`}
                {...dropHandlers}
                onClick={(event) => {
                  if (event.target === event.currentTarget) onAddFiles();
                }}
              >
                <span className="tick tl" />
                <span className="tick tr" />
                <span className="tick bl" />
                <span className="tick br" />
                <div className="drop-glyph">
                  <Icon name="upload" size={20} />
                </div>
                <p className="drop-title">把文件拖到这里</p>
                <p className="drop-sub">
                  或者 <button type="button" className="link" onClick={onAddFiles}>选择文件</button>
                </p>
                <div className="drop-formats">
                  {['MP4', 'MOV', 'MP3', 'FLAC', 'NCM', 'PNG', 'JPG', 'WEBP', 'PDF', 'DOCX', 'PPTX', 'MD'].map((format) => (
                    <span className="fmt" key={format}>
                      {format}
                    </span>
                  ))}
                </div>
                <p className="drop-hint">支持批量 · 文件不出本机</p>
              </div>
              <div className="quick">
                <span className="label">常用</span>
                {QUICK.map((template) => (
                  <button key={template.id} type="button" className="quick-chip" onClick={() => onUseTemplate(template)}>
                    {template.title}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="queue-head">
                <h2 className="queue-title">
                  {mergeMode ? '合并顺序' : '队列'}
                  <span className="mono">
                    {items.length} 个 · {humanSize(totalSize)}
                  </span>
                </h2>
                <button type="button" className="btn btn-quiet btn-sm" onClick={onAddFiles}>
                  继续添加
                </button>
              </div>
              <div className="list">
                {items.map((item, index) => (
                  <FileRow
                    key={item.id}
                    item={item}
                    index={index}
                    job={item.jobId ? jobById.get(item.jobId) : undefined}
                    mergeMode={mergeMode}
                    canMoveUp={index > 0}
                    canMoveDown={index < items.length - 1}
                    onRemove={() => onRemove(item.id)}
                    onChangeTarget={(targetId) => onChangeTarget(item.id, targetId)}
                    onMove={(direction) => onMove(item.id, direction)}
                  />
                ))}
              </div>
              <div
                className={`drop is-compact ${over ? 'is-over' : ''}`}
                {...dropHandlers}
                onClick={onAddFiles}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => event.key === 'Enter' && onAddFiles()}
              >
                <span className="tick tl" />
                <span className="tick tr" />
                <span className="tick bl" />
                <span className="tick br" />
                <Icon name="upload" size={16} />
                <span style={{ fontSize: 12.5, color: 'var(--color-text-muted)' }}>继续拖入文件，或点击选择</span>
              </div>
            </>
          )}
        </div>

        <aside className="control">
          <div className="control-head">
            <span className="t">{mergeMode ? '合并批次' : '转换批次'}</span>
            <span className="label">{items.length} 份</span>
          </div>
          <div className="control-body">
            {!mergeMode && (
              <DirectionPicker
                from={direction.from}
                to={direction.to}
                onChange={onDirection}
                onOpenLibrary={onOpenLibrary}
              />
            )}

            {!mergeMode && (
              <div className="field">
                <span className="label">质量档位</span>
                <div className="seg">
                  {QUALITY_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={quality === option.id ? 'is-active' : ''}
                      onClick={() => onQuality(option.id)}
                      title={option.hint}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <span style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                  {QUALITY_OPTIONS.find((option) => option.id === quality)?.hint}
                </span>
              </div>
            )}

            <div className="field">
              <span className="label">输出到</span>
              <button type="button" className="path-btn" onClick={onChangeOutput} title={settings?.outputDir}>
                <Icon name="folder" size={13} />
                <span>{settings?.outputDir ? shortenPath(settings.outputDir, 38) : '选择文件夹'}</span>
              </button>
            </div>

            <div className="field">
              <span className="label">需要的引擎</span>
              <div className="engines">
                <div className="engine-row">
                  <span className={`dot ${tools?.ffmpeg ? 'is-ok' : 'is-warn'}`} />
                  <span>FFmpeg</span>
                  <span className={`val ${tools?.ffmpeg ? '' : 'is-missing'}`}>
                    {needsFfmpeg ? (tools?.ffmpeg ? tools.versions.ffmpeg || '就绪' : '缺少') : '这次不用'}
                  </span>
                </div>
                <div className="engine-row">
                  <span className={`dot ${tools?.office ? 'is-ok' : 'is-warn'}`} />
                  <span>LibreOffice</span>
                  <span className={`val ${needsOffice && !tools?.office ? 'is-missing' : ''}`}>
                    {needsOffice ? (tools?.office ? '就绪' : '未安装') : '这次不用'}
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div className="control-foot">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canStart}
              onClick={mergeMode ? onStartMerge : onStartAll}
            >
              {mergeMode
                ? `开始合并 · ${items.length} 份`
                : pending.length
                  ? `开始转换 · ${pending.length} 个文件`
                  : '等待添加文件'}
            </button>
            <div className="privacy">
              <Icon name="info" size={13} style={{ marginTop: 1, flex: '0 0 auto' }} />
              <span>文件只在这台电脑上读写，不上传、不联网、不需要账号。</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
