export interface Mark {
  key: string
  kind: 'landing' | 'staying' | 'rounds' | 'old'
  wave: number | null
  since: string | null
  text: string
  /** Milliseconds, or for rounds the round: what `seen[key].lasted` records. */
  lasted: number
}
export interface Look { state: object; ledger?: string | null; now?: number }
export function runningFor(state: object, ledgerText: string | null | undefined, now?: number): number
export function holding(input: Look): Mark[]
export function marks(input: Look & { seen?: Record<string, { at?: string; lasted?: number }> | null }): Mark[]
