import type { Row } from '../hooks/lcw-mod.mjs'

/** One open session, as the list shows it. Times are milliseconds since the epoch. */
export interface SessionLine {
  id: string
  /** The id's first eight characters where no name is on record. */
  name: string
  project?: string | null
  state: 'waits' | 'work' | 'idle'
  since: number
  words?: string | null
  asks?: { kind: 'question' | 'permission'; text?: string | null; tool?: string | null } | null
  /** What the session wrote about itself. */
  own?: { on?: string | null; files?: string[] | null; waits?: string | null; at: number; onAt?: number | null } | null
  /** Paths from the repository's root; `more` counts those left out of the list. */
  files?: { list: string[]; more: number; from?: string | null } | null
  agents?: number
  shells?: number
  run?: { stage: string; progress?: string | null; title?: string | null } | null
  landing?: unknown
  /** Its pull request's number while that is not on the main branch. */
  pr?: number | null
  /** Whether it can be closed with nothing lost; null where that was not looked at or could not be told. */
  close?: boolean | null
  /** Its last message to the person holds a question. */
  asked?: boolean | null
  /** It will wake by itself: a wakeup or a schedule of its own is pending. */
  wakes?: boolean | null
  /** Why others still need it, though it holds no work. */
  keep?: string
  /** The first sentence of Claude Code's last recap, while the person has asked for nothing since. */
  recap?: { text: string; at: number } | null
  /** A whole look could not tell whether it holds work. */
  unsure?: boolean
}
export interface SessionGoal {
  title: string
  /** The open sessions on it. */
  members: { id: string; name: string }[]
  speaker: string | null
  /** The last two chatter lines, newest first. */
  chatter: { at: number; by: string; text: string }[]
  /** The text file with the whole chatter, the home folder as "~"; null while there is none. */
  chatterFile?: string | null
}

export function sessionsRows(input: { lines?: SessionLine[]; goals?: SessionGoal[]; me?: string }, cols: number, now: number, maxRows?: number): Row[]
