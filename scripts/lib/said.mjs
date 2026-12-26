// What the person typed or pressed in a session of this computer, for whoever asks for it by some of its words.
import fs from 'node:fs'
import os from 'node:os'
import { whipDir } from '../../lib/whip.mjs'
import { scrub } from './outside-file.mjs'
import { asPasted, eachSaid, matcher, PASTE_STARTS, PASTES, typedOnly } from './transcript.mjs'
import { home } from './store.mjs'

/** The names the Whip's look has seen, so that a session that has ended can still be asked for by name. */
export const namesFile = () => `${whipDir(home())}/names.json`

const projects = () => `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/projects`

/** Every session's transcript on this machine, by its id. */
function transcripts() {
  const found = new Map()
  let dirs = []
  try { dirs = fs.readdirSync(projects()) } catch {}
  for (const dir of dirs) {
    let names = []
    try { names = fs.readdirSync(`${projects()}/${dir}`) } catch {}
    for (const name of names) if (name.endsWith('.jsonl')) found.set(name.slice(0, -6), `${projects()}/${dir}/${name}`)
  }
  return found
}

export const transcript = (id) => transcripts().get(id) ?? null

/**
 * The sessions `word` names by the start of its id or by its name: those of `open` that it does, and where none
 * does the ended ones, as [id, transcript]. `me` is never among the ended.
 */
export function sessionsNamed(word, { open, names, me }) {
  const now = open.filter((s) => s.id.startsWith(word) || s.name === word)
  const ended = now.length || !word ? [] : [...transcripts()].filter(([id]) => id !== me && ((word.length >= 4 && id.startsWith(word)) || names[id] === word))
  return { open: now, ended }
}

/** The person's own words in a session, newest last, from its whole transcript; null when it could not be read to the end. */
export function wordsIn(file, { since = 0, most = 60 } = {}) {
  const out = []
  const whole = eachSaid(file, (s) => { if (s.at >= since) out.push(s) })
  return whole ? out.slice(-most) : null
}

const PARTS = new RegExp(`(${PASTES.source})`)
// each paste is scrubbed by itself, so that a key cut off in one takes neither the paste's end nor what was typed after it
const scrubbedApart = (text) => text.split(PARTS)
  .map((part, i) => (i % 2 ? asPasted(scrub(part.slice(PASTE_STARTS.length, part.lastIndexOf(' [')))) : scrub(part))).join('')

/** Messages as they may be searched and shown: scrubbed first, so that no search can try a secret out. */
export const scrubbed = (said) => said.map((w) => ({ ...w, text: scrubbedApart(w.text), ...(w.question ? { question: scrub(w.question) } : {}) }))

// the letters and figures a quote needs before it is looked for inside a message
const FEW = 5
export const letters = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** A letter or two stand in nearly everything, so so short a quote finds only a message that is just that. */
export const tooShort = (quote) => !quote.split(/\.{3,}|…/).some((part) => letters(part).length >= FEW)
export const isOnly = (quote) => (w) => letters(w.text) === letters(quote)

export const underThreeWords = (quote) => String(quote).replace(/['’‘`]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).length < 3

/**
 * The newest message of a session in which the person themselves wrote or pressed `quote`, scrubbed: undefined when
 * none does, null when the transcript could not be read to the end. Where only part of a button's reply holds it,
 * { whole } is the text that would find it. With `theirWord`, the quote is their leave for something: it matches
 * whole words only, and under three of them only a press on LCW's box.
 */
export function messageHolding(file, quote, { since = 0, theirWord = false } = {}) {
  const said = wordsIn(file, { since, most: Infinity })
  if (!said) return null
  if (!letters(quote)) return undefined
  const within = theirWord ? matcher(quote) : tooShort(quote) ? isOnly(quote) : matcher(quote, { search: true })
  const boxOnly = theirWord && underThreeWords(quote)
  // the question of a box is Claude's, so it proves nothing of what they said; nor do a paste, or LCW's own report of
  // a press. A button's reply is a text LCW wrote, so only the whole of it is what they pressed
  const theirs = said.filter((w) => !(w.pressed && w.text.startsWith('LCW: the person ')) && (!boxOnly || w.box))
  const typed = (w) => ({ text: scrub(typedOnly(w.text)), pressed: w.pressed })
  const found = theirs.findLast((w) => (w.box === 'reply' ? isOnly(quote) : within)(typed(w)))
  if (found) return scrubbed([found])[0]
  const reply = theirs.findLast((w) => w.box === 'reply' && within(typed(w)))
  return reply && { whole: scrub(reply.text) }
}
