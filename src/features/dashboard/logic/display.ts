// Dashboard helpers: number formatting.
// Colors come from the app theme (lib/theme.tsx), so the dashboard follows light and dark mode.
export type { Palette } from '../../../shared/theme/theme'

/** Numbers line up in columns */
export const tabular = { fontVariant: ['tabular-nums'] as any }

export const money = (n: number) =>
    `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Whole dollars, for big headline numbers and compact labels */
export const dollars = (n: number) =>
    `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st, 22nd, 23rd … 31st */
export function ordinal(n: number): string {
    const tens = n % 100
    if (tens >= 11 && tens <= 13) return `${n}th`
    return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}
