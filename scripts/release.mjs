#!/usr/bin/env node
// Cuts a release: bumps package.json (and package-lock.json), moves the
// "## Unreleased" section of CHANGELOG.md under the new version with today's
// date, commits "Release vX.Y.Z" and creates the annotated tag vX.Y.Z.
// Nothing is pushed; the push command is printed at the end.
//
//   npm run release -- patch|minor|major
//
// Refuses to run with a dirty working tree, on a branch other than main, or
// when the Unreleased section is empty.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const level = args.find((a) => !a.startsWith('--'))
const allowBranch = args.includes('--any-branch')

function fail(message) {
  console.error(`release: ${message}`)
  process.exit(1)
}

function git(...cmd) {
  return execFileSync('git', cmd, { cwd: root, encoding: 'utf8' }).trim()
}

if (!['patch', 'minor', 'major'].includes(level ?? '')) {
  fail('usage: npm run release -- patch|minor|major [--any-branch]')
}

if (git('status', '--porcelain') !== '') fail('working tree is not clean; commit or discard changes first')
const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
if (branch !== 'main' && !allowBranch) fail(`on branch "${branch}", not main (pass --any-branch to override)`)

// Version bump.
const pkgPath = resolve(root, 'package.json')
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(pkg.version)
if (!match) fail(`package.json version "${pkg.version}" is not MAJOR.MINOR.PATCH`)
let [major, minor, patch] = match.slice(1).map(Number)
if (level === 'major') [major, minor, patch] = [major + 1, 0, 0]
else if (level === 'minor') [minor, patch] = [minor + 1, 0]
else patch += 1
const version = `${major}.${minor}.${patch}`
const tag = `v${version}`
if (git('tag', '--list', tag) !== '') fail(`tag ${tag} already exists`)

// Changelog: the Unreleased section becomes the new version's section and a
// fresh, empty Unreleased heading is left above it.
const changelogPath = resolve(root, 'CHANGELOG.md')
if (!existsSync(changelogPath)) fail('CHANGELOG.md not found')
const changelog = readFileSync(changelogPath, 'utf8')
const unreleased = /^## Unreleased[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(changelog)
if (!unreleased) fail('CHANGELOG.md has no "## Unreleased" section')
const notes = unreleased[1].trim()
if (notes === '') fail('the Unreleased section is empty; write the release notes first')
const today = new Date().toISOString().slice(0, 10)
const updated = changelog.replace(unreleased[0], `## Unreleased\n\n## ${version} - ${today}\n\n${notes}\n\n`)

// Write, commit, tag.
pkg.version = version
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
const lockPath = resolve(root, 'package-lock.json')
const changed = ['package.json', 'CHANGELOG.md']
if (existsSync(lockPath)) {
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
  lock.version = version
  if (lock.packages && lock.packages['']) lock.packages[''].version = version
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n')
  changed.push('package-lock.json')
}
writeFileSync(changelogPath, updated)

git('add', ...changed)
git('commit', '-m', `Release ${tag}`)
git('tag', '-a', tag, '-m', `Release ${tag}\n\n${notes}`)

console.log(`Released ${tag} on ${branch} (commit ${git('rev-parse', '--short', 'HEAD')}).`)
console.log('Nothing was pushed. To publish:')
console.log(`  git push origin ${branch} ${tag}`)
