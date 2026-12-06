import { Icon } from '../components/Icon';
import { BrandMark } from '../components/BrandMark';
import { shortenPath } from '../lib/format';
import type { AppInfo, Settings } from '../types';

interface SettingsPageProps {
  info: AppInfo;
  tools: AppInfo['tools'] | null;
  settings: Settings | null;
  quality: Settings['quality'];
  onQuality: (quality: Settings['quality']) => void;
  onRefreshTools: () => void;
  onPickOutput: () => void;
  onOpenExternal: (url: string) => void;
  onOpenFolder: () => void;
}

const QUALITY: { id: Settings['quality']; label: string; hint: string }[] = [
  { id: 'high', label: '高', hint: '原尺寸 / 320 kbps' },
  { id: 'medium', label: '标准', hint: '≤1080p / 192 kbps' },
  { id: 'low', label: '小', hint: '≤720p / 128 kbps' },
];

export function SettingsPage({
  info,
  tools,
  settings,
  quality,
  onQuality,
  onRefreshTools,
  onPickOutput,
  onOpenExternal,
  onOpenFolder,
}: SettingsPageProps) {
  const ffmpegPath = tools?.ffmpeg;
  const officePath = tools?.office?.path;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">设置</h1>
          <p className="page-sub">引擎在哪、文件存哪、默认转多狠，都在这一页。</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={onRefreshTools}>
            <Icon name="refresh" size={15} />
            重新检测引擎
          </button>
        </div>
      </header>

      <div className="settings">
        <section className="setting-block">
          <h2>转换引擎</h2>
          <div className="setting-row">
            <div>
              <div className="k">FFmpeg</div>
              <div className="hint">
                {ffmpegPath
                  ? '音视频、图片、GIF 的转码都靠它。'
                  : '没找到 FFmpeg。音视频与图片转换会不可用，安装后点「重新检测引擎」。'}
              </div>
            </div>
            <div className="v">
              <span className={`dot ${ffmpegPath ? 'is-ok' : 'is-warn'}`} />
              <span className="path-mono" title={ffmpegPath || '未找到'}>
                {ffmpegPath ? shortenPath(ffmpegPath, 44) : '未找到'}
              </span>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <div className="k">LibreOffice</div>
              <div className="hint">
                {officePath
                  ? 'Word / PPT / Excel 与 PDF 之间的转换由它完成。'
                  : '没找到 LibreOffice。文档类模板会不可用；它免费，装好再检测一次。'}
              </div>
            </div>
            <div className="v">
              <span className={`dot ${officePath ? 'is-ok' : 'is-warn'}`} />
              <span className="path-mono" title={officePath || '未找到'}>
                {officePath ? shortenPath(officePath, 44) : '未找到'}
              </span>
            </div>
          </div>
          {!ffmpegPath && (
            <div className="setting-row">
              <div className="hint">FFmpeg 是免费的命令行工具，装完不需要重启本应用。</div>
              <div className="v">
                <button type="button" className="btn btn-sm" onClick={() => onOpenExternal('https://ffmpeg.org/download.html')}>
                  打开下载页
                  <Icon name="external" size={13} />
                </button>
              </div>
            </div>
          )}
          {!officePath && (
            <div className="setting-row">
              <div className="hint">LibreOffice 免费，安装时勾选「完整安装」即可带上转换组件。</div>
              <div className="v">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenExternal('https://www.libreoffice.org/download/download-libreoffice/')}
                >
                  打开下载页
                  <Icon name="external" size={13} />
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="setting-block">
          <h2>输出</h2>
          <div className="setting-row">
            <div>
              <div className="k">输出文件夹</div>
              <div className="hint">转换结果默认放这里。如果这个位置写不进去，会自动退到桌面 / 文档 / 下载，并告诉你实际存到哪。</div>
            </div>
            <div className="v">
              <button type="button" className="btn btn-sm" onClick={onOpenFolder}>
                打开
              </button>
              <button type="button" className="btn btn-sm" onClick={onPickOutput}>
                更改
              </button>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <div className="k">默认质量</div>
              <div className="hint">新加入的文件默认使用这一档，单个文件仍可在转换台覆盖。</div>
            </div>
            <div className="v">
              <div className="seg" style={{ width: 180 }}>
                {QUALITY.map((option) => (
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
            </div>
          </div>
          <div className="setting-row">
            <div>
              <div className="k">当前输出路径</div>
            </div>
            <div className="v">
              <span className="path-mono" title={settings?.outputDir}>
                {settings?.outputDir ? shortenPath(settings.outputDir, 52) : '未设置'}
              </span>
            </div>
          </div>
        </section>

        <section className="setting-block">
          <h2>关于</h2>
          <div className="about">
            <div className="mark-line">
              <BrandMark size={24} />
              <strong>格式工坊 FormatForge</strong>
              <span className="mono" style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                v{info.version}
              </span>
            </div>
            <p>
              本地优先的文件格式转换台。没有账号、没有云、没有遥测；文件只在你这台电脑的磁盘上读写。
              音视频与图片靠 FFmpeg，Office 文档靠 LibreOffice，文本与 PDF 拼接是应用自带的。
            </p>
            <div style={{ display: 'flex', gap: 14, marginTop: 4 }}>
              <button
                type="button"
                className="link"
                style={{ background: 'none', border: 0, padding: 0 }}
                onClick={() => onOpenExternal('https://github.com/iwjam/format-forge')}
              >
                项目主页
              </button>
              <button
                type="button"
                className="link"
                style={{ background: 'none', border: 0, padding: 0 }}
                onClick={() => onOpenExternal('https://github.com/iwjam/format-forge/blob/main/LICENSE')}
              >
                MIT 许可证
              </button>
              <span className="mono" style={{ fontSize: 11 }}>
                {info.platform} · {info.arch}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
