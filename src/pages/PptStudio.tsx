import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { bridge } from '../lib/bridge';
import type { CoverStyle, Job } from '../types';

interface PptStudioProps {
  onGenerated: (job: Job) => void;
  onToast: (toast: { tone: 'ok' | 'error' | 'info'; title: string; detail?: string }) => void;
}

const DEFAULT_BODY = `## 背景
- 客户是谁，现在在做什么
- 这次要解决的问题

## 方案
- 我们提供什么
- 为什么这条路可行

## 结果
- 关键数字与证据

## 下一步
- 时间表
- 需要谁拍板`;

function outlineFor(style: CoverStyle): string {
  const title = style.title?.trim() || style.name || '演示文稿';
  const subtitle = style.subtitle?.trim();
  return `# ${title}${subtitle ? `\n\n${subtitle}` : ''}\n\n${DEFAULT_BODY}\n`;
}

export function PptStudio({ onGenerated, onToast }: PptStudioProps) {
  const api = useMemo(() => bridge(), []);
  const [style, setStyle] = useState<CoverStyle | null>(null);
  const [outline, setOutline] = useState('');
  const [agenda, setAgenda] = useState(true);
  const [closing, setClosing] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [over, setOver] = useState(false);
  const dragDepth = useRef(0);

  // Browser mock only: preload a sample cover so the page can be reviewed without
  // a real file picker. The desktop app never sees the `mock` query.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('mock')) return;
    let alive = true;
    api
      .analyzeCover('')
      .then((profile) => {
        if (!alive) return;
        setStyle(profile);
        setOutline(outlineFor(profile));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api]);

  const analyze = async (filePath: string) => {
    setAnalyzing(true);
    try {
      const profile = await api.analyzeCover(filePath);
      setStyle(profile);
      setOutline(outlineFor(profile));
    } catch (error) {
      onToast({ tone: 'error', title: '读不出这张封面', detail: String((error as Error)?.message || error) });
    } finally {
      setAnalyzing(false);
    }
  };

  const pickCover = async () => {
    const records = await api.pickFiles({
      title: '选择客户封面',
      filters: [
        { name: '封面（PPTX / 图片）', extensions: ['pptx', 'png', 'jpg', 'jpeg', 'webp'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (!records.length) return;
    await analyze(records[0].path);
  };

  const generate = async () => {
    if (!style || !outline.trim()) return;
    setGenerating(true);
    try {
      const job = await api.addDeckStyle({ style, outlineText: outline, agenda, closing });
      onGenerated(job);
      onToast({ tone: 'ok', title: '已加入队列', detail: `${style.name} · 沿用封面风格` });
    } catch (error) {
      onToast({ tone: 'error', title: '生成失败', detail: String((error as Error)?.message || error) });
    } finally {
      setGenerating(false);
    }
  };

  const ratio = style ? (style.width > style.height ? '16:9' : style.width === style.height ? '1:1' : '4:3') : '';

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">PPT 工作室</h1>
          <p className="page-sub">客户给一页封面，就沿用它的配色、字体与画布比例，生成整套演示稿。</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={pickCover}>
            <Icon name="upload" size={15} />
            {style ? '换一张封面' : '导入封面'}
          </button>
        </div>
      </header>

      <div className="ppt-grid">
        <aside className="cover-panel">
          {style ? (
            <div className="cover-style">
              <div className="style-preview">
                {(['paper', 'ink', 'accent', 'muted', 'soft'] as const).map((key) => (
                  <div className="swatch" key={key} style={{ background: `#${style.colors[key]}` }}>
                    <span>#{style.colors[key]}</span>
                  </div>
                ))}
              </div>
              <div className="style-name">{style.title || style.name}</div>
              <div className="style-meta">
                <span>比例 · {ratio}（{Math.round(style.width / 12700)} × {Math.round(style.height / 12700)} pt）</span>
                <span>字体 · {style.fonts.heading}</span>
                <span>来源 · {style.source === 'pptx' ? 'PPTX 主题' : '图片取色'}</span>
              </div>
              <p className="style-note">
                只读取封面的主题色、字体和画布比例，不会把封面图直接贴进新页面。
              </p>
              <button type="button" className="btn btn-sm" onClick={pickCover}>
                重新选择
              </button>
            </div>
          ) : (
            <div
              className={`cover-drop ${over ? 'is-over' : ''}`}
              onDragEnter={(event) => {
                event.preventDefault();
                dragDepth.current += 1;
                setOver(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => {
                dragDepth.current = Math.max(0, dragDepth.current - 1);
                if (!dragDepth.current) setOver(false);
              }}
              onDrop={async (event) => {
                event.preventDefault();
                dragDepth.current = 0;
                setOver(false);
                const file = event.dataTransfer.files?.[0];
                if (!file) return;
                const filePath = api.pathForFile(file);
                if (filePath) await analyze(filePath);
              }}
            >
              <div className="drop-glyph">
                <Icon name="upload" size={20} />
              </div>
              <strong>{analyzing ? '正在读取封面…' : '拖入客户的封面'}</strong>
              <span>支持 .pptx 或 PNG / JPG</span>
              <button type="button" className="btn btn-sm" onClick={pickCover}>
                选择文件
              </button>
            </div>
          )}
        </aside>

        <section className="outline-panel">
          <div className="outline-head">
            <strong>大纲</strong>
            <span className="hint"># 标题 · ## 分页 · - 要点 · &gt; 备注</span>
          </div>
          <textarea
            className="outline-editor"
            value={outline}
            placeholder={'先导入封面，这里会自动带出标题。\n\n## 背景\n- 要解决的问题\n\n## 方案\n- 我们怎么做'}
            onChange={(event) => setOutline(event.target.value)}
            spellCheck={false}
          />
          <div className="outline-foot">
            <label className="toggle">
              <input type="checkbox" checked={agenda} onChange={(event) => setAgenda(event.target.checked)} />
              目录页
            </label>
            <label className="toggle">
              <input type="checkbox" checked={closing} onChange={(event) => setClosing(event.target.checked)} />
              结尾页
            </label>
            <span className="outline-count">{outline.split('\n').filter((line) => line.startsWith('## ')).length} 个章节</span>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-primary" disabled={!style || !outline.trim() || generating} onClick={generate}>
              {generating ? '生成中…' : '生成 PPT'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
