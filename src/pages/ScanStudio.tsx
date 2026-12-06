import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { bridge } from '../lib/bridge';
import type { Job, ScanPage } from '../types';

interface ScanStudioProps {
  onGenerated: (job: Job) => void;
  onToast: (toast: { tone: 'ok' | 'error' | 'info'; title: string; detail?: string }) => void;
}

const FILTERS: { id: string; label: string }[] = [
  { id: 'color', label: '原色' },
  { id: 'enhance', label: '增强' },
  { id: 'gray', label: '灰度' },
  { id: 'bw', label: '黑白' },
];

const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function ScanStudio({ onGenerated, onToast }: ScanStudioProps) {
  const api = useMemo(() => bridge(), []);
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState('enhance');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [over, setOver] = useState(false);
  const [name, setName] = useState(`扫描件-${new Date().toISOString().slice(0, 10)}.pdf`);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pageId: string; index: number } | null>(null);

  const selected = pages.find((page) => page.id === selectedId) || pages[0] || null;

  // Browser mock only: seed one page so the layout can be reviewed without files.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('mock')) return;
    let alive = true;
    (async () => {
      const detection = await api.detectDocument('');
      const photo = await api.scanPhoto('');
      if (!alive) return;
      setPages([
        { id: 'demo', path: 'demo.jpg', name: '合同-第1页.jpg', corners: detection.corners, photo },
        { id: 'demo-2', path: 'demo2.jpg', name: '合同-第2页.jpg', corners: detection.corners, photo },
      ]);
      setSelectedId('demo');
    })();
    return () => {
      alive = false;
    };
  }, [api]);

  const refreshPreview = useCallback(
    async (page: ScanPage, mode = filter) => {
      try {
        const preview = await api.scanPreview({ filePath: page.path, corners: page.corners, filter: mode });
        setPages((prev) => prev.map((entry) => (entry.id === page.id ? { ...entry, preview } : entry)));
      } catch {
        /* preview is optional */
      }
    },
    [api, filter],
  );

  useEffect(() => {
    if (!selected) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .scanPreview({ filePath: selected.path, corners: selected.corners, filter })
        .then((preview) => {
          if (!alive) return;
          setPages((prev) => prev.map((entry) => (entry.id === selected.id ? { ...entry, preview } : entry)));
        })
        .catch(() => {});
    }, 260);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api, selected, filter]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const drag = dragRef.current;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!drag || !rect) return;
      const x = clamp((event.clientX - rect.left) / rect.width);
      const y = clamp((event.clientY - rect.top) / rect.height);
      setPages((prev) =>
        prev.map((page) =>
          page.id === drag.pageId
            ? { ...page, corners: page.corners.map((corner, index) => (index === drag.index ? [x, y] : corner)) }
            : page,
        ),
      );
    };
    const up = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      setPages((prev) => {
        const page = prev.find((entry) => entry.id === drag.pageId);
        if (page) void refreshPreview(page);
        return prev;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [refreshPreview]);

  const addPages = async (paths: string[]) => {
    if (!paths.length) return;
    setBusy(true);
    try {
      for (const filePath of paths) {
        const detection = await api.detectDocument(filePath);
        const photo = await api.scanPhoto(filePath);
        const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const page: ScanPage = {
          id,
          path: filePath,
          name: filePath.split(/[\\/]/).pop() || 'page',
          corners: detection.corners,
          photo,
        };
        setPages((prev) => [...prev, page]);
        setSelectedId(id);
      }
    } catch (error) {
      onToast({ tone: 'error', title: '识别失败', detail: String((error as Error)?.message || error) });
    } finally {
      setBusy(false);
    }
  };

  const pickPhotos = async () => {
    const records = await api.pickFiles({
      title: '选择要扫描的照片',
      filters: [
        { name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    await addPages(records.map((record) => record.path));
  };

  const exportPdf = async () => {
    if (!pages.length) return;
    setExporting(true);
    try {
      const job = await api.addScan({
        pages: pages.map((page) => ({ path: page.path, corners: page.corners, filter })),
        name: name.endsWith('.pdf') ? name : `${name}.pdf`,
      });
      onGenerated(job);
      onToast({ tone: 'ok', title: '已加入队列', detail: `${pages.length} 页 · ${name}` });
    } catch (error) {
      onToast({ tone: 'error', title: '导出失败', detail: String((error as Error)?.message || error) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">扫描</h1>
          <p className="page-sub">把手机拍的纸拍正、去阴影、转黑白，再合成一份 PDF。全程本机处理。</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={pickPhotos} disabled={busy}>
            <Icon name="plus" size={15} />
            {busy ? '识别中…' : '添加照片'}
          </button>
        </div>
      </header>

      <div className="scan-grid">
        <section className="scan-stage">
          {selected ? (
            <>
              <div
                className="scan-canvas"
                ref={canvasRef}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={async (event) => {
                  event.preventDefault();
                  setOver(false);
                  const paths = Array.from(event.dataTransfer.files || [])
                    .map((file) => api.pathForFile(file))
                    .filter(Boolean);
                  await addPages(paths);
                }}
              >
                {selected.photo && <img src={selected.photo} alt={selected.name} draggable={false} />}
                <svg className="scan-quad" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <polygon
                    points={selected.corners.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
                    fill="rgba(22,119,255,.12)"
                    stroke="#1677FF"
                    strokeWidth="0.6"
                  />
                </svg>
                {selected.corners.map(([x, y], index) => (
                  <button
                    key={index}
                    type="button"
                    className="scan-handle"
                    style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                    aria-label={`第 ${index + 1} 个角`}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      dragRef.current = { pageId: selected.id, index };
                    }}
                  />
                ))}
                <span className="scan-badge">{selected.name}</span>
              </div>
              <div className="scan-hint">
                <Icon name="info" size={13} />
                拖动四个角校正边缘；一次只处理当前页，导出时一起合成。
              </div>
            </>
          ) : (
            <div
              className={`cover-drop scan-empty ${over ? 'is-over' : ''}`}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={async (event) => {
                event.preventDefault();
                setOver(false);
                const paths = Array.from(event.dataTransfer.files || [])
                  .map((file) => api.pathForFile(file))
                  .filter(Boolean);
                await addPages(paths);
              }}
            >
              <div className="drop-glyph">
                <Icon name="upload" size={20} />
              </div>
              <strong>拖入拍好的纸</strong>
              <span>JPG / PNG / WebP · 可以一次多张</span>
              <button type="button" className="btn btn-sm" onClick={pickPhotos}>
                选择照片
              </button>
            </div>
          )}
        </section>

        <aside className="scan-panel">
          <div className="outline-head">
            <strong>页面</strong>
            <span className="hint">{pages.length} 页</span>
          </div>

          <div className="scan-pages">
            {pages.length === 0 && <span className="scan-pages-empty">还没有页面</span>}
            {pages.map((page, index) => (
              <button
                key={page.id}
                type="button"
                className={`scan-thumb ${page.id === selected?.id ? 'is-active' : ''}`}
                onClick={() => setSelectedId(page.id)}
                title={page.name}
              >
                <img src={page.photo || page.preview} alt="" />
                <span>{index + 1}</span>
              </button>
            ))}
          </div>

          <div className="field">
            <span className="label">滤镜</span>
            <div className="seg seg-4">
              {FILTERS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={filter === entry.id ? 'is-active' : ''}
                  onClick={() => setFilter(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="label">效果预览</span>
            <div className="scan-preview">
              {selected?.preview ? (
                <img src={selected.preview} alt="效果预览" />
              ) : (
                <span>选择一页后显示</span>
              )}
            </div>
          </div>

          <div className="field">
            <span className="label">文件名</span>
            <input className="scan-name" value={name} onChange={(event) => setName(event.target.value)} />
          </div>

          <button type="button" className="btn btn-primary scan-export" disabled={!pages.length || exporting} onClick={exportPdf}>
            {exporting ? '导出中…' : `导出 PDF · ${pages.length} 页`}
          </button>
          {selected && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                const detection = await api.detectDocument(selected.path);
                setPages((prev) =>
                  prev.map((page) => (page.id === selected.id ? { ...page, corners: detection.corners } : page)),
                );
              }}
            >
              重新识别这一页
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
