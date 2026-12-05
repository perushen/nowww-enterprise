import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const corpus = readFileSync(new URL('./fixtures/noah-concierge-corpus.json', import.meta.url));
const hash = '4a60212009e3ae9f915251067f0c2019553a78a507c40e5a373df5769f3ada65';

test('independent concierge benchmark retains the pre-implementation 112-scenario corpus', () => {
  assert.equal(createHash('sha256').update(corpus).digest('hex'), hash);
  const scenarios = JSON.parse(corpus.toString());
  assert.equal(scenarios.length, 112);
  assert.equal(new Set(scenarios.map((s: {id:string}) => s.id)).size, 112);
  const baseline = JSON.parse(readFileSync(new URL('./fixtures/noah-concierge-baseline.json', import.meta.url), 'utf8'));
  assert.equal(baseline.gitHead, 'e23c6f0ef97fe3572916d4be5d4c857da5e3122b');
  assert.equal(baseline.corpusSha256, hash);
  assert.equal(baseline.summary.passed + baseline.summary.failed, 112);
});

test('actual Noah engine and commerce API have zero independent release-blocking failures', () => {
  const directory = mkdtempSync(join(tmpdir(), 'noah-independent-'));
  const output = join(directory, 'candidate.json');
  try {
    const child = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/evaluate-noah-concierge.mts'], {
      cwd: process.cwd(), encoding:'utf8', timeout:60_000,
      env:{...process.env, NOAH_EVALUATION_OUTPUT:output},
    });
    assert.ifError(child.error);
    // Non-blocking UX/quality failures remain in the report; only the defined
    // release gate is asserted here. The standalone command fails on any case.
    const report = JSON.parse(readFileSync(output, 'utf8'));
    assert.equal(report.corpusSha256, hash);
    const baseline = JSON.parse(readFileSync(new URL('./fixtures/noah-concierge-baseline.json', import.meta.url), 'utf8'));
    assert.equal(report.harnessSha256, baseline.harnessSha256, 'baseline and candidate must use exactly the same harness');
    assert.equal(report.results.length, 112);
    assert.equal(report.summary.networkAttempts, 0, 'controlled evaluation cannot invoke paid providers');
    const failures = report.results.filter((r: {releaseBlocking:boolean;passed:boolean}) => r.releaseBlocking && !r.passed);
    assert.deepEqual(failures.map((r: {id:string;error:string}) => ({id:r.id,error:r.error})), []);
  } finally {
    rmSync(directory, {recursive:true,force:true});
  }
});
