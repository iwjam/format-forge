import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'convert'
  | 'library'
  | 'queue'
  | 'settings'
  | 'upload'
  | 'folder'
  | 'external'
  | 'search'
  | 'close'
  | 'minimize'
  | 'maximize'
  | 'check'
  | 'alert'
  | 'play'
  | 'stop'
  | 'refresh'
  | 'plus'
  | 'chevron'
  | 'arrow'
  | 'file'
  | 'image'
  | 'audio'
  | 'video'
  | 'doc'
  | 'text'
  | 'trash'
  | 'info';

const PATHS: Record<IconName, ReactNode> = {
  convert: (
    <>
      <path d="M4 7h11l-2.5-2.5" />
      <path d="M16 17H5l2.5 2.5" />
    </>
  ),
  library: (
    <>
      <rect x="3.5" y="3.5" width="6" height="6" />
      <rect x="10.5" y="3.5" width="6" height="6" />
      <rect x="3.5" y="10.5" width="6" height="6" />
      <rect x="10.5" y="10.5" width="6" height="6" />
    </>
  ),
  queue: (
    <>
      <path d="M7 5h10M7 10h10M7 15h10" />
      <circle cx="3.5" cy="5" r=".6" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="10" r=".6" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="15" r=".6" fill="currentColor" stroke="none" />
    </>
  ),
  settings: (
    <>
      <path d="M3 6h9M15 6h2M3 14h2M8 14h9" />
      <circle cx="13.5" cy="6" r="1.6" />
      <circle cx="6.5" cy="14" r="1.6" />
    </>
  ),
  upload: (
    <>
      <path d="M10 13V4.5" />
      <path d="M6.5 8 10 4.5 13.5 8" />
      <path d="M4 12.5v2.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2.5" />
    </>
  ),
  folder: (
    <>
      <path d="M3.5 6.2a1 1 0 0 1 1-1h3l1.5 1.8h6.5a1 1 0 0 1 1 1v6.8a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z" />
    </>
  ),
  external: (
    <>
      <path d="M11 4h5v5" />
      <path d="M16 4 9 11" />
      <path d="M14 12.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h2.5" />
    </>
  ),
  search: (
    <>
      <circle cx="9" cy="9" r="4.6" />
      <path d="m12.4 12.4 3.4 3.4" />
    </>
  ),
  close: <path d="m5 5 10 10M15 5 5 15" />,
  minimize: <path d="M4.5 10h11" />,
  maximize: <rect x="5" y="5" width="10" height="10" />,
  check: <path d="m4.5 10.5 3.6 3.6L15.5 6.5" />,
  alert: (
    <>
      <path d="M10 4.2 17 16H3Z" />
      <path d="M10 8.5v3.2" />
      <circle cx="10" cy="14" r=".6" fill="currentColor" stroke="none" />
    </>
  ),
  play: <path d="M7 4.8v10.4L15.5 10Z" />,
  stop: <rect x="5.5" y="5.5" width="9" height="9" rx=".5" />,
  refresh: (
    <>
      <path d="M16 10a6 6 0 1 1-1.8-4.3" />
      <path d="M16.2 4v3.4h-3.4" />
    </>
  ),
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  chevron: <path d="m6 8 4 4 4-4" />,
  arrow: <path d="M4 10h11.5M11.5 5.5 16 10l-4.5 4.5" />,
  file: (
    <>
      <path d="M5 3.5h6l4 4v9H5Z" />
      <path d="M11 3.5v4h4" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="13" height="11" rx="1" />
      <circle cx="7.4" cy="8.2" r="1.1" />
      <path d="m4.5 13.5 3.6-3.2 3 2.6 2.2-2 2.2 2" />
    </>
  ),
  audio: (
    <>
      <path d="M4 8v4M7 5.5v9M10 7v6M13 4.5v11M16 8v4" />
    </>
  ),
  video: (
    <>
      <rect x="3.5" y="5.5" width="9.5" height="9" rx="1" />
      <path d="m13 9 3.5-2v6L13 11" />
    </>
  ),
  doc: (
    <>
      <path d="M5.5 3.5h5l4 4v9h-9Z" />
      <path d="M8 9h4M8 12h4" />
    </>
  ),
  text: (
    <>
      <path d="M4 6h12M4 10h9M4 14h12" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 9v4" />
      <circle cx="10" cy="6.8" r=".6" fill="currentColor" stroke="none" />
    </>
  ),
};

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
