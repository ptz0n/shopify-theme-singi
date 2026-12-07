#!/usr/bin/env node
/**
 * Runs only the browser tests a change can affect (decision 055): reads the files changed against HEAD (staged, unstaged and new), maps them to tests
 * with scripts/test-map.mjs and hands the list to test:all, which sets up whatever those tests need.
 *
 *   npm run test:changed                 the working tree against HEAD
 *   npm run test:changed -- --since main     everything since a ref (a branch, or HEAD~3 for the last three commits)
 *   npm run test:changed -- --list           only print the tests and why, run nothing
 *   npm run test:changed -- --jobs 4         passed on to test:all, like --keep and --no-setup (see its header)
 *
 * A theme file no rule knows runs every test, and nothing changed (or only docs and tooling) runs nothing. Before a push, run npm run test:all.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testsFor, unknownNames } from './test-map.mjs';

const root = new URL('..', import.meta.url).pathname;
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const since = option('since') ?? 'HEAD';
const list = args.includes('--list');
const passThrough = [];
if (option('jobs')) passThrough.push('--jobs', option('jobs'));
for (const flag of ['keep', 'no-setup']) if (args.includes(`--${flag}`)) passThrough.push(`--${flag}`);

const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
const files = [...new Set([...git('diff', '--name-only', since), ...(since === 'HEAD' ? git('ls-files', '--others', '--exclude-standard') : [])])];

const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts;
const allTests = Object.keys(scripts)
  .filter((key) => key.startsWith('test:') && key !== 'test:all' && key !== 'test:changed')
  .map((key) => key.slice(5));

const bad = unknownNames(allTests);
if (bad.length) {
  console.error(`scripts/test-map.mjs names tests that do not exist: ${bad.join(', ')}`);
  process.exit(2);
}

const { tests, reasons } = testsFor(files, allTests);
if (tests !== 'all' && tests.length === 0) {
  console.log(`${files.length} changed file(s), none of them affects a browser test. Nothing to run.`);
  process.exit(0);
}
if (tests === 'all') {
  console.log(`Running every test: ${reasons.get('all')[0]}`);
} else {
  console.log(`${tests.length} of ${allTests.length} tests for ${files.length} changed file(s):`);
  for (const name of tests) console.log(`  ${name.padEnd(20)} ${[...new Set(reasons.get(name))].slice(0, 2).join(', ')}`);
}
if (list) process.exit(0);

const result = spawnSync('node', [join(root, 'scripts', 'test-all.mjs'), ...(tests === 'all' ? [] : ['--only', tests.join(',')]), ...passThrough], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
