import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppInfo, FileRecord, Job, Page, QueueItem, Settings, Template, Toast } from './types';
import { TEMPLATES, FAMILY_ACCEPT, FAMILY_LABEL } from './data/templates';
import { bridge } from './lib/bridge';
import { TitleBar } from './components/TitleBar';
import { Rail } from './components/Rail';
import { Toasts } from './components/Toasts';
import { Converter } from './pages/Converter';
import { Library } from './pages/Library';
import { PptStudio } from './pages/PptStudio';
import { ScanStudio } from './pages/ScanStudio';
import { QueuePage } from './pages/QueuePage';
import { SettingsPage } from './pages/SettingsPage';

const PAGE_LABEL: Record<Page, string> = {
  converter: 'CONVERTER',
  scan: 'SCAN',
  library: 'TEMPLATES',
  ppt: 'SLIDES',
  queue: 'JOBS',
  settings: 'SETTINGS',
};

const INITIAL_PAGE: Page = (() => {
  const value = new URLSearchParams(window.location.search).get('page');
  return value === 'library' || value === 'scan' || value === 'ppt' || value === 'queue' || value === 'settings'
    ? value
    : 'converter';
})();

type Batch =
  | { mode: 'convert' }
  | { mode: 'merge'; target: 'pdf' | 'pptx' };

