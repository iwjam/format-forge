import { Icon, type IconName } from './Icon';
import type { Page, Settings } from '../types';

interface RailProps {
  page: Page;
  onNavigate: (page: Page) => void;
  activeJobs: number;
  tools: { ffmpeg: string | null; office: { kind: string } | null; versions: { ffmpeg: string } } | null;
  settings: Settings | null;
  onOpenFolder: () => void;
}

const NAV: { id: Page; label: string; icon: IconName }[] = [
  { id: 'converter', label: '转换台', icon: 'convert' },
  { id: 'scan', label: '扫描', icon: 'image' },
  { id: 'library', label: '模板库', icon: 'library' },
  { id: 'ppt', label: 'PPT 工作室', icon: 'doc' },
  { id: 'queue', label: '队列', icon: 'queue' },
];

export function Rail({ page, onNavigate, activeJobs, tools, settings, onOpenFolder }: RailProps) {
  return (
    <aside className="rail">
      <div className="rail-section">工作台</div>
      <nav className="rail-nav" aria-label="主导航">
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`rail-item ${page === item.id ? 'is-active' : ''}`}
            onClick={() => onNavigate(item.id)}
          >
            <Icon name={item.icon} size={17} />
            <span>{item.label}</span>
            {item.id === 'queue' && activeJobs > 0 && <span className="count mono">{activeJobs}</span>}
          </button>
        ))}
      </nav>

      <div className="rail-section" style={{ marginTop: 22 }}>
        系统
      </div>
      <nav className="rail-nav" aria-label="设置">
        <button
          type="button"
          className={`rail-item ${page === 'settings' ? 'is-active' : ''}`}
          onClick={() => onNavigate('settings')}
        >
          <Icon name="settings" size={17} />
          <span>设置</span>
        </button>
      </nav>

      <div className="rail-gap" />

      <div className="rail-foot">
        <div className="engine-line">
          <span className={`dot ${tools?.ffmpeg ? 'is-ok' : 'is-warn'}`} />
          <span className="name">FFmpeg</span>
          <span>{tools?.ffmpeg ? (tools.versions.ffmpeg || '已就绪').split(/[\s-]/)[0] : '未找到'}</span>
        </div>
        <div className="engine-line">
          <span className={`dot ${tools?.office ? 'is-ok' : 'is-warn'}`} />
          <span className="name">LibreOffice</span>
          <span>{tools?.office ? (tools.office.kind === 'harness' ? 'Kit 就绪' : '已就绪') : '未安装'}</span>
        </div>
        <button type="button" className="rail-out" onClick={onOpenFolder} title={settings?.outputDir || ''}>
          <Icon name="folder" size={14} />
          <span>输出文件夹</span>
        </button>
      </div>
    </aside>
  );
}
