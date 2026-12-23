export interface OutsidePoint {
  id: string; n: number; text: string; again: string | null; raisedAt?: string
  answer?: { how: 'acted' | 'words' | 'fact' | 'own'; text: string; shown?: string; found?: unknown; at: string } | null
  person?: { how: 'stop' | 'carry' | 'words'; text?: string; at: string } | null
  /** When it was first answered `acted`. */
  actedAt?: string
  /** The process of the second reader started for this point. */
  reader?: number
}
/** outside.json. */
export interface OutsideState {
  checks?: { n: number; kind: 'check' | 'ask' | 'judge'; why?: string; startedAt: string; endedAt?: string | null; ok?: boolean; usd?: number; ledgerBytes?: number; point?: string; wandering?: string }[]
  points?: OutsidePoint[]
  running?: { pid: number; n: number; at: string } | null
  ready?: number[]
  whole?: { at: string; line: string; n?: number; wandering?: string } | null
  off?: string | null
}
export interface DueFacts {
  now?: number; status?: string; stage?: string; shape?: string; atMark?: boolean
  /** Time the run was at work since the last check. */
  workedMs: number
  ledgerBytes: number
  complaint?: { at: number } | null
  failedTwice?: string | null
}
export function outsideDue(state: OutsideState | null | undefined, facts: DueFacts): { why: string } | null
export function isComplaint(text: string | null | undefined): boolean
export function failedTwice(ledgerText: string | null | undefined, since?: number): string | null
export function readingPrompt(args: { root: string; n: number; text: string; points?: { id: string; text: string }[]; kind: 'check' | 'ask' | 'judge'; wandering?: string }): string
export function wanderingNote(reason: string): string
export function untold(state: OutsideState | null | undefined): boolean
export function chainOf(points: OutsidePoint[] | undefined, point: OutsidePoint): { first: string; same: OutsidePoint[] }
export function saidTwice(state: OutsideState | null | undefined): (OutsidePoint & { first: string; ids: string[]; acted: boolean; did?: string }) | null
export const SEVERAL: number
export interface OfferFacts {
  whipLive?: boolean; shape?: string; stage?: string; approvedAt?: string | number | null; expectLong?: boolean
  runningMs?: number; runsAtWork?: number
  dismissed?: ('run' | 'several')[]
}
export function offerDue(facts: OfferFacts): 'long' | 'several' | null
export function longRunLine(state: OutsideState | null | undefined, now?: number): string | null