export function App() {
  const api = useMemo(() => bridge(), []);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tools, setTools] = useState<AppInfo['tools'] | null>(null);
  const [page, setPage] = useState<Page>(INITIAL_PAGE);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [batch, setBatch] = useState<Batch>({ mode: 'convert' });
  const [direction, setDirection] = useState<{ from: string; to: string }>({ from: 'auto', to: 'auto' });
  const [librarySeed, setLibrarySeed] = useState('');
  const [quality, setQuality] = useState<Settings['quality']>('high');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const notified = useRef(new Set<string>());

  const pushToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(
      () => setToasts((prev) => prev.filter((item) => item.id !== id)),
      toast.tone === 'error' ? 9000 : 5200,
    );
  }, []);

  /* ------------------------------------------------------------- bootstrap */
  useEffect(() => {
    let alive = true;
    api
      .info()
      .then((data) => {
        if (!alive) return;
        setInfo(data);
        setSettings(data.settings);
        setTools(data.tools);
        setQuality(data.settings.quality);
      })
      .catch((error) => {
        pushToast({ tone: 'error', title: '无法启动界面', detail: String(error?.message || error) });
      });
    api
      .listJobs()
      .then((list) => alive && setJobs(list))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, pushToast]);

  useEffect(() => {
    const offJob = api.onJob((job) => {
      setJobs((prev) => {
        const index = prev.findIndex((item) => item.id === job.id);
        if (index === -1) return [job, ...prev];
        const next = prev.slice();
        next[index] = job;
        return next;
      });
    });
    const offSettings = api.onSettings((next) => setSettings(next));
    const offTools = api.onTools((next) => setTools(next));
    return () => {
      offJob();
      offSettings();
      offTools();
    };
  }, [api]);

  /* -------------------------------------------------------- job receipts */
  useEffect(() => {
    for (const job of jobs) {
      if (notified.current.has(job.id)) continue;
      if (job.status === 'done' && job.output) {
        notified.current.add(job.id);
        pushToast({
          tone: 'ok',
          title: `完成 · ${job.output.name}`,
          detail: job.output.fellBack
            ? `原目录不可写，已存到 ${job.output.dir}`
            : job.output.dir,
          action: { label: '在文件夹中显示', run: () => api.reveal(job.output!.path) },
        });
      } else if (job.status === 'error') {
        notified.current.add(job.id);
        pushToast({
          tone: 'error',
          title: `失败 · ${job.input.name}`,
          detail: job.error || '转换失败',
        });
      }
    }
  }, [jobs, api, pushToast]);

  /* ----------------------------------------------------------- add files */
  const addRecords = useCallback(
    (records: FileRecord[], targetOverride?: string, targetQuality?: Settings['quality']) => {
      if (!records.length) return;
      setItems((prev) => {
        const existing = new Set(prev.map((item) => item.file.path));
        const next = [...prev];
        for (const record of records) {
          if (existing.has(record.path)) continue;
          existing.add(record.path);
          const preferred =
            targetOverride || (direction.to !== 'auto' ? direction.to : '');
          const usable = preferred && record.targets.some((entry) => entry.id === preferred);
          const targetId = usable ? preferred : record.defaultTarget || record.targets[0]?.id || '';
          next.push({
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            file: record,
            targetId,
            thumb: null,
            quality: targetQuality,
          });
          const item = next[next.length - 1];
          api
            .thumb({ path: record.path, kind: record.kind, mtime: record.mtime })
            .then((thumb) => {
              if (!thumb) return;
              setItems((current) =>
                current.map((entry) => (entry.id === item.id ? { ...entry, thumb } : entry)),
              );
            })
            .catch(() => {});
        }
        return next;
      });
    },
    [api, direction.to],
  );

  const pickAndAdd = useCallback(
    async (options?: { title?: string; filters?: { name: string; extensions: string[] }[] }) => {
      const records = await api.pickFiles(options);
      addRecords(records);
      return records;
    },
    [api, addRecords],
  );

  const handleDrop = useCallback(
    async (dropped: File[]) => {
      const paths = dropped.map((file) => api.pathForFile(file)).filter(Boolean);
      if (!paths.length) return;
      if (batch.mode === 'merge') {
        const records = await api.analyze(paths);
        setItems((prev) => [
          ...prev,
          ...records.map((record) => ({
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            file: record,
            targetId: record.defaultTarget || '',
            thumb: null,
          })),
        ]);
        return;
      }
      addRecords(await api.analyze(paths));
    },
    [api, addRecords, batch.mode],
  );

  /* --------------------------------------------------------------- batch */
  const startAll = useCallback(async () => {
    const pending = items.filter((item) => !item.jobId && item.targetId);
    if (!pending.length) return;
    for (const item of pending) {
      try {
        const job = await api.addConversion({
          file: item.file,
          targetId: item.targetId,
          quality: item.quality || quality,
        });
        setItems((prev) => prev.map((entry) => (entry.id === item.id ? { ...entry, jobId: job.id } : entry)));
        setJobs((prev) => (prev.some((entry) => entry.id === job.id) ? prev : [job, ...prev]));
      } catch (error) {
        pushToast({ tone: 'error', title: '加入队列失败', detail: String((error as Error)?.message || error) });
      }
    }
  }, [api, items, quality, pushToast]);

  const startMerge = useCallback(async () => {
    if (batch.mode !== 'merge' || items.length < 2) return;
    try {
      const job = await api.addMerge({ mode: batch.target, files: items.map((item) => item.file) });
      setJobs((prev) => [job, ...prev]);
      setItems([]);
      setBatch({ mode: 'convert' });
      setPage('queue');
    } catch (error) {
      pushToast({ tone: 'error', title: '合并失败', detail: String((error as Error)?.message || error) });
    }
  }, [api, batch, items, pushToast]);

  const removeItem = useCallback(
    async (id: string) => {
      const item = items.find((entry) => entry.id === id);
      if (item?.jobId) await api.cancel(item.jobId);
      setItems((prev) => prev.filter((entry) => entry.id !== id));
    },
    [api, items],
  );

  const changeTarget = useCallback((id: string, targetId: string) => {
    setItems((prev) =>
      prev.map((entry) =>
        entry.id === id
          ? { ...entry, targetId, jobId: undefined }
          : entry,
      ),
    );
  }, []);

  const moveItem = useCallback((id: string, direction: -1 | 1) => {
    setItems((prev) => {
      const index = prev.findIndex((entry) => entry.id === id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= prev.length) return prev;
      const copy = prev.slice();
      [copy[index], copy[next]] = [copy[next], copy[index]];
      return copy;
    });
  }, []);

  const changeDirection = useCallback((from: string, to: string) => {
    setDirection({ from, to });
    if (to === 'auto') return;
    setItems((prev) =>
      prev.map((item) => {
        if (item.jobId) return item;
        const usable = item.file.targets.some((entry) => entry.id === to);
        return usable ? { ...item, targetId: to } : item;
      }),
    );
  }, []);

  const changeQuality = useCallback(
    (next: Settings['quality']) => {
      setQuality(next);
      api.updateSettings({ quality: next }).then(setSettings).catch(() => {});
    },
    [api],
  );

  /* ------------------------------------------------------------ templates */
  const applyTemplate = useCallback(
    async (template: Template) => {
      const familyExtensions = template.from;
      const filters = [
        { name: `${FAMILY_LABEL[template.family]}（${template.from.map((x) => x.toUpperCase()).join(', ')}）`, extensions: familyExtensions },
        { name: '所有文件', extensions: ['*'] },
      ];

      if (template.action.type === 'merge') {
        const records = await api.pickFiles({ title: `${template.title} · 选择要合并的文件`, filters });
        if (records.length < 2) {
          if (records.length === 1) pushToast({ tone: 'error', title: '至少选两个文件', detail: '合并需要两份以上的材料' });
          return;
        }
        setItems(
          records.map((record) => ({
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            file: record,
            targetId: '',
            thumb: null,
          })),
        );
        setBatch({ mode: 'merge', target: template.action.mode });
        setPage('converter');
        pushToast({
          tone: 'info',
          title: `已选 ${records.length} 份材料`,
          detail: '在转换台调整顺序，然后点「开始合并」',
        });
        return;
      }

      if (template.action.type === 'deck') {
        const records = await api.pickFiles({ title: '选择大纲文件（Markdown / TXT）', filters });
        if (!records.length) return;
        try {
          const job = await api.addDeck({ file: records[0], theme: 'ember', ratio: '16:9' });
          setJobs((prev) => [job, ...prev]);
          setPage('queue');
        } catch (error) {
          pushToast({ tone: 'error', title: '生成失败', detail: String((error as Error)?.message || error) });
        }
        return;
      }

      const records = await api.pickFiles({ title: template.title, filters });
      if (!records.length) return;
      setBatch({ mode: 'convert' });
      setDirection({ from: template.from[0] || 'auto', to: template.to });
      addRecords(records, template.action.targetId, template.action.quality);
      setPage('converter');
      pushToast({
        tone: 'info',
        title: `已加入 ${records.length} 个文件`,
        detail: `目标格式：${template.to.toUpperCase()} · 检查后点「开始转换」`,
      });
    },
    [api, addRecords, pushToast],
  );

  /* ------------------------------------------------------------- shortcuts */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        pickAndAdd();
      }
      if (mod && ['1', '2', '3', '4', '5', '6'].includes(event.key)) {
        event.preventDefault();
        setPage((['converter', 'scan', 'library', 'ppt', 'queue', 'settings'] as Page[])[Number(event.key) - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickAndAdd]);

  // Never let a dropped file navigate the window away from the app.
  useEffect(() => {
    const stop = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  const activeJobs = jobs.filter((job) => job.status === 'running' || job.status === 'queued').length;
  const isMac = info?.platform === 'darwin';

  if (!info) {
    return (
      <div className="app">
        <TitleBar pageLabel={PAGE_LABEL[page]} isMac={isMac} />
        <div className="shell">
          <div className="rail" />
          <main className="stage">
            <div className="page">
              <p className="page-sub">正在检查本机引擎…</p>
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className={`app ${isMac ? 'is-mac' : ''}`}>
      <TitleBar pageLabel={PAGE_LABEL[page]} isMac={isMac} />
      <div className="shell">
        <Rail
          page={page}
          onNavigate={(next) => {
            if (next === 'library') setLibrarySeed('');
            setPage(next);
          }}
          activeJobs={activeJobs}
          tools={tools}
          settings={settings}
          onOpenFolder={() => api.openFolder(settings?.outputDir)}
        />
        <main className="stage">
          {page === 'converter' && (
            <Converter
              items={items}
              jobs={jobs}
              batch={batch}
              quality={quality}
              settings={settings}
              tools={tools}
              onAddFiles={() => pickAndAdd()}
              onDrop={handleDrop}
              onStartAll={startAll}
              onStartMerge={startMerge}
              onCancelMerge={() => {
                setBatch({ mode: 'convert' });
                setItems([]);
              }}
              onRemove={removeItem}
              onChangeTarget={changeTarget}
              onMove={moveItem}
              onQuality={changeQuality}
              direction={direction}
              onDirection={changeDirection}
              onOpenLibrary={(seed) => {
                setLibrarySeed(seed || '');
                setPage('library');
              }}
              onUseTemplate={applyTemplate}
              onChangeOutput={async () => {
                const result = await api.pickOutputDir();
                if (result?.error) pushToast({ tone: 'error', title: '无法使用这个文件夹', detail: result.error });
                else if (result?.settings) setSettings(result.settings);
              }}
            />
          )}
          {page === 'library' && <Library templates={TEMPLATES} onUse={applyTemplate} initialQuery={librarySeed} />}
          {page === 'scan' && (
            <ScanStudio
              onGenerated={(job) => {
                setJobs((prev) => [job, ...prev.filter((entry) => entry.id !== job.id)]);
                setPage('queue');
              }}
              onToast={pushToast}
            />
          )}
          {page === 'ppt' && (
            <PptStudio
              onGenerated={(job) => {
                setJobs((prev) => [job, ...prev.filter((entry) => entry.id !== job.id)]);
                setPage('queue');
              }}
              onToast={pushToast}
            />
          )}
          {page === 'queue' && (
            <QueuePage
              jobs={jobs}
              onReveal={(path) => api.reveal(path)}
              onCancel={(id) => {
                setJobs((prev) =>
                  prev.map((job) => (job.id === id ? { ...job, status: 'cancelled', message: '已取消' } : job)),
                );
                api.cancel(id).catch(() => {});
              }}
              onCancelAll={() => {
                setJobs((prev) =>
                  prev.map((job) =>
                    job.status === 'running' || job.status === 'queued'
                      ? { ...job, status: 'cancelled', message: '已取消' }
                      : job,
                  ),
                );
                api.cancelAll().catch(() => {});
              }}
            />
          )}
          {page === 'settings' && (
            <SettingsPage
              info={info}
              tools={tools}
              settings={settings}
              quality={quality}
              onQuality={changeQuality}
              onRefreshTools={async () => {
                const next = await api.refreshTools();
                setTools(next);
                pushToast({
                  tone: 'info',
                  title: '引擎检测完成',
                  detail: next.ffmpeg ? `FFmpeg ${next.versions.ffmpeg || '就绪'}` : '未找到 FFmpeg',
                });
              }}
              onPickOutput={async () => {
                const result = await api.pickOutputDir();
                if (result?.error) pushToast({ tone: 'error', title: '无法使用这个文件夹', detail: result.error });
                else if (result?.settings) {
                  setSettings(result.settings);
                  pushToast({ tone: 'ok', title: '输出位置已更新', detail: result.settings.outputDir });
                }
              }}
              onOpenExternal={(url) => api.openExternal(url)}
              onOpenFolder={() => api.openFolder(settings?.outputDir)}
            />
          )}
        </main>
      </div>
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))} />
    </div>
  );
}
