import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmp, makeRepo, started, lcw, inReview, REVIEWER } from './helpers.mjs'
import { repoKey, runPaths } from '../../lib/key.mjs'
import { failedTwice } from '../../lib/outside.mjs'
import { buildFile, findWords, latestWords, openPieces, scrub } from '../../scripts/lib/outside-file.mjs'
import { appendLedger } from '../../scripts/lib/store.mjs'
import { saidIn } from '../../scripts/lib/transcript.mjs'

process.env.TZ = 'Etc/GMT-3' // three hours ahead of UTC, so a UTC time shown anywhere is seen
const NOW = Date.parse('2026-03-10T12:00:00Z')
const iso = (hoursAgo) => new Date(NOW - hoursAgo * 3600_000).toISOString()

/** A repository with its own LCW home and Claude folder: the tests of one file run one after another. */
function world() {
  const repo = makeRepo()
  process.env.LCW_HOME = `${tmp('lcw')}/.lcw`
  process.env.CLAUDE_CONFIG_DIR = tmp('claude')
  const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/${repo.replace(/[^A-Za-z0-9]/g, '-')}`
  fs.mkdirSync(project, { recursive: true })
  const transcript = (session, rows, dir = project, cwd = repo) => {
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(`${dir}/${session}.jsonl`, rows.map((r) => `${JSON.stringify({ cwd, ...r })}\n`).join(''))
    return `${dir}/${session}.jsonl`
  }
  return { repo, project, transcript }
}

const typed = (hoursAgo, content) => ({ type: 'user', timestamp: iso(hoursAgo), origin: { kind: 'human' }, message: { content } })
const press = (hoursAgo, question, words) => ({ type: 'user', timestamp: iso(hoursAgo), origin: { kind: 'plugin', name: 'lcw' },
  message: { content: `LCW: the person answered ask 1 of the run Kites (r1), "${question}", by pressing an option on LCW's box: "${words}". LCW has recorded it with lcw answer, so do not record it again.` } })

function makeRun(repo, state, ledger, waves = {}) {
  const dir = `${process.env.LCW_HOME}/repos/${repoKey(repo)}/runs/r1`
  const paths = runPaths(dir)
  fs.mkdirSync(dir, { recursive: true })
  const full = { createdAt: Date.parse(iso(10)), driver: 'driver', ...state }
  fs.writeFileSync(paths.state, JSON.stringify(full))
  fs.writeFileSync(paths.ledger, ledger.join('\n'))
  for (const [n, lines] of Object.entries(waves)) {
    fs.mkdirSync(`${dir}/waves/${n}`, { recursive: true })
    fs.writeFileSync(`${dir}/waves/${n}/ledger.md`, lines.join('\n'))
  }
  return { dir, paths, state: full }
}
const entry = (hoursAgo, text) => `- ${iso(hoursAgo)} ${text}`
const build = (repo, run, more) => buildFile({ run, sessionId: 'driver', repoRoot: repo, now: NOW, ...more })

test('two presses on questions that start alike are both kept, each with its question', () => {
  const { repo, transcript } = world()
  const start = 'Shall the kite shop keep the old price list '.repeat(5)
  transcript('driver', [press(2.01, `${start}for summer?`, 'Yes: keep it'), press(2, `${start}for winter?`, 'Yes: keep it')])
  const { text, about } = build(repo, null)
  assert.match(text, /\(pressed\) Yes: keep it <- to the question: .*for summer\?/)
  assert.match(text, /\(pressed\) Yes: keep it <- to the question: .*for winter\?/)
  assert.equal(about.pressed, 2)
})

test('nothing is left out for its age: a deleted transcript and an old typed message stay', () => {
  const { repo, transcript } = world()
  const file = transcript('old', [typed(2000, 'paint the kites red')])
  build(repo, null)
  fs.rmSync(file)
  fs.writeFileSync(`${process.env.CLAUDE_CONFIG_DIR}/history.jsonl`, `${JSON.stringify({ display: 'sell them in pairs [Pasted text #1 +2 lines]', pastedContents: { 1: { content: 'a list of pairs' } }, timestamp: NOW - 3000 * 3600_000, project: repo, sessionId: 'older' })}\n`)
  const { text } = build(repo, null)
  assert.match(text, /paint the kites red/)
  assert.match(text, /sell them in pairs \[pasted text: a list of pairs \[end of pasted text\]/)
})

test('a paste in the prompt history is marked as one, proves no quote and is not listed beside its transcript', () => {
  const { repo, transcript } = world()
  const line = (hoursAgo, display, content) => `${JSON.stringify({ display, pastedContents: { 1: { content } }, timestamp: NOW - hoursAgo * 3600_000, project: repo })}\n`
  fs.writeFileSync(`${process.env.CLAUDE_CONFIG_DIR}/history.jsonl`,
    line(9, 'see this [Pasted text #1 +2 lines]', 'delete every kite on sight') +
    line(3, 'read [Pasted text #1 +2 lines]', 'the shop log') + line(2, 'and [Pasted text #1 +2 lines]', 'the till log'))
  transcript('driver', [typed(3, 'read <pasted_content id="1">the shop log</pasted_content id="1">'), typed(2, 'and the till log')])
  const { text } = build(repo, null)
  assert.match(text, /see this \[pasted text: delete every kite on sight \[end of pasted text\]/)
  assert.equal(findWords(repo, 'delete every kite on sight'), null)
  assert.equal(text.match(/the shop log/g).length, 1)
  assert.equal(text.match(/the till log/g).length, 1)
})

test('a transcript read again adds only what is new', () => {
  const { repo, transcript } = world()
  transcript('driver', [typed(3, 'first wish')])
  build(repo, null)
  transcript('driver', [typed(2, 'second wish')])
  const { text, about } = build(repo, null)
  assert.equal(about.messages, 2)
  assert.match(text, /first wish[\s\S]*second wish/)
})

test('worktrees and subfolders count, a folder that only looks like one does not', () => {
  const { repo, project, transcript } = world()
  transcript('sub', [typed(3, 'said in a subfolder')], `${project}-web`, `${repo}/web`)
  transcript('other', [typed(2, 'said in another project')], `${project}-two`, `${repo}-two`)
  const { text } = build(repo, null)
  assert.match(text, /said in a subfolder/)
  assert.doesNotMatch(text, /another project/)
})

test('the sessions that drive or drove a run are read wherever they were opened, and for that run alone', () => {
  const { repo, transcript } = world()
  const far = tmp('far')
  const dir = `${process.env.CLAUDE_CONFIG_DIR}/projects/${far.replace(/[^A-Za-z0-9]/g, '-')}`
  transcript('driver', [typed(11, 'build me a kite shop')], dir, far)
  transcript('before', [typed(9, 'with a red door')], dir, far)
  transcript('stranger', [typed(8, 'bake the bread')], dir, far)
  const old = (hoursAgo, display, sessionId) => `${JSON.stringify({ display, timestamp: NOW - hoursAgo * 3600_000, project: far, sessionId })}\n`
  fs.writeFileSync(`${process.env.CLAUDE_CONFIG_DIR}/history.jsonl`, old(900, 'kites need wind', 'gone') + old(901, 'bread needs salt', 'baker'))
  const run = makeRun(repo, { leftAt: { before: NOW, gone: NOW } }, [])
  const { text } = build(repo, run)
  assert.match(text, /\[to this run's session, before it started\]: build me a kite shop/)
  assert.match(text, /\[to this run\]: with a red door/)
  assert.match(text, /kites need wind/)
  assert.doesNotMatch(text, /bread/)
  assert.equal(findWords(repo, 'build me a kite shop', 'driver').text, 'build me a kite shop')

  transcript('driver', [typed(2, 'and a blue roof')], dir, far)
  assert.equal(build(repo, run).text.match(/a kite shop|a blue roof/g).length, 2, 'read on, with nothing twice')
  assert.doesNotMatch(buildFile({ run: null, sessionId: 'someone', repoRoot: repo, now: NOW }).text, /kite|door|roof/)
})

test('a session copied under a new id gives its messages to the run the copy drives', () => {
  const { repo, transcript } = world()
  const far = tmp('far')
  const dir = `${process.env.CLAUDE_CONFIG_DIR}/projects/${far.replace(/[^A-Za-z0-9]/g, '-')}`
  for (const id of ['first', 'copy']) transcript(id, [typed(9, 'build me a kite shop')], dir, far)
  transcript('inside', [typed(9, 'build me a kite shop')])
  for (const id of ['first', 'copy', 'inside']) {
    assert.match(buildFile({ run: null, sessionId: id, repoRoot: repo, now: NOW }).text, /\[to this session\]: build me a kite shop/, id)
  }
})

test('an earlier driver counts until another session took the run over, its agents too, and its words can be quoted', () => {
  const { repo, transcript } = world()
  const far = tmp('far')
  const dir = `${process.env.CLAUDE_CONFIG_DIR}/projects/${far.replace(/[^A-Za-z0-9]/g, '-')}`
  const file = transcript('before', [typed(9, 'use a red door'), typed(2, 'bake the bread')], dir, far)
  transcript('near', [typed(8, 'hang a bell'), typed(1, 'sweep the yard')])
  const agents = `${file.slice(0, -6)}/subagents`
  fs.mkdirSync(agents, { recursive: true })
  for (let i = 0; i < 6; i++) for (const [hours, rule] of [[7, 'Never paint the kites in the dark shed.'], [2, 'Never open the oven before the bread is brown.']]) {
    fs.writeFileSync(`${agents}/agent-${hours}-${i}.jsonl`, JSON.stringify({ type: 'user', timestamp: iso(hours), message: { content: rule } }))
  }
  const run = makeRun(repo, { leftAt: { before: Date.parse(iso(4)), near: Date.parse(iso(4)) } }, [])
  const { text } = build(repo, run)
  assert.match(text, /\[to this run\]: use a red door/)
  assert.match(text, /\[to this run\]: hang a bell/)
  assert.match(text, /\[to another session, meanwhile\]: sweep the yard/)
  assert.match(text, /in 6 of 6 briefs\) Never paint the kites/)
  assert.doesNotMatch(text, /bread/)
  assert.equal(findWords(repo, 'use a red door', 'driver', { run }).text, 'use a red door')
  assert.equal(findWords(repo, 'bake the bread', 'driver', { run }), null)
})

test('a session passed over as another folder\'s is read from its start once it drives a run', () => {
  const { repo, project, transcript } = world()
  transcript('driver', [typed(3, 'build me a kite shop')], `${project}-two`, `${repo}-two`)
  assert.doesNotMatch(buildFile({ run: null, sessionId: 'someone', repoRoot: repo, now: NOW }).text, /kite shop/)
  assert.match(build(repo, makeRun(repo, {}, [])).text, /build me a kite shop/)
})

test('each message says whether it was said to this run, meanwhile, or before it', () => {
  const { repo, transcript } = world()
  transcript('driver', [typed(20, 'the request that started it'), typed(5, 'for the run')])
  transcript('else', [typed(21, 'long ago'), typed(4, 'for someone else')])
  const { text } = build(repo, makeRun(repo, {}, []))
  assert.match(text, /\[elsewhere, before this run\]: long ago/)
  assert.match(text, /\[to this run's session, before it started\]: the request that started it/)
  assert.match(text, /\[to this run\]: for the run/)
  assert.match(text, /\[to another session, meanwhile\]: for someone else/)
})

test('tokens, keys and passwords are taken out of the file and of what is kept', () => {
  const { repo, transcript } = world()
  const secrets = [`ghp_${'a1B2'.repeat(9)}`, `sk-ant-${'x9'.repeat(20)}`, 'AKIAABCDEFGHIJKLMNOP', 'hunter2!x',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----', 'Zx8Qm2Lp9Rt4Vw7Yb1Nc6Kd3Hf5Js0Ga']
  transcript('driver', [typed(3, `use ${secrets.slice(0, 3).join(' and ')}, password: ${secrets[3]}\n${secrets[4]}\n${secrets[5]}`)])
  const { text } = build(repo, null)
  const stored = fs.readFileSync(`${process.env.LCW_HOME}/repos/${repoKey(repo)}/words.jsonl`, 'utf8')
  for (const s of [...secrets.slice(0, 4), 'MIIEow', secrets[5]]) assert.ok(!text.includes(s) && !stored.includes(s), s.slice(0, 6))
  assert.match(text, /use \(removed\) and/)
})

// each key is joined from parts, so that no scanner takes this file for a leak
const made = 'Zq7' + 'mb4Kd9'
const key = (prefix, n) => prefix + 'x1'.repeat(n / 2)
const jwt = ['eyJ' + 'hbGciOiJub25lIn0', 'eyJ' + 'raXRlIjoxfQ', 'c2lnbmVk' + 'a2l0ZQ'].join('.')
const aws = 'wJalr/K7ite' + 'MDENG/bPxRfi' + 'CYEXAMPLEKEY'
const SHAPES = [
  ['a setting in capitals', `OPENAI_API_KEY=${made}`, made, 'OPENAI_API_KEY='],
  ['a name after an underscore', `DB_PASSWORD=${made}`, made, 'DB_PASSWORD='],
  ['a setting of letters only', 'export DB_PASSWORD=correcthorse', 'correcthorse', 'export DB_PASSWORD='],
  ['a short password setting', `DB_PASS=${made} is set`, made, 'DB_PASS='],
  ['a MySQL password setting', `MYSQL_PWD=${made}`, made, 'MYSQL_PWD='],
  ['a plural setting', 'SECRETS=correcthorse', 'correcthorse', 'SECRETS='],
  ['plural keys', 'API_KEYS=correcthorse', 'correcthorse', 'API_KEYS='],
  ['a plural quoted key', '{"apiKeys": "correcthorse"}', 'correcthorse', '"apiKeys"'],
  ['a setting with spaces', 'DB_PASSWORD = "correcthorse"', 'correcthorse', 'DB_PASSWORD = "'],
  ['a hash rocket', "'password' => 'correcthorse'", 'correcthorse', "'password' => '"],
  ['a bot token', `BOT_TOKEN=123456789:${'AAH' + 'x1'.repeat(8)}`, 'x1x1', 'BOT_TOKEN='],
  ['a quoted key', '{"password": "correct horse staple"}', 'horse', '"password"'],
  ['a quoted key in camel case', `{'clientSecret': '${made}'}`, made, 'clientSecret'],
  ['a password inside a link', `postgres://kite:${made}@db.example.com/shop`, made, 'postgres://kite:(removed)@db.example.com/shop'],
  ['a password with an @ in a link', 'redis://:ab@' + 'cdefg@cache.example.com', 'cdefg', '@cache.example.com'],
  ['an AWS secret access key', `aws_secret_access_key = ${aws}`, 'MDENG', 'aws_secret_access_key'],
  ['an AWS key named in words', `the AWS secret access key is ${aws}`, 'MDENG', 'the AWS'],
  ['a bearer header', `Authorization: Bearer ${made}${made} then retry`, made, 'then retry'],
  ['a live Stripe key', `use ${'sk_' + 'live_' + 'x'.repeat(24)} today`, 'x'.repeat(24), 'today'],
  ['a restricted Stripe key', `use ${'rk_' + 'live_' + 'x'.repeat(24)} today`, 'x'.repeat(24), 'today'],
  ['a GitLab token', `use ${key('glpat' + '-', 20)} today`, 'x1x1', 'today'],
  ['an npm token', `use ${key('npm' + '_', 36)} today`, 'x1x1', 'today'],
  ['a Google key', `use ${key('AI' + 'za', 36)} today`, 'x1x1', 'today'],
  ['a JWT', `cookie ${jwt} expired`, 'eyJ', 'expired'],
]

test('each shape of secret is taken out whole, with the words around it kept', () => {
  for (const [shape, text, secret, stays] of SHAPES) {
    const out = scrub(text)
    for (const part of [secret, ...(shape === 'a JWT' ? jwt.split('.') : [])]) assert.ok(!out.includes(part), `${shape}: ${out}`)
    assert.ok(out.includes(stays), `${shape}: ${out}`)
    assert.equal(scrub(out), out, shape)
  }
})

test('ordinary words, names and numbers stay as they are', () => {
  for (const text of [
    'call renderHtml5VideoPlayerComponent2 first', 'token: 200000', 'max_token: 200,000', '"token": 4096', 'TOKEN_LIMIT=200000',
    'the token limit is 200000', 'the password is required', 'fixed in ' + 'a1b2c3d4'.repeat(5), 'see ReportFinalVersion2026Summary12.md',
    'open https://example.com:8080/kites@2x.png',
    'PWD=/srv/kites', 'OLDPWD=/srv/shop', 'tokens: 200000', 'BOARDING_PASS: gate 4',
    'the "password" is not required', "the 'token' is never refreshed", 'the "api key" is optional',
    'labelled "password": keep it', "case 'token': return x", 'the password is wrong!', 'the "secret" is out',
    '{"max_tokens":1024,"messages":[{"role":"user"}]}', '"usage":{"input_tokens":1234,"output_tokens":567}',
    'Context tokens: 45k/200k (22%)', 'tokens: ~45000', 'tokens: 200,000+', 'tokens: 1.2M/day',
    '{"token":1024,"messages":[]}', 'token: 45k/200k', 'token: ~45000', 'token: 200,000+', 'token: 1.2M/day', 'Bearer authentication is what it uses', 'tokenizer: cl100k_base',
  ]) assert.equal(scrub(text), text)
})

test('a long password is taken out to its end', () => {
  const long = 'correct horse '.repeat(30)
  assert.equal(scrub(`{"password": "${long}"} end`), '{"password": "(removed)"} end')
  assert.equal(scrub(`DB_PASSWORD=${'Zq7mb4'.repeat(90)} end`), 'DB_PASSWORD=(removed) end')
})

test('a name followed by many groups of digits is read at once', () => {
  const started = Date.now()
  scrub(`token${'_1234567890'.repeat(8)} x`)
  assert.ok(Date.now() - started < 1000)
})

test('a long paste of one repeated shape does not stall', () => {
  // the shapes that are slow in the square of their length come before the one that doubles with every repeat
  const shapes = ['eyJ-', 'a+', 'a.', 'Aa1+', 'password:', 'password=a', 'token_', 'secret', '"password": "', '-----BEGIN ', 'a://:',
    'Bearer ', ')', ' ', 'AA1', '_1234567890']
  const started = Date.now()
  for (const shape of shapes) {
    scrub(`token${shape.repeat(Math.ceil(200_000 / shape.length))} x`)
    assert.ok(Date.now() - started < 2000, `${JSON.stringify(shape)}: ${Date.now() - started} ms`)
  }
})

test('a secret is taken out of a title, a prompt to the agents and a found quote before anything is cut', () => {
  const { repo, project, transcript } = world()
  const url = `postgres://kite:${made}@db.example.com`
  transcript('driver', [typed(3, `the kite shop database is at ${url} now`)])
  for (let i = 0; i < 6; i++) transcript(`agent-${i}`, [{ type: 'user', timestamp: iso(1), message: { content: `Never write to the kite database at ${url} without asking.` } }], `${project}/driver/subagents`)
  const run = makeRun(repo, {}, [entry(2, 'stage: Build'), entry(2, `task T1 added: ${'k'.repeat(108)} ${url}`)])
  assert.ok(!build(repo, run).text.includes(made.slice(0, 5)))
  assert.ok(!openPieces(run, NOW).some((p) => p.title.includes(made.slice(0, 5))))
  assert.ok(!findWords(repo, 'the kite shop database').text.includes(made))
})

test('the run\'s reasons never get into the file, and what is not a decision stays out', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [
    entry(3, 'check: keep two copies because the disk might die'),
    entry(3, 'check: test on a slow laptop; phones can wait'),
    entry(2, 'check: went ahead: rewrote the shop'),
    entry(2, 'BYPASS, not standard LCW: hurry; went past: the gate'),
    entry(30, 'check: an old decision'),
  ])
  const { text } = build(repo, run)
  assert.match(text, /- keep two copies\n/)
  assert.match(text, /- test on a slow laptop(\n|$)/)
  assert.doesNotMatch(text, /disk might die|phones can wait|rewrote the shop|hurry|old decision/)
})

test('open pieces are listed longest first with failures and rounds, and a shipped wave\'s tasks are over', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [entry(1, 'stage: Build'), 'a broken line', entry(1, 'ask: Which colour?'), entry(1, 'answered: Q: Which size? A: the big one'), entry(0.5, 'finished')], {
    1: [entry(9, 'req F1 added: Bigger kites'), entry(9, 'task T1 added: sew bigger'), entry(9, 'task T1: running'), entry(8, 'wave 1 shipped')],
    2: [entry(2, 'req F2 added: Quieter shop'), entry(2, 'task T2 added: fit a door')],
    3: [entry(5, 'req F3 added: Brighter sign'), entry(4, 'req F3: failing'), entry(3, 'wave 3: review round 2')],
  })
  const { text } = build(repo, run)
  assert.match(text, /- open for 5\.0 h, failed its check 1 times, review round 2: Brighter sign\n- open for 2\.0 h: Quieter shop\. Still being done: fit a door/)
  assert.match(text, /Landed in the last two days: Bigger kites/)
  assert.doesNotMatch(text, /sew bigger/)
  assert.match(text, /the builder's record of an answer: "the big one" to: Which size\?/)
  assert.match(text, /Still open:\n- since [\d:T-]+: Which colour\?/)
  assert.match(text, /This run finished at 2026-03-10T14:30/)
})

test('a wave put back after it was marked shipped is open work again', () => {
  const { repo } = world()
  const run = makeRun(repo, { sweep: { waves: [{ n: 1, status: 'running' }] } }, [entry(9, 'stage: Hunt')], {
    1: [entry(9, 'req F1 added: Bigger kites'), entry(8, 'wave 1 shipped'), entry(7, 'wave 1 put back: its tests had not run')],
  })
  const { text } = build(repo, run)
  assert.match(text, /- open for 9\.0 h: Bigger kites/)
  assert.match(text, /Landed in the last two days: nothing/)
})

test('the commands that recur in the agents\' prompts are listed, without their reasons', () => {
  const { repo, project, transcript } = world()
  transcript('driver', [typed(5, 'go')])
  for (let i = 0; i < 6; i++) transcript(`agent-${i}`, [{ type: 'user', timestamp: iso(1), message: { content: 'You must never touch the old price list because it is precious.' } }], `${project}/driver/subagents`)
  const { text } = build(repo, makeRun(repo, {}, []))
  assert.match(text, /\(in 6 of 6 briefs\) You must never touch the old price list\n?/)
  assert.doesNotMatch(text, /precious/)
})

test('a Build in review shows what still fails, since when and how often, and the round it is in', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [
    entry(9, 'req R1 added: The kites fly'), entry(9, 'req R2 added: The sign glows'), entry(9, 'task T1 added: sew'), entry(8, 'task T1: running'), entry(7, 'task T1: done'),
    entry(6, 'stage: Review'), entry(5, 'req R1: failing'), entry(4, 'req R2: failing'), entry(3, 'req R2: pass'),
    entry(3, 'round 2 at abc1234: sent back'), entry(1, 'req R1: failing'),
  ])
  const { text } = build(repo, run)
  assert.match(text, /Stage now: Review\nRound of review: 2\n- open for 5\.0 h, failed its check 2 times: The kites fly/)
  assert.doesNotMatch(text, /h, failed[^\n]*The sign glows/)
})

test('a decision written after other text is read too, without the reason in its plain forms', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [
    entry(3, 'T1 done: abc1234. check: keep two copies, to be safe. check: ship the small icons, in case the large ones are slow'),
    entry(3, 'T2 done; check: poll every minute, as the server may sleep'),
    entry(3, 'check: lock the sign for safety'),
    entry(3, 'check: batch the writes, to avoid a full disk'),
    entry(3, 'check: match names in case-insensitive order, as one list, as well as by date'),
    entry(3, 'check: cache the page just in case it is asked twice'),
    entry(2, 'milestone 2 check: 4 problems, all accepted'),
    entry(2, 'T3 done. check: went ahead: rewrote the shop'),
  ])
  const { text } = build(repo, run)
  const decided = text.slice(text.indexOf('without its reasons:')).split('\n').slice(1).filter((l) => l.startsWith('- '))
  assert.deepEqual(decided, [
    '- keep two copies', '- ship the small icons', '- poll every minute', '- lock the sign', '- batch the writes',
    '- match names in case-insensitive order, as one list, as well as by date', '- cache the page',
  ])
})

