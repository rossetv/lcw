import type { Row } from '../hooks/lcw-mod.mjs'

/** One open session, as the list shows it. Times are milliseconds since the epoch. */
export interface SessionLine {
  id: string
  name: string
  state: 'waits' | 'work' | 'quiet'
  since: number
  words?: string | null
  asks?: { kind: 'question' | 'permission'; text?: string | null; tool?: string | null } | null
  /** What the session wrote about itself. */
  own?: { on?: string | null; files?: string[] | null; waits?: string | null; at: number } | null
  /** Paths from the repository's root; `more` counts those left out of the list. */
  files?: { list: string[]; more: number } | null
  agents?: number
  shells?: number
  run?: { stage: string; progress?: string | null } | null
  landing?: unknown
}
export interface SessionGoal {
  title: string
  members: string[]
  speaker: string | null
  /** The latest two that stand, newest first. */
  announcements: { at: number; text: string }[]
}

export function sessionsRows(input: { lines?: SessionLine[]; goals?: SessionGoal[]; me?: string }, cols: number, now: number, maxRows?: number): Row[]
