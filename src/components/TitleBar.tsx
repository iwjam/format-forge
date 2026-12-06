import { Icon } from './Icon';
import { BrandMark } from './BrandMark';
import { bridge } from '../lib/bridge';

interface TitleBarProps {
  pageLabel: string;
  isMac: boolean;
}

export function TitleBar({ pageLabel, isMac }: TitleBarProps) {
  const api = bridge();
  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <BrandMark size={22} />
        <span className="titlebar-name">格式工坊</span>
        <span className="titlebar-latin">FORMATFORGE</span>
      </div>
      <div className="titlebar-spacer" />
      <span className="titlebar-page">{pageLabel}</span>
      {!isMac && (
        <div className="win-controls">
          <button className="win-btn" type="button" onClick={() => api.window.minimize()} aria-label="最小化">
            <Icon name="minimize" size={14} />
          </button>
          <button className="win-btn" type="button" onClick={() => api.window.maximize()} aria-label="最大化">
            <Icon name="maximize" size={12} />
          </button>
          <button
            className="win-btn is-close"
            type="button"
            onClick={() => api.window.close()}
            aria-label="关闭"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </header>
  );
}
