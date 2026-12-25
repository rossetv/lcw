import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCommands, actsIn, bypassed } from '../../scripts/lib/shell-words.mjs'

// an act as one line: what it is, then each thing it names
const said = ({ act, dir, remote, refs, all, tags, delete: deletes, head, ref, repo }) => [act,
  dir === undefined ? 'dir=?' : dir && `dir=${dir}`,remote && `remote=${remote}`, ...(refs ?? []).map((r) => `${r.from ?? ''}>${r.to}`),
  all && 'all', tags && 'tags', deletes && 'delete', head && `head=${head}`, ref && `ref=${ref}`, repo && `repo=${repo}`]
  .filter(Boolean).join(' ')

const CASES = [
  // only mentions
  ['git log --grep push'],
  ['git commit -m "gh pr merge 12"'],
  ['git commit -m "one\ngit push origin main"'],
  ['grep "git push" file'],
  ["echo 'a; git push'"],
  ['lcw ledger "gh pr merge 12"'],
  ['git stash push -m x'],
  ['git push --dry-run origin main'],
  ['git push -nf origin main'],
  ['gh pr view 12'],
  ['gh release view v1'],
  ['gh release edit v1 --notes x'],
  ['gh pr merge --help'],
  ['cat <<EOF > notes\ngit push\nit\'s gh pr merge 1\nEOF\nls'],
  ['git commit -F - <<-\'END\'\n\tgh release create v1\n\tEND'],
  ['git commit -m "$(cat <<\'EOF\'\nit\'s a push: git push\nEOF\n)"'],
  ['ls # git push'],
  // pushes
  ['git push', 'push'],
  ['git -C "/a b" push -u origin "lcw/x"', 'push dir=/a b remote=origin lcw/x>lcw/x'],
  ['cd /w && git push', 'push dir=/w'],
  ['cd /w; cd sub && git -C ../other push', 'push dir=/w/other'],
  ['(cd /w && ls); git push', 'push'],
  ['cd "$TREE" && git push', 'push dir=?'],
  ['cd - && git push', 'push dir=?'],
  ['cd "$W"; cd sub && git -C ../x push', 'push dir=?'],
  ['cd "$W" && git -C sub push', 'push dir=?'],
  ['cd "$W"; cd /w && git push', 'push dir=/w'],
  ['cd "$W" && git -C /w push', 'push dir=/w'],
  ['cd "$W" && gh pr create', 'pr dir=?'],
  ['cd - && bash -c "git push"', 'push dir=?'],
  ['git -c a=b --no-pager --git-dir /g push origin HEAD:refs/heads/main', 'push remote=origin HEAD>main'],
  ['git push origin +a:b :old', 'push remote=origin a>b >old delete'],
  ['git push -d origin old', 'push remote=origin >old delete'],
  ['git push --all --follow-tags -o ci.skip --repo up', 'push remote=up all tags'],
  ['git push --mirror backup', 'push remote=backup all tags'],
  ['git push origin tag v1', 'push remote=origin refs/tags/v1>refs/tags/v1 tags'],
  ['git push origin "$BRANCH" 2>&1 | tail -5', 'push remote=origin $BRANCH>$BRANCH'],
  ['git push origin x > out.log', 'push remote=origin x>x'],
  ['GIT_TRACE=1 env -u A sudo -u me nohup git push', 'push'],
  ['timeout 60 /usr/bin/git \\\n  push origin x', 'push remote=origin x>x'],
  ["bash -lc 'cd /w && git push'", 'push dir=/w'],
  ['eval "git push"', 'push'],
  ['echo "$(git push)"', 'push'],
  ['x=`git push`', 'push'],
  ['if true; then { git push; }; fi', 'push'],
  ["# this run's work\ngit push", 'push'],
  ["ls # don't\ngit push", 'push'],
  ['((n = 1<<2))\ngit push', 'push'],
  ['grep x <<<"$y"\ngit push', 'push'],
  // pull requests, merges, releases
  ['gh pr create --draft --title "a -H b" -H lcw/x', 'pr head=lcw/x'],
  ['gh pr new --head=lcw/x --repo a/b', 'pr head=lcw/x repo=a/b'],
  ['gh pr create --body "$(cat <<\'EOF\'\n## What\nit\'s done)\nEOF\n)"', 'pr'],
  ['for i in 1; do gh pr merge $i; done', 'merge ref=$i'],
  ['gh -R a/b pr merge 12 --squash', 'merge ref=12 repo=a/b'],
  ['gh pr merge --subject "a b" --auto', 'merge'],
  ['gh release create v1', 'release'],
  ['gh release new v1', 'release'],
  ['gh release edit v1 --draft=false', 'release'],
  ['gh workflow run deploy.yml', 'release'],
  ['gh workflow run deploy.yml --ref lcw/x -f env=live', 'release ref=lcw/x'],
  ['gh workflow run -r lcw/x deploy.yml', 'release ref=lcw/x'],
  ['gh release create v1 --target main --notes "--target other"', 'release ref=main'],
  ['git push && gh pr create', 'push', 'pr'],
  // text that cannot be split
  ['git push; echo "open', 'push'],
  ['git push; echo $(', 'push'],
]

for (const [line, ...acts] of CASES) {
  test(`${JSON.stringify(line)} publishes ${acts.join(', ') || 'nothing'}`, () => {
    assert.deepEqual(actsIn(readCommands(line).commands).map(said), acts)
  })
}

test('the comment a line ends with is given, its lines joined', () => {
  assert.equal(readCommands('git push # lcw-bypass: false positive: it\'s not ours').comment, "lcw-bypass: false positive: it's not ours")
  assert.equal(readCommands('git push\n# lcw-bypass: one\n# two\n').comment, 'lcw-bypass: one two')
})

test('a comment with commands after it, or inside a quote, is not the line\'s', () => {
  assert.equal(readCommands('# lcw-bypass: x\ngit push').comment, null)
  assert.equal(readCommands('git push -o "# lcw-bypass: x"').comment, null)
})

test('a bypass of lcw is told apart from the word elsewhere', () => {
  const any = (line) => readCommands(line).commands.some(bypassed)
  assert.ok(any('lcw stage Ship --bypass "why"'))
  assert.ok(any('cd /w && node "/p/scripts/lcw.mjs" stage Ship --bypass=why'))
  assert.ok(!any('lcw ledger "do not use --bypass"'))
  assert.ok(!any('grep -- --bypass scripts/lcw.mjs'))
})