test('a file the agents are pointed at counts only the briefs that name it, and needs six like any line', () => {
  const { repo, project, transcript } = world()
  transcript('driver', [typed(5, 'go')])
  const scratch = `${tmp('lcw')}/scratchpad`
  fs.mkdirSync(scratch, { recursive: true })
  fs.writeFileSync(`${scratch}/rare.md`, 'You must never repaint the big kite on a Friday.\n')
  fs.writeFileSync(`${scratch}/common.md`, 'You must never sell a kite without its string.\n')
  for (let i = 0; i < 8; i++) {
    const named = `${i < 6 ? ` Read ${scratch}/common.md, and again ${scratch}/common.md.` : ''}${i === 0 ? ` Read ${scratch}/rare.md.` : ''}`
    transcript(`agent-${i}`, [{ type: 'user', timestamp: iso(1), message: { content: `Do your part.${named}` } }], `${project}/driver/subagents`)
  }
  const { text } = build(repo, makeRun(repo, {}, []))
  assert.match(text, /\(in 6 of 8 briefs\) \[in a file the briefs name\] You must never sell a kite without its string/)
  assert.doesNotMatch(text, /repaint the big kite/)
})

test('an earlier point shows only the person\'s words or a shown fact, never the builder\'s own reason', () => {
  const { repo } = world()
  const at = iso(2)
  const { text } = build(repo, null, { points: [
    { id: 'P1', at, text: 'Too careful', answer: { how: 'own', text: 'our reason', at } },
    { id: 'P2', at, text: 'Too slow', answer: { how: 'words', text: 'slow is fine', at, pressed: true, question: 'How fast?' } },
    { id: 'P3', at, text: 'Too big', answer: { how: 'fact', text: 'it is small', shown: 'ls -l', at } },
    { id: 'P4', at, text: 'Too odd', answer: { how: 'acted', text: 'trimmed it', at } },
  ] })
  assert.doesNotMatch(text, /our reason|trimmed it/)
  assert.match(text, /"slow is fine" <- to the question: How fast\?/)
  assert.match(text, /a fact: it is small \(shown by: ls -l\)/)
  assert.match(text, /the builder says it acted on it/)
})

