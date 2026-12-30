import type { SVGProps } from 'react'

/** Monoline icon set: 16 px grid, 1.6 px stroke, currentColor. No emoji anywhere in the UI. */
export type IconName =
  | 'plug'
  | 'unplug'
  | 'plus'
  | 'refresh'
  | 'chevron'
  | 'play'
  | 'pause'
  | 'fit'
  | 'download'
  | 'image'
  | 'trash'
  | 'copy'
  | 'search'
  | 'terminal'
  | 'wave'
  | 'grid'
  | 'split'
  | 'sun'
  | 'moon'
  | 'crt'
  | 'volume'
  | 'volume-off'
  | 'trophy'
  | 'github'
  | 'install'
  | 'send'
  | 'slider'
  | 'square'
  | 'gauge'
  | 'bar'
  | 'info'
  | 'warning'
  | 'close'
  | 'external'
  | 'file'
  | 'cpu'
  | 'wave-off'
  | 'digits'

const PATHS: Record<IconName, string | string[]> = {
  plug: ['M5 2v4', 'M11 2v4', 'M3 6h10v3a5 5 0 0 1-10 0V6z', 'M8 14v2'],
  unplug: ['M5 2v4', 'M11 2v4', 'M3 6h10v3a5 5 0 0 1-10 0V6z', 'M8 14v2', 'M2 2l12 12'],
  plus: ['M8 3v10', 'M3 8h10'],
  refresh: ['M13 8a5 5 0 1 1-1.5-3.6', 'M13 2v3h-3'],
  chevron: 'M4 6l4 4 4-4',
  play: 'M4 3l9 5-9 5V3z',
  pause: ['M5 3v10', 'M11 3v10'],
  fit: ['M2 6V2h4', 'M14 6V2h-4', 'M2 10v4h4', 'M14 10v4h-4'],
  download: ['M8 2v8', 'M4 7l4 4 4-4', 'M2 13h12'],
  image: ['M2 3h12v10H2V3z', 'M2 10l3-3 3 3 2-2 4 4', 'M10.5 6.5h.01'],
  trash: ['M3 4h10', 'M6 4V2h4v2', 'M4 4l1 10h6l1-10', 'M6.5 7v4', 'M9.5 7v4'],
  copy: ['M5 5h9v9H5V5z', 'M3 11V2h9'],
  search: ['M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', 'M10.5 10.5L14 14'],
  terminal: ['M2 3h12v10H2V3z', 'M4 6l2.5 2L4 10', 'M8 10h4'],
  wave: 'M1 8h2l2-5 3 10 2-7 1.5 2H15',
  'wave-off': ['M1 8h2l2-5 3 10 2-7 1.5 2H15', 'M2 2l12 12'],
  grid: ['M2 2h5v5H2V2z', 'M9 2h5v5H9V2z', 'M2 9h5v5H2V9z', 'M9 9h5v5H9V9z'],
  split: ['M2 2h12v5H2V2z', 'M2 9h12v5H2V9z'],
  sun: [
    'M8 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    'M8 1v2',
    'M8 13v2',
    'M1 8h2',
    'M13 8h2',
    'M3 3l1.5 1.5',
    'M11.5 11.5L13 13',
    'M13 3l-1.5 1.5',
    'M4.5 11.5L3 13',
  ],
  moon: 'M13 10.5A6 6 0 0 1 5.5 3a6 6 0 1 0 7.5 7.5z',
  crt: ['M2 3h12v8H2V3z', 'M6 14h4', 'M8 11v3'],
  volume: ['M2 6h3l4-3v10L5 10H2V6z', 'M11 5.5a3.5 3.5 0 0 1 0 5', 'M12.5 3.5a6 6 0 0 1 0 9'],
  'volume-off': ['M2 6h3l4-3v10L5 10H2V6z', 'M11 6l3 4', 'M14 6l-3 4'],
  trophy: [
    'M4 2h8v4a4 4 0 0 1-8 0V2z',
    'M4 3H2v1a2 2 0 0 0 2 2',
    'M12 3h2v1a2 2 0 0 1-2 2',
    'M8 10v3',
    'M5 14h6',
  ],
  github:
    'M8 1a7 7 0 0 0-2.2 13.6c.35.06.48-.15.48-.34v-1.2c-1.95.42-2.36-.94-2.36-.94-.32-.8-.78-1.02-.78-1.02-.64-.44.05-.43.05-.43.7.05 1.08.72 1.08.72.63 1.08 1.65.77 2.05.59.06-.46.25-.77.45-.95-1.56-.18-3.2-.78-3.2-3.46 0-.76.27-1.4.72-1.88-.07-.18-.31-.9.07-1.86 0 0 .59-.19 1.92.72a6.7 6.7 0 0 1 3.5 0c1.33-.91 1.92-.72 1.92-.72.38.97.14 1.68.07 1.86.45.5.72 1.12.72 1.88 0 2.69-1.64 3.28-3.2 3.45.25.22.48.64.48 1.3v1.92c0 .19.13.4.48.34A7 7 0 0 0 8 1z',
  install: ['M8 2v7', 'M5 6l3 3 3-3', 'M2 11v3h12v-3'],
  send: 'M2 8l12-6-4 12-2.5-4.5L2 8z',
  slider: ['M2 8h12', 'M5 5v6', 'M11 5v6'],
  square: 'M3 3h10v10H3V3z',
  gauge: ['M8 14A6 6 0 1 1 8.01 14', 'M8 14l3-4'],
  bar: ['M2 13h12', 'M4 13V8', 'M8 13V4', 'M12 13v-3'],
  info: ['M8 14A6 6 0 1 1 8 2a6 6 0 0 1 0 12z', 'M8 7v4', 'M8 5h.01'],
  warning: ['M8 2l6.5 12h-13L8 2z', 'M8 6v4', 'M8 12h.01'],
  close: ['M3 3l10 10', 'M13 3L3 13'],
  external: ['M8 2h6v6', 'M14 2L6 10', 'M12 9v5H2V4h5'],
  file: ['M4 1h5l3 3v11H4V1z', 'M9 1v3h3'],
  cpu: [
    'M4 4h8v8H4V4z',
    'M6.5 6.5h3v3h-3z',
    'M6 1v3',
    'M10 1v3',
    'M6 12v3',
    'M10 12v3',
    'M1 6h3',
    'M1 10h3',
    'M12 6h3',
    'M12 10h3',
  ],
  digits: ['M2 4h4v8H2V4z', 'M10 4h4v8h-4V4z'],
}

export interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName
  size?: number
}

export function Icon({ name, size = 16, ...rest }: IconProps) {
  const d = PATHS[name]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {typeof d === 'string' ? <path d={d} /> : d.map((p, i) => <path key={i} d={p} />)}
    </svg>
  )
}

/** The StopBits mark: a UART frame with the stop bit in accent. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path
        d="M2 8 H5 V24 H7.5 V8 H10 V24 H12.5 V8 H15 V24 H17.5 V8 H20 V24 H22.5 V8 H25 V24 H27.5 V8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinejoin="round"
        strokeLinecap="square"
      />
      <path
        d="M27.5 8 H30"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="3.4"
        strokeLinecap="square"
      />
    </svg>
  )
}
