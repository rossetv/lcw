import type { Row } from '../hooks/lcw-mod.mjs'
import type { Banner } from './banner.mjs'

export interface WhipCall { n: number; name?: string; text: string; state: string; phone?: string; push?: boolean; pushedAt?: number }
export interface WhipNudge { n: number; session: string; text: string; state: string; at: number; outcome?: string }
export interface Whip {
  session?: string
  stoppedAt?: number
  naming?: boolean
  nudges?: WhipNudge[]
  calls?: WhipCall[]
  wakes?: { n: number; at: number; kinds: string[]; useful?: boolean }[]
}
export interface WhipCard {
  at: number
  sessions: { id: string; name: string; stage: string; tone: 'ok' | 'watch' | 'bad'; says: string }[]
  machine?: string
  resting?: boolean
}
/** What the last look left: the card, and the prompt to wake Claude with. */
export interface WhipNext { card?: WhipCard; wake?: { id: number; kinds: string[]; text: string } | null }

export const LOOK_MS: number
export const RESET: string
export function whipDir(lcwHome: string): string
export function whipFile(lcwHome: string): string
export function nextFile(lcwHome: string): string
export function isWhip(whip: Whip | null | undefined, sessionId: string): boolean
export function openCalls(whip: Whip | null | undefined): WhipCall[]
export function phoneText(call: WhipCall): string
export function resetDue(facts: { tokens?: number; warm?: boolean; floor?: number; repliedAt?: number; now: number }): boolean
export function callBox(calls: { n: number; name?: string; text: string }[] | undefined): Banner | null
export function whipRows(card: WhipCard | null | undefined, whip: Whip, cols: number, now: number, maxRows?: number, held?: boolean): Row[]