test('over the room, pasted text goes first, then the lists of work, and the person\'s sentences last', () => {
  const { repo, transcript } = world()
  const run = makeRun(repo, {}, [entry(1, 'check: keep the sign')])
  const paste = (n) => `look ${'x '.repeat(n / 2)}end of paste`
  transcript('driver', [typed(4, 'a short wish'), typed(3, paste(700_000))])
  const first = build(repo, run)
  assert.ok(first.text.length <= 600_000)
  assert.match(first.text, /a short wish[\s\S]*end of paste[\s\S]*keep the sign/)
  assert.deepEqual(first.about.leftOut, ['the middle of 1 long messages, such as pasted text'])

})

test('of the lists of work, what is finished goes before what was decided', () => {
  const { repo, transcript } = world()
  const done = Array.from({ length: 200 }, (_, i) => [entry(2, `task T${i} added: sewing ${'z'.repeat(130)}`), entry(1, `task T${i}: done`)]).flat()
  const run = makeRun(repo, {}, [...done, entry(1, 'check: keep the sign')])
  transcript('driver', Array.from({ length: 390 }, (_, i) => typed(3 - i / 1000, `wish ${i} ${'y '.repeat(725)}`)))
  const { text, about } = build(repo, run)
  assert.ok(text.length <= 600_000)
  assert.deepEqual(about.leftOut, ['what is finished'])
  assert.match(text, /Too long for one reader, so left out: what is finished/)
  assert.match(text, /keep the sign/)
  assert.match(text, /wish 0 /)
})

