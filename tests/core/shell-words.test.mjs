import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCommands, actsIn, bypassed } from '../../scripts/lib/shell-words.mjs'

// an act as one line: what it is, then each thing it names
const said = ({ act, dir, remote, refs, all, tags, delete: deletes, head, ref, repo, packaged, after }) => [packaged ? 'publish' : act,
  dir === undefined ? 'dir=?' : dir && `dir=${dir}`,remote && `remote=${remote}`, ...(refs ?? []).map((r) => `${r.from ?? ''}>${r.to}`),
  all && 'all', tags && 'tags', deletes && 'delete', head && `head=${head}`, ref && `ref=${ref}`, repo && `repo=${repo}`,
  after && `after=${after}`]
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
  ['gh pr create -h'],
  ['gh pr merge 12 -h'],
  // gh may still push on a dry run
  ['gh pr create --fill --dry-run', 'pr'],
  ['gh pr create --body -h', 'pr'],
  ['gh repo create acme/new -h https://a.example --source=. --push', 'push dir=. all'],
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
  ['((x = 1 << n))\ngit push', 'push'],
  ['for ((i = 1 << n; i; i--)); do :; done\ngit push', 'push'],
  ['let x=1<<n\ngit push', 'push'],
  ['((cat <<EOF\ngit push\nEOF\n) ; ls)'],
  // run by a program that runs the rest of its line
  ['nice -n 5 git push', 'push'],
  ['nice -10 git push', 'push'],
  ['stdbuf -oL -e L git push', 'push'],
  ['echo x | xargs -n 1 -I {} git push origin x', 'push remote=origin x>x'],
  ['caffeinate -i -t 60 git push', 'push'],
  ['echo push | xargs grep git'],
  ['gtimeout -k 5 60 git push', 'push'],
  ['xcrun --sdk macosx git push', 'push'],
  ['xcrun --find git'],
  ['git subtree push --prefix=dist origin gh-pages', 'push remote=origin HEAD>gh-pages'],
  ['git subtree -P dist push origin abc:refs/heads/x', 'push remote=origin HEAD>x'],
  ['git subtree split -P dist -b push'],
  ['git subtree push -h'],
  // a heredoc a shell reads its commands from
  ['bash <<EOF\ngit push\nEOF', 'push'],
  ['cd /w && sudo sh -eu <<-\'END\' > log\n\tgit push\n\tEND\ngh pr create', 'push dir=/w', 'pr dir=/w'],
  ['bash -s -- x <<EOF && ls\ncd /w\ngit push\nEOF', 'push dir=/w'],
  ['x=$(bash -o pipefail <<EOF\ngit push\nEOF\n)', 'push'],
  // here it is only what the script or the command is given
  ['bash deploy.sh <<EOF\ngit push\nEOF'],
  ['bash -c cat <<EOF\ngit push\nEOF'],
  ['bash -n <<EOF\ngit push\nEOF'],
  ['bash <<EOF\ncat <<IN\ngit push\nIN\nEOF'],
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
  ['gh release upload v1 dist.zip --clobber', 'release'],
  ['gh release upload --help'],
  ['gh release download v1'],
  ['gh release edit v1 --draft=false', 'release'],
  ['gh workflow run deploy.yml', 'release'],
  ['gh workflow run deploy.yml --ref lcw/x -f env=live', 'release ref=lcw/x'],
  ['gh workflow run -r lcw/x deploy.yml', 'release ref=lcw/x'],
  ['gh release create v1 --target main --notes "--target other"', 'release ref=main'],
  ['git push && gh pr create', 'push', 'pr'],
  // a new repository's first push
  ['gh repo create acme/new --private --source=. --push', 'push dir=. all'],
  ['gh repo new x -s /w -r up --push', 'push dir=/w all'],
  ['gh repo create x --source . --push=false'],
  ['gh repo create x --public -d "--push"'],
  ['gh repo create x --clone'],
  // packages
  ['npm publish', 'publish'],
  ['npm --registry https://r.example publish --access public', 'publish'],
  ['pnpm -r --filter a publish', 'publish'],
  ['cd /w && pnpm -C pkg publish', 'publish dir=/w/pkg'],
  ['yarn publish --new-version 1.0.0', 'publish'],
  ['yarn npm publish', 'publish'],
  ['yarn workspace a npm publish', 'publish'],
  ['yarn workspaces foreach -A npm publish', 'publish'],
  ['cargo +nightly publish -p a', 'publish'],
  ['npm publish --dry-run'],
  ['cargo publish -n'],
  ['npm publish --help'],
  ['npm run publish-docs'],
  ['npm run publish'],
  ['npm view publish'],
  ['npm install publish'],
  ['echo "npm publish"'],
  // container images
  ['docker push acme/w:1', 'publish'],
  ['docker image push -a acme/w', 'publish'],
  ['podman push w quay.io/acme/w', 'publish'],
  ['podman image push acme/w', 'publish'],
  ['docker compose push web', 'publish'],
  ['docker-compose -f a.yml push', 'publish'],
  ['docker --context x push acme/w', 'publish'],
  ['sudo docker -H tcp://h:2375 --config /c push acme/w', 'publish'],
  ['cd /w && docker compose -f a.yml -p demo push', 'publish dir=/w'],
  ['docker manifest push acme/w', 'publish'],
  ['docker buildx build --platform linux/amd64 -t acme/w --push .', 'publish'],
  ['docker --log-level debug build --push=true .', 'publish'],
  ['docker buildx bake --push', 'publish'],
  ['docker compose build --push', 'publish'],
  ['docker buildx build -o type=registry .', 'publish'],
  ['docker buildx build --output=type=image,name=acme/w,push=true .', 'publish'],
  ['docker build -t localhost:5000/w -t ghcr.io/acme/w --push .', 'publish'],
  ['docker build -t ghcr.io/acme/w --tag=localhost:5000/w --push .', 'publish'],
  // a podman image of one's own is named localhost/..., and it is where it goes that counts
  ['podman push localhost/w docker://quay.io/acme/w', 'publish'],
  ['docker push localhost.example.com/w', 'publish'],
  ['docker push localhost:5000/w'],
  // with another machine's daemon named, localhost is that machine
  ['docker --context prod push localhost:5000/w', 'publish'],
  ['docker -c prod compose push localhost:5000/w', 'publish'],
  ['docker -H ssh://me@host push localhost:5000/w', 'publish'],
  ['docker --host=tcp://host:2375 buildx build -t localhost:5000/w --push .', 'publish'],
  ['podman --connection prod push localhost:5000/w', 'publish'],
  ['DOCKER_HOST=ssh://me@host docker push localhost:5000/w', 'publish'],
  ['export DOCKER_HOST=ssh://me@host && docker push localhost:5000/w', 'publish'],
  ['DOCKER_HOST=ssh://me@host docker ps; DOCKER_HOST= docker push localhost:5000/w'],
  ['docker build -c 512 -t localhost:5000/w --push .'],
  ['docker push -q 127.0.0.1/w'],
  ['docker push --platform linux/amd64 localhost:5000/w'],
  ['podman push w docker://localhost:5000/w'],
  ['docker buildx build -tlocalhost:5000/w --tag 127.0.0.1:5000/w:2 --push .'],
  ['docker build -t acme/w .'],
  ['docker buildx build --push=false .'],
  ['docker buildx build -o type=local,dest=out .'],
  ['docker compose build'],
  ['docker pull acme/w'],
  ['docker run --rm acme/w push'],
  ['docker compose run web push'],
  ['docker push --help'],
  ['docker compose --dry-run push'],
  ['grep -rn "docker push" . && git commit -m "docker push" && echo "docker build --push"'],
  // what can change a branch, or the one checked out, before a later publish
  ['git switch x && git push', 'push after=git switch'],
  ['git -C /w merge x; gh pr create', 'pr after=git merge'],
  ['git pull --rebase && git push', 'push after=git pull'],
  ['git rebase main && git push', 'push after=git rebase'],
  ['git cherry-pick a1 && git push', 'push after=git cherry-pick'],
  ['git reset --hard other && git push', 'push after=git reset'],
  ['git checkout other && git push', 'push after=git checkout'],
  ['git checkout other -- && git push', 'push after=git checkout'],
  ['git branch -f mine other && git push', 'push after=git branch'],
  ['git branch -D mine && git push', 'push after=git branch'],
  ['git am x.patch && git push', 'push after=git am'],
  ['git update-ref refs/heads/mine other && git push', 'push after=git update-ref'],
  ['git symbolic-ref HEAD refs/heads/other && git push', 'push after=git symbolic-ref'],
  ['git fetch . other:mine && git push', 'push after=git fetch'],
  ['gh pr checkout 3 && git push', 'push after=gh pr checkout'],
  ['bash -c "git switch x" && npm publish', 'publish after=git switch'],
  ['git switch x && gh pr merge', 'merge after=git switch'],
  ['git push && git switch x', 'push'],
  ['git fetch origin && git push', 'push'],
  ['git fetch git@github.com:acme/x.git main && git push', 'push'],
  ['git status && git add a && git commit -m "git switch" && git push', 'push'],
  ['git branch --show-current && git branch -a -vv && git branch new && git push', 'push'],
  ['git checkout -- a.txt && git reset -q -- b.txt && git push', 'push'],
  ['git symbolic-ref --short HEAD && git push', 'push'],
  ['git stash && git push', 'push'],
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
