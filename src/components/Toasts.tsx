import { Icon } from './Icon';
import type { Toast } from '../types';

interface ToastsProps {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  if (!toasts.length) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast is-${toast.tone}`}>
          <span className="icon">
            <Icon name={toast.tone === 'ok' ? 'check' : toast.tone === 'error' ? 'alert' : 'info'} size={16} />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="toast-title">{toast.title}</div>
            {toast.detail && <div className="toast-detail">{toast.detail}</div>}
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  toast.action?.run();
                  onDismiss(toast.id);
                }}
              >
                {toast.action.label} →
              </button>
            )}
          </div>
          <button type="button" className="btn-icon" style={{ color: 'var(--color-stage-muted)' }} onClick={() => onDismiss(toast.id)} aria-label="关闭">
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