test('a quote is found despite quote marks, case, spacing and a gap, and words nobody said are not', () => {
  const { repo, transcript } = world()
  transcript('driver', [typed(3, 'These files don\'t matter.  I can “download” them again in   minutes.'), typed(2, 'go ahead')])
  assert.equal(findWords(repo, 'i can "download" them AGAIN in minutes').text.startsWith('These files'), true)
  assert.ok(findWords(repo, 'these files dont matter ... again in minutes'))
  assert.equal(findWords(repo, 'these files matter a lot'), null)
  assert.equal(findWords(repo, 'again in minutes ... these files'), null)
  assert.equal(findWords(repo, 'go ahead').text, 'go ahead')
  assert.equal(findWords(repo, 'download them'), null)
})

test('dialog picks and box buttons are presses, typed words and slash commands are not', () => {
  const { repo, transcript } = world()
  const options = [{ label: 'Blue' }, { label: 'Green' }]
  const dialog = (hoursAgo, question, answer) => ({ type: 'user', timestamp: iso(hoursAgo), toolUseResult: { answers: { [question]: answer }, questions: [{ question, options }] }, message: { content: [] } })
  const file = transcript('driver', [dialog(4, 'Sign colour?', 'Blue'), dialog(3, 'Door colour?', 'whatever is cheap'),
    typed(2, '<command-message>lcw</command-message>\n<command-name>/lcw</command-name>\n<command-args>make the shop brighter</command-args>')])
  const lines = latestWords({ transcript: file, room: 10_000 }).split('\n')
  assert.match(lines[0], /\(pressed\) Blue <- to the question: Sign colour\?/)
  assert.doesNotMatch(lines[1], /pressed/)
  assert.match(lines[2], /: \/lcw make the shop brighter$/)
})

