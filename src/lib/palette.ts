import { useEffect, useState } from 'react'

/**
 * Channel palette. CH1–CH4 follow the Rigol/Siglent oscilloscope defaults (yellow, cyan,
 * magenta, green) — the colours anyone who has used a bench scope already reads as "channel 1".
 */
export const CHANNEL_COLORS = [
  '#f5d442', // CH1 yellow
  '#3dd6d0', // CH2 cyan
  '#e060e0', // CH3 magenta
  '#5ad45a', // CH4 green
  '#4a8df0', // CH5 blue
  '#a8e05f', // CH6 lime
  '#b48af0', // CH7 violet
  '#ef6a6a', // CH8 red
  '#ff9f43', // CH9 orange
  '#2dd4bf', // CH10 teal
  '#ff7eb6', // CH11 pink
  '#d9d94a', // CH12 olive
]

/** Darker set for the light theme so traces stay legible on a white scope face. */
export const CHANNEL_COLORS_LIGHT = [
  '#b89a00',
  '#0a8f8a',
  '#a832a8',
  '#1f8a1f',
  '#1f5fd0',
  '#5a9a10',
  '#7a4ad0',
  '#c43a3a',
  '#c86a10',
  '#0a8070',
  '#c8407a',
  '#7a7a00',
]

/** Is the OS in light mode? React-friendly (state set in an effect, not read during render). */
export function useSystemLight(): boolean {
  const [light, setLight] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const update = () => setLight(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return light
}

/** Palette for a theme choice. Pure: no DOM access, safe to call during render. */
export function paletteFor(
  theme: 'dark' | 'light' | 'system',
  crt: boolean,
  systemLight: boolean,
): string[] {
  if (crt) return CHANNEL_COLORS
  if (theme === 'light') return CHANNEL_COLORS_LIGHT
  if (theme === 'system' && systemLight) return CHANNEL_COLORS_LIGHT
  return CHANNEL_COLORS
}
