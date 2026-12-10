import type { PaletteColor } from '../data/flowchart';

interface EdgeColors {
  line: string;
  text: string;
  textShadow?: string;
}

export const EDGE_PALETTE: Record<PaletteColor | 'default', EdgeColors> = {
  red:     { line: '#dc2626', text: '#fef2f2' },
  orange:  { line: '#ea580c', text: '#fff7ed' },
  amber:   { line: '#d97706', text: '#fffbeb' },
  yellow:  { line: '#ca8a04', text: '#fefce8' },
  lime:    { line: '#65a30d', text: '#f7fee7' },
  green:   { line: '#16a34a', text: '#f0fdf4' },
  emerald: { line: '#059669', text: '#ecfdf5' },
  teal:    { line: '#0d9488', text: '#f0fdfa' },
  cyan:    { line: '#0891b2', text: '#ecfeff' },
  sky:     { line: '#0284c7', text: '#f0f9ff' },
  'light-blue': { line: '#7dd3fc', text: '#082f49', textShadow: 'transparent' },
  blue:    { line: '#2563eb', text: '#eff6ff' },
  indigo:  { line: '#4f46e5', text: '#eef2ff' },
  violet:  { line: '#7c3aed', text: '#f5f3ff' },
  purple:  { line: '#9333ea', text: '#faf5ff' },
  fuchsia: { line: '#c026d3', text: '#fdf4ff' },
  pink:    { line: '#db2777', text: '#fdf2f8' },
  gray:    { line: '#4b5563', text: '#f9fafb' },
  default: { line: '#059669', text: '#ecfdf5' },
};

export function edgeLabelStyle({ line, text, textShadow = '#000' }: EdgeColors): string {
  return `--edge-color: ${line}; --edge-caption: ${text}; --edge-caption-shadow: ${textShadow};`;
}