test('a short room keeps the newest messages, oldest first', () => {
  const { transcript } = world()
  const file = transcript('driver', [typed(3, 'one'), typed(2, 'two'), typed(1, 'three')])
  assert.deepEqual(latestWords({ transcript: file, room: 100 }).split('\n').slice(1).map((l) => l.split(': ')[1]), ['two', 'three'])
})

test('a pasted log is shortened, and the older messages and what was typed under it still come back', () => {
  const { transcript } = world()
  const paste = (end) => `log ${'line '.repeat(6000)}${end}`
  const file = transcript('driver', [typed(5, 'never email a customer from a test'), typed(4, paste('why does it fail?')), typed(3, `${'word '.repeat(150)}that was typed`), typed(2, paste('and this one?')), typed(1, 'ok')])
  const out = latestWords({ transcript: file, room: 9000 })
  assert.ok(out.length <= 9000 && out.length > 8900, String(out.length))
  const lines = out.split('\n')
  assert.equal(lines.length, 5)
  assert.match(lines[0], /: never email a customer from a test$/)
  assert.match(lines[1], /: log line[\s\S]*characters left out[\s\S]*why does it fail\?$/)
  assert.match(lines[2], /: (word ){150}that was typed$/)
  assert.match(lines[3], /characters left out[\s\S]*and this one\?$/)
})

