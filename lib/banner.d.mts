import type { Row } from '../hooks/lcw-mod.mjs'

export type BannerKind =
  | 'answer' | 'approve' | 'mark' | 'spendfail' | 'unfinished' | 'awake' | 'restart' | 'update' | 'whatsnew' | 'guide' | 'cleanup' | 'statusline' | 'limits'
  | 'cap' | 'spend' | 'question' | 'proxyquota' | 'whip' | 'saidtwice' | 'whipoffer'

/** One box: its kind, the occurrence key (a dismissal is "kind:key"), the title, plain lines, bullets, and [id, label] options. */
export interface Banner {
  kind: BannerKind
  key: string | number
  title: string
  lines: string[]
  bullets: string[]
  options: [string, string][]
  /** The approval box: its own tag, its replies in a column (ids of options, and what each means), and a note at the foot. */
  tag?: string
  /** A name the tag takes after its first "· ", as much of it as the top row has room for. */
  tagName?: string
  choices?: { ids: string[]; meaning: string }[]
  note?: string
  /** The answer box with no options: what its short form says in place of these. */
  short?: { tag: string; tagName?: string; title: string; bullets: string[] }
  /** The question box: the question it puts. */
  questionId?: string
  /** The answer box drawing an ask's options: that ask's number. */
  askN?: number
  /** The said-twice box: the point it puts. */
  pointId?: string
  /** The offer of a Whip: why it is made. */
  reason?: 'long' | 'several'
  /** True on the answer box of asks that hold nothing (lcw ask --no-wait). */
  forYou?: boolean
  /** True on the answer box of the session's own asks, raised with no run. */
  own?: boolean
  /** The option drawn filled as the one recommended: its id, or null for none. Absent on a box whose first option is the one filled. */
  recommended?: string | null
}

/** A time as milliseconds, or an ISO string. */
type Time = number | string

export interface BannerRun {
  id: string; title: string; stage?: string; status?: string; pausedReason?: string; pausedAt?: Time; runningSince?: Time
  /** at: when the question was asked; an LCW of before gave a number again once its question was answered; a time never comes back. */
  done?: number; left?: number; asks?: { n: number; text: string; waiting?: number; at?: Time; nowait?: boolean }[]
  awake?: boolean; guide?: boolean; firstOnMachine?: boolean
  /** 'sweep' asks for the charter's approval; anything else is a build. */
  shape?: 'build' | 'sweep'
  /** The Brainstorm's playback (a sweep's Charter) waits for approval: Go's labels (one, or one per variant), what Go builds, and when it asked. */
  approval?: { go: string[]; meaning: string; at: number }
  /** A sweep's short questions still open, in the order asked, and how many it has asked and had answered. */
  questions?: { open: { id: string; text: string; why: string; options: { key: string; label: string; meaning: string }[] }[]; asked: number; answered: number }
}

