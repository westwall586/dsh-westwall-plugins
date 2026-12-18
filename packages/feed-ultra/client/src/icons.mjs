/** Plugin icons. Inline SVGs inherit the host color through currentColor. */

import { createElement } from 'react';
import bestblogsLogo from './brand/bestblogs-header-logo.webp';

function svg(size, attributes, children) {
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      focusable: 'false',
      ...attributes,
    },
    ...children,
  );
}

/** Sidebar entry: a reading card with ruled lines. */
export function PanelIcon({ size = 16, active = false, className }) {
  return svg(size, { strokeWidth: active ? 1.7 : 1.4, className }, [
    createElement('rect', { key: 'frame', x: 2.5, y: 2.5, width: 11, height: 11, rx: 2.5 }),
    createElement('path', { key: 'lines', d: 'M5 6.2h4.2M5 8.6h6M5 11h3' }),
  ]);
}

export function ChevronLeftIcon({ size = 14, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('path', { key: 'chevron', d: 'M10 4 6 8l4 4' }),
  ]);
}

export function ChevronRightIcon({ size = 14, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('path', { key: 'chevron', d: 'M6 4l4 4-4 4' }),
  ]);
}

export function RefreshIcon({ size = 12, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('path', { key: 'arc', d: 'M13.5 8a5.5 5.5 0 1 1-1.9-4.2M13.5 2.5V6H10' }),
  ]);
}

export function StarIcon({ size = 11, className }) {
  return svg(size, { viewBox: '0 0 24 24', strokeWidth: 1.8, className }, [
    createElement('path', {
      key: 'star',
      d: 'M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z',
    }),
  ]);
}

export function CheckIcon({ size = 13, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('path', { key: 'check', d: 'M3 8.5 6.5 12 13 4.8' }),
  ]);
}

export function OpenIcon({ size = 13, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('path', { key: 'frame', d: 'M6.5 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.3 2.7 7.5 8.5' }),
  ]);
}

/** A tweet row's delete action: a bin for removing the bookmark on X. */
export function TrashIcon({ size = 13, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('path', {
      key: 'bin',
      d: 'M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.5 8h5l.5-8M6.8 6.8v3.6M9.2 6.8v3.6',
    }),
  ]);
}

/** Video badge on a brief cover: a filled triangle in the current color. */
export function PlayIcon({ size = 8, className }) {
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 16 16',
      fill: 'currentColor',
      stroke: 'none',
      className,
      'aria-hidden': true,
      focusable: 'false',
    },
    createElement('path', { key: 'play', d: 'M4.5 3.2v9.6l8-4.8z' }),
  );
}

/** Rail footer: a gear for the settings view. */
export function SettingsIcon({ size = 12, className }) {
  return svg(size, { strokeWidth: 1.4, className }, [
    createElement('circle', { key: 'hub', cx: 8, cy: 8, r: 2.1 }),
    createElement('path', {
      key: 'teeth',
      d: 'M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1',
    }),
  ]);
}

/** Filters row: a checked box with trailing rows, the select-mode toggle. */
export function SelectIcon({ size = 12, className }) {
  return svg(size, { strokeWidth: 1.5, className }, [
    createElement('rect', { key: 'box', x: 2.5, y: 2.5, width: 7, height: 7, rx: 1.5 }),
    createElement('path', { key: 'check', d: 'M4.6 6 5.8 7.2 8 4.8M11 8.5h2.5M11 12h3' }),
  ]);
}

// Neutral glyphs shared by navigation and the reading column; source logos use BRAND_ICONS.
const CHANNEL_PATHS = new Map([
  ['all', 'M2 2h4.5v4.5H2zM9.5 2H14v4.5H9.5zM2 9.5h4.5V14H2zM9.5 9.5H14V14H9.5z'],
  ['rss', 'M2.5 2.5a11 11 0 0 1 11 11M2.5 7a6.5 6.5 0 0 1 6.5 6.5M3 12a.8.8 0 1 0 .01 0'],
]);

const BRAND_ICONS = new Map([
  ['github_trending', {
    viewBox: '0 0 32 32',
    path: 'M16 0C7.16 0 0 7.16 0 16C0 23.08 4.58 29.06 10.94 31.18C11.74 31.32 12.04 30.84 12.04 30.42C12.04 30.04 12.02 28.78 12.02 27.44C8 28.18 6.96 26.46 6.64 25.56C6.46 25.1 5.68 23.68 5 23.3C4.44 23 3.64 22.26 4.98 22.24C6.24 22.22 7.14 23.4 7.44 23.88C8.88 26.3 11.18 25.62 12.1 25.2C12.24 24.16 12.66 23.46 13.12 23.06C9.56 22.66 5.84 21.28 5.84 15.16C5.84 13.42 6.46 11.98 7.48 10.86C7.32 10.46 6.76 8.82 7.64 6.62C7.64 6.62 8.98 6.2 12.04 8.26C13.32 7.9 14.68 7.72 16.04 7.72C17.4 7.72 18.76 7.9 20.04 8.26C23.1 6.18 24.44 6.62 24.44 6.62C25.32 8.82 24.76 10.46 24.6 10.86C25.62 11.98 26.24 13.4 26.24 15.16C26.24 21.3 22.5 22.66 18.94 23.06C19.52 23.56 20.02 24.52 20.02 26.02C20.02 28.16 20 29.88 20 30.42C20 30.84 20.3 31.34 21.1 31.18C27.42 29.06 32 23.06 32 16C32 7.16 24.84 0 16 0V0Z',
    fillRule: 'evenodd',
    clipRule: 'evenodd',
  }],
  ['x_bookmarks', {
    viewBox: '0 0 24 24',
    path: 'M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z',
  }],
  // The transparent favicon loses its outline at 16px on dark; the header logo keeps its cream tile.
  ['bestblogs_brief', { image: bestblogsLogo }],
]);

function brandIcon(id, brand) {
  const className = `dl-channel-icon dl-channel-icon--${id}`;
  if (brand.image) {
    return createElement('img', {
      className,
      src: brand.image,
      alt: '',
      'aria-hidden': 'true',
      draggable: false,
    });
  }
  return createElement('svg', {
    width: 16,
    height: 16,
    viewBox: brand.viewBox,
    fill: 'currentColor',
    stroke: 'none',
    className,
    'aria-hidden': 'true',
    focusable: 'false',
  }, createElement('path', {
    key: 'brand',
    d: brand.path,
    fillRule: brand.fillRule,
    clipRule: brand.clipRule,
  }));
}

export function ChannelIcon({ id }) {
  const path = CHANNEL_PATHS.get(id);
  if (path) {
    return svg(16, { className: `dl-channel-icon dl-channel-icon--${id}`, strokeWidth: 1.45 }, [
      createElement('path', { key: 'channel', d: path }),
    ]);
  }
  const brand = BRAND_ICONS.get(id);
  if (brand) return brandIcon(id, brand);
  return createElement(PanelIcon, { className: 'dl-channel-icon' });
}