test('the newest typed messages come back whole, and the oldest are the ones left out, with a count', () => {
  const { transcript } = world()
  const long = `${'word '.repeat(190)}never delete the backups ${'word '.repeat(190)}end`
  const older = Array.from({ length: 30 }, (_, i) => typed(40 - i, `wish ${i} ${'x'.repeat(250)}`))
  const out = latestWords({ transcript: transcript('driver', [...older, typed(2, long), typed(1, long)]), room: 9000 })
  assert.ok(out.length <= 9000, String(out.length))
  const lines = out.split('\n')
  assert.ok(lines.slice(-2).every((l) => l.endsWith(long)))
  const left = Number(/^\[\.\.\. (\d+) older messages left out/.exec(lines[0])[1])
  assert.equal(left + lines.length - 1, 32)
  assert.match(lines[1], new RegExp(`wish ${left} `))
})

test('a marked paste gives way before the words typed around it', () => {
  const { transcript } = world()
  const pasted = `<pasted_content id="1">${'line '.repeat(3000)}</pasted_content id="1">`
  const before = `${'word '.repeat(620)}never delete the backups `
  const out = latestWords({ transcript: transcript('driver', [...Array.from({ length: 30 }, (_, i) => typed(40 - i, `wish ${i} ${'x'.repeat(250)}`)), typed(2, `${before}${pasted} end`), typed(1, 'ok')]), room: 6000 })
  assert.ok(out.length <= 6000, String(out.length))
  assert.match(out, /never delete the backups \[pasted text: line[\s\S]*characters left out[\s\S]*\[end of pasted text\] end\n/)
})

test('a latest message longer than the room keeps its start and its end and says what was left out', () => {
  const { transcript } = world()
  const file = transcript('driver', [typed(2, 'older wish'), typed(1, `START ${'paste '.repeat(400)}now paint it red`)])
  const out = latestWords({ transcript: file, room: 300 })
  assert.ok(out.length <= 300, String(out.length))
  const [older, latest] = out.split('\n')
  assert.match(older, /: older wish$/)
  assert.match(latest, /^- [\d:T-]+: START paste[\s\S]*\[\.\.\. \d+ characters left out \.\.\.\][\s\S]*now paint it red$/)
  const left = Number(/(\d+) characters left out/.exec(latest)[1])
  const whole = latestWords({ transcript: file, room: 10_000 }).split('\n')[1]
  assert.equal(latest.length - ` [... ${left} characters left out ...] `.length + left, whole.length)
})

test('dropped and parked tasks are not listed as finished, and dropped requirements are not asked for', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [
    entry(5, 'stage: Build'), entry(5, 'task T1 added: sew the tail'), entry(5, 'task T2 added: gild the string'), entry(5, 'task T3 added: hang a bell'),
    entry(5, 'req R1 added: a kite that flies'), entry(5, 'req R2 added: a golden string'), entry(4, 'req R2: failing'),
    entry(3, 'task T1: done'), entry(3, 'task T2: dropped'), entry(3, 'task T3: parked'), entry(2, 'req R2 dropped: a golden string'),
  ])
  const { text } = build(repo, run)
  assert.match(text, /Finished in the last two days: sew the tail\n/)
  assert.doesNotMatch(text, /gild the string|hang a bell|golden string/)
  assert.deepEqual(openPieces(run, NOW), [])
})

test('a wave\'s dropped and parked fixes are neither open work nor landed', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [entry(9, 'stage: Build')], {
    1: [entry(9, 'req F1 added: Bigger kites'), entry(9, 'req F2 added: Golden string'), entry(9, 'req F3 added: Silver bell'), entry(8.8, 'req F2 dropped: Golden string'), entry(8.5, 'req F3 parked in wave 1: Silver bell'), entry(8, 'wave 1 shipped')],
    2: [entry(5, 'req F4 added: Quieter shop'), entry(5, 'req F5 added: Brighter sign'), entry(5, 'task T1 added: fit a door'), entry(5, 'task T2 added: paint the sign'), entry(4, 'req F5: failing'), entry(3, 'req F5 dropped: Brighter sign'), entry(3, 'task T2: parked')],
  })
  const { text } = build(repo, run)
  assert.match(text, /- open for 5\.0 h: Quieter shop\. Still being done: fit a door\n/)
  assert.match(text, /Landed in the last two days: Bigger kites\n/)
  assert.doesNotMatch(text, /Golden|Silver|Brighter|paint the sign/)
})

const SIGNS = [{ key: 'a', label: 'One', meaning: 'about 1 hour' }, { key: 'b', label: 'Two', meaning: 'about 3 hours' }]
const question = (more) => ({ id: 'Q1', text: 'Two signs or one?', options: SIGNS, status: 'answered', answeredAt: Date.parse(iso(1)), ...more })

test('a sweep question answered by a press is among the person\'s words, with every choice and the chosen one marked', () => {
  const { repo } = world()
  const run = makeRun(repo, { questions: [question({ pick: 'b', pressed: true })] }, [])
  assert.equal(findWords(repo, 'Two: about 3 hours').pressed, true)
  const { text } = build(repo, run)
  assert.match(text, /\(pressed\) Two: about 3 hours <- to the question: Two signs or one\? \[choices: One: about 1 hour \| Two: about 3 hours \(chosen\)\]/)
  assert.match(text, /answered \(pressed\) "Two: about 3 hours" to: Two signs or one\? \[choices: One: about 1 hour \| Two: about 3 hours \(chosen\)\]/)
})