/** Every fact is optional; a missing one means the box it feeds does not apply. */
export interface BannerFacts {
  now?: number
  billing?: 'subscription' | 'payg' | string
  proxyQuota?: { host: string; key: string; canSetup: boolean } | null
  capSet?: boolean; spendCommandSet?: boolean
  notices?: Record<string, string | boolean> | null
  /** 'kind:key' of each box dismissed this session; 'kind' alone for the cap and spend boxes. */
  dismissed?: Set<string>
  repoKey?: string
  /** The machine is a Mac: the cleanup box says "this Mac", else "this computer". */
  mac?: boolean
  run?: BannerRun | null
  /** The session's own asks, raised with no run: its identity, the name it goes by, and the asks as a run's are. */
  session?: { id: string; name?: string; asks: NonNullable<BannerRun['asks']> } | null
  /** The Whip's open calls, oldest first, in the Whip's own session. */
  calls?: { n: number; name?: string; text: string }[]
  /** A point an outside check made twice, for the person; left out while a Whip is open. */
  saidTwice?: { id: string; text: string } | null
  /** The offer of a Whip, due now in this session; canOpen false where LCW cannot open it in a tab of its own. */
  offer?: { reason: 'long' | 'several'; runs?: number; shape?: string; canOpen?: boolean } | null
  /** since: when this session saw the week reach the mark, cleared once it has been below it for a minute. */
  usage?: { quota?: import('./quota.mjs').QuotaView | null; usedPercent?: number; resetsAt?: Time; markPercent?: number; atMark?: boolean; spentUsd?: number; capUsd?: number; markUsd?: number; since?: number }
  /** lastError: the stored phrase for what went wrong ('printed "401 Unauthorized"', 'took longer than 30 s'). */
  spendFailing?: { fails: number; since?: Time; lastError?: string | null } | null
  /** name is the run's name; title the one line it was started with ("Add a CSV export ..."); milestone as Build records it ("2 of 3"). Without name, title is the name. */
  unfinished?: { id: string; name?: string; title: string; stage?: string; milestone?: string | number; wave?: number; waves?: { n: number; stage?: string; step?: string | null; waiting?: boolean }[]; done?: number; left?: number; nextStep?: string; stoppedAt?: Time; worktree?: boolean; branch?: boolean } | null
  sleep?: { canHold?: boolean; heldByOther?: boolean } | null
  update?: {
    running?: string
    available?: { version: string; from?: string; bullets?: string[]; at?: Time } | null
    updated?: { to: string; from?: string; bullets?: string[]; at?: Time } | null
    devCheckout?: boolean
  } | null
  statusLine?: { command?: string; mine?: boolean } | null
  cleanup?: { at: Time; title: string; bullets?: string[]; items?: unknown } | null
  /** The agent limits the session runs with, and the settings' own env, where a raise for later sessions shows. */
  limits?: { concurrent?: number; depth?: number; env?: Record<string, unknown> | null } | null
  /** When the person last sent a prompt in this session: one sent after the approval asked ends that box. */
  repliedAt?: number
  /** The key of the answer box whose Answer now could not fill the prompt. */
  answerFill?: string
  /** false where Claude Code passes no clicks on (its classic renderer): the first-run guide names the keys. */
  clicks?: boolean
}

export const BANNERS: Record<'cap' | 'spend', { title: string; body: string; options: [string, string][] }>
export function bannerFor(facts?: BannerFacts): Banner | null
/** The answer box's key for a run with open questions: the run and when its newest open question was asked. */
export function answerKey(run: BannerRun): string
/** The approval box's key: the run and when the playback asked. */
export function approveKey(run: BannerRun & { approval: NonNullable<BannerRun['approval']> }): string
/** overCard: a run's card is drawn under it, at the full cols, so the box is as wide. */
/** tight: the approval box without its plain line, for where the full one does not fit. */
/** clicks: false where a click reaches no button, so the box says to type or names the keys. */
export function bannerRows(banner: Banner | null, cols: number, overCard?: boolean, tight?: boolean, clicks?: boolean): Row[]
/** The rows of the first form of the box that fits `room`: full, short or 3 rows; the short one where none does. fullRoom: what the full form may take, where a card needs some. */
export function fittingRows(banner: Banner, cols: number, room: number, overCard?: boolean, clicks?: boolean, fullRoom?: number): Row[]

export type OpenWave = { n: number; stage: string; step: string | null; waiting: boolean; worktree?: string; tasks: any[]; requirements: any[] }
/** Whether a wave of a sweep's state is open: running, or shipped and unmerged while the charter merges as it goes, never an empty one. */
export function isOpenWave(state: any, wave: any): boolean
/** The open waves of a sweep (running, or shipped and awaiting its merge), each with its own lists; none for a build. */
export function openWaves(state: any): OpenWave[]
/** The tasks and requirements a run stands on: the open waves' added up in a sweep, else the run's own. */
export function workOf(state: any): { tasks: any[]; requirements: any[] }

export const AGENT_LIMITS: { concurrent: { env: string; want: number }; depth: { env: string; want: number } }
export function limitsShort(limits: BannerFacts['limits']): ('concurrent' | 'depth')[] | null