test('a short answer typed after the number the box fills in is found, and shown as the person\'s', () => {
  const { repo, transcript } = world()
  const run = makeRun(repo, {}, [entry(5, 'ask: Which glue?'), entry(4, 'answered: Q: Which glue? A: drop it')])
  transcript('driver', [typed(4.5, 'Your call on Q1: drop it')])
  assert.equal(findWords(repo, 'drop it').text, 'Your call on Q1: drop it')
  assert.match(build(repo, run).text, /answered "drop it" to: Which glue\?/)
})

test('what the builder records with lcw question is not the person\'s words', () => {
  const { repo } = world()
  const run = makeRun(repo, { questions: [question({ pick: 'other', words: 'yes, always keep a copy of every kite file' }),
    { ...question({ pick: 'a' }), id: 'Q2', text: 'Red glue or blue?' }] }, [])
  assert.equal(findWords(repo, 'always keep a copy'), null)
  assert.equal(findWords(repo, 'One: about 1 hour'), null)
  const { text, about } = build(repo, run)
  assert.equal(about.messages, 0)
  assert.match(text, /the builder's record of an answer: "yes, always keep a copy of every kite file" to: Two signs or one\?/)
  assert.match(text, /the builder's record of an answer: "One: about 1 hour" to: Red glue or blue\?/)
})

test('a recorded answer counts as answered only by a press, or where the person typed those words after being asked', () => {
  const { repo, transcript } = world()
  const run = makeRun(repo, { answeredAsks: [{ text: 'Which remote?', options: [{ key: 'a', label: 'origin', meaning: 'once the token can write' }, { key: 'b', label: 'fork', meaning: 'push to your fork' }] }] }, [
    entry(6, 'ask: Which remote?'), entry(5, 'answered (pressed): Q: Which remote? A: fork: push to your fork'),
    entry(5, 'ask: Which glue?'), entry(4, 'answered: Q: Which glue? A: the red glue stays'),
    entry(3, 'ask: Which paint?'), entry(2, 'answered: Q: Which paint? A: keep every old tin'),
    entry(3, 'ask: Which string?'), entry(2, 'answered: Q: Which string? A: the long one please'),
    entry(3, 'ask: Lid A: or B?'), entry(2, 'answered: Q: Lid A: or B? A: the second'),
  ])
  transcript('driver', [typed(8, 'the long one please'), press(5, 'Which remote?', 'fork: push to your fork'), typed(4.5, 'no, the red glue stays on')])
  const { text } = build(repo, run)
  assert.match(text, /\(pressed\) fork: push to your fork <- to the question: Which remote\? \[choices: origin: once the token can write \| fork: push to your fork \(chosen\)\]/)
  assert.match(text, /answered \(pressed\) "fork: push to your fork" to: Which remote\? \[choices: origin: once the token can write \| fork: push to your fork \(chosen\)\]/)
  assert.match(text, /answered "the red glue stays" to: Which glue\?/)
  assert.match(text, /the builder's record of an answer: "keep every old tin" to: Which paint\?/)
  assert.match(text, /the builder's record of an answer: "the long one please" to: Which string\?/, 'typed before it was asked')
  assert.match(text, /the builder's record of an answer: "the second" to: Lid A: or B\?/)
})

test('outside a repository only the session\'s own messages are taken, from the folder it began in', () => {
  const { transcript } = world()
  const plain = tmp('plain')
  const dir = (folder) => `${process.env.CLAUDE_CONFIG_DIR}/projects/${folder.replace(/[^A-Za-z0-9]/g, '-')}`
  transcript('mine', [typed(3, 'fold the paper boats')], dir(plain), plain)
  transcript('other', [typed(2, 'the secret recipe of another project')], dir(`${plain}/soup`), `${plain}/soup`)
  fs.writeFileSync(`${process.env.CLAUDE_CONFIG_DIR}/history.jsonl`, `${JSON.stringify({ display: 'an older wish of another project', timestamp: NOW - 100 * 3600_000, project: `${plain}/soup`, sessionId: 'gone' })}\n`)
  const { text, about } = buildFile({ run: null, sessionId: 'mine', repoRoot: plain, now: NOW })
  assert.equal(about.messages, 1)
  assert.match(text, /fold the paper boats/)
  assert.equal(findWords(plain, 'the secret recipe of another project', 'mine'), null)
  assert.equal(findWords(plain, 'fold the paper boats', 'mine').text, 'fold the paper boats')
})

test('a session with no run is told by its commits and files, never by what it said of itself', () => {
  const { repo, transcript } = world()
  const call = (id, name, input) => ({ type: 'assistant', timestamp: iso(2), message: { content: [{ type: 'text', text: 'I did splendidly' }, { type: 'tool_use', id, name, input }] } })
  transcript('driver', [typed(3, 'tidy the shop'), call('c1', 'Bash', { command: 'git commit -m "x"' }), call('e1', 'Edit', { file_path: `${repo}/shelf.js` }),
    { type: 'user', timestamp: iso(1), message: { content: [{ type: 'tool_result', tool_use_id: 'c1', content: '[main 1234abc] fix: straighten the shelf\n 1 file changed' }] } }])
  const { text } = build(repo, null)
  assert.match(text, /From 2026-03-10T12:00 to 2026-03-10T14:00, 2\.0 h/)
  assert.match(text, /- fix: straighten the shelf/)
  assert.match(text, /- shelf\.js/)
  assert.doesNotMatch(text, /splendidly/)
})

const pressRow = (content) => saidIn({ type: 'user', timestamp: iso(1), origin: { kind: 'plugin', name: 'lcw' }, message: { content } })[0]

test('a press keeps its whole label, though it holds " on " or quotes, and the question is what follows', () => {
  for (const [label, question] of [['keep the glue on the red ones', 'Which glue stays?'], ['say "go" now', 'Which word. Short or long?']]) {
    const got = pressRow(`LCW: the person pressed "${label}" on ${question}`)
    assert.deepEqual([got.text, got.question], [label, question])
  }
})

test('a press that could be split two ways is kept whole', () => {
  for (const line of ['LCW: the person pressed "say "go" on green" on Which word.', 'LCW: the person pressed Keep it on top on Which lid.']) {
    const got = pressRow(line)
    assert.deepEqual([got.text, got.question], [line, ''])
  }
})

test('a press on a box names the box, though the run\'s title holds " on " and a full stop', () => {
  const title = 'Kites v2. Glue on paper (draft)'
  const paused = pressRow(`LCW: the person pressed "Raise on this run" on the box for the run ${title} (r1), which was paused at the usage mark. LCW has set this session's mark.`)
  assert.deepEqual([paused.text, paused.question], ['Raise on this run', `the box for the run ${title}, which was paused at the usage mark`])
  const resumed = pressRow(`LCW: the person pressed Resume on the box for the unfinished run ${title} (r1) of this repository. LCW has made this session take it over.`)
  assert.deepEqual([resumed.text, resumed.question], ['Resume', `the box for the unfinished run ${title} of this repository`])
  const spend = pressRow('LCW: the person pressed Fix it on the box saying their spend check is failing: the command has failed 3 times in a row. It said: no.')
  assert.deepEqual([spend.text, spend.question], ['Fix it', 'the box saying their spend check is failing: the command has failed 3 times in a row'])
})

test('an answer in the ledger is parted from its question only where there is one way to part them', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [entry(3, 'ask: Which plan A: glue or tape?'), entry(2, 'answered: Q: Which plan A: glue or tape? A: tape it'),
    entry(1, 'answered: Q: Lid A: or B? A: the second')])
  const { text } = build(repo, run)
  assert.match(text, /record of an answer: "tape it" to: Which plan A: glue or tape\?\n/)
  assert.match(text, /record of an answer: Q: Lid A: or B\? A: the second\n/)
  assert.match(text, /Still open:\n- none/)
})

test('what the lists of work cut off is counted, so the reader knows there was more', () => {
  const { repo } = world()
  const asks = Array.from({ length: 12 }, (_, i) => entry(5, `ask: Which glue ${i}?`))
  const decisions = Array.from({ length: 27 }, (_, i) => entry(3, `check: keep sign ${i}`))
  const { text } = build(repo, makeRun(repo, {}, [...asks, ...decisions, entry(2, `check: paint ${'k'.repeat(250)}`)]))
  assert.match(text, /Still open:\n- \(2 older ones left out\)/)
  assert.match(text, /without its reasons:\n- \(3 older ones left out\)/)
  assert.match(text, /- paint k+ \[\.\.\. 56 characters left out \.\.\.\]/)
})

test('what is finished is what landed in the last two days, not the whole run', () => {
  const { repo } = world()
  const run = makeRun(repo, {}, [entry(70, 'task T1 added: sew the tail'), entry(60, 'task T1: done'), entry(5, 'task T2 added: hang a bell'), entry(4, 'task T2: done')])
  assert.match(build(repo, run).text, /Finished in the last two days: hang a bell\n/)
})

test('a task set running again and a fix added again are open work once more, a Build\'s from the reopening', () => {
  const { repo } = world()
  const wave = makeRun(repo, {}, [], { 1: [
    entry(9, 'req F1 added: Bigger kites'), entry(9, 'task T1 added: sew bigger'), entry(8, 'task T1: parked'), entry(8, 'req F1 dropped: Bigger kites'),
    entry(3, 'req F1 added: Bigger kites'), entry(3, 'task T1: running'),
  ] })
  assert.match(build(repo, wave).text, /- open for 9\.0 h: Bigger kites\. Still being done: sew bigger\n/)
  const run = makeRun(world().repo, {}, [entry(9, 'task T1 added: sew'), entry(9, 'task T1: running'), entry(8, 'task T1: done'), entry(2, 'task T1: running')])
  assert.deepEqual(openPieces(run, NOW).map((p) => p.since), [Date.parse(iso(2))])
})

test('a ledger begun with UTC stamps is read on through the local ones written now', () => {
  const run = makeRun(world().repo, {}, [entry(9, 'task T1 added: sew'), ''])
  const before = Date.now()
  appendLedger(run.paths, 'task T1: running')
  const [piece] = openPieces(run, Date.now())
  assert.equal(piece?.title, 'sew')
  assert.ok(piece.since >= before && piece.since <= Date.now(), String(piece.since - before))
})

test('the lines lcw writes for a verdict and a rename in review are read as the requirement, without the reviewer or the person\'s words', () => {
  const r = started()
  r.cli('req', 'add', 'F1', 'Bigger kites')
  inReview(r.dir)
  r.cli('req', 'F1', 'failing', '--by', REVIEWER)
  r.cli('req', 'F1', 'failing', '--by', REVIEWER)
  const config = tmp('claude')
  fs.mkdirSync(`${config}/projects/x`, { recursive: true })
  fs.writeFileSync(`${config}/projects/x/s1.jsonl`, `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), origin: { kind: 'human' }, message: { content: 'call it the long tail kite instead' } })}\n`)
  const renamed = lcw(['req', 'F1', 'rename', 'Long tail kites', '--words', 'the long tail kite'], { ...r.o, env: { CLAUDE_CONFIG_DIR: config } })
  assert.match(renamed.out, /on the person's words/)

  const paths = runPaths(r.dir)
  assert.equal(failedTwice(fs.readFileSync(paths.ledger, 'utf8')), 'F1')
  assert.deepEqual(openPieces({ paths, state: r.state() }, Date.now()).map((p) => [p.title, p.failed]), [['Long tail kites', 2]])
})

test('the files of a session\'s commits are listed, though the shell changed them', () => {
  const { repo, transcript } = world()
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' })
  fs.writeFileSync(`${repo}/sail.js`, 'one')
  git('add', 'sail.js')
  const printed = git('commit', '-m', 'add a sail')
  transcript('driver', [
    { type: 'assistant', timestamp: iso(2), message: { content: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'git commit -m "add a sail"' } }] } },
    { type: 'user', timestamp: iso(1), message: { content: [{ type: 'tool_result', tool_use_id: 'c1', content: printed }] } },
  ])
  assert.match(build(repo, null).text, /Files it changed:\n- sail\.js/)
})
