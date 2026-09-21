import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/**
 * The file handed to a person applying these by hand.
 *
 * This repository holds no credential for the Supabase database, so
 * supabase/migrations/*.sql are pasted into the dashboard SQL editor rather than
 * applied by a workflow. supabase/APPLY_IN_DASHBOARD.sql exists so that is one
 * paste instead of a query, a decision and a second paste.
 *
 * Its whole value is being exactly the two migrations, so the danger is drift: a
 * later change to 001 or 002 that never reaches the file, leaving a stale script
 * that someone runs against the real database. That is what this checks. It
 * needs no database -- scripts/verify-rls.mts applies the file to a real one.
 */
const read = (path: string) => readFileSync(new URL(`../supabase/${path}`, import.meta.url), "utf8");

const first = read("migrations/001_profiles_rls.sql");
const second = read("migrations/002_profiles_rls_recursion_fix.sql");
const combined = read("APPLY_IN_DASHBOARD.sql");

test("the dashboard file contains both migrations, unaltered", () => {
  assert.ok(combined.includes(first), "001 is missing or has been edited inside the dashboard file");
  assert.ok(combined.includes(second), "002 is missing or has been edited inside the dashboard file");
});

test("in that order, because 002 replaces the policies 001 creates", () => {
  // Reversed, the recursive policies from 001 would be the ones left behind and
  // every non-admin profile read would fail.
  assert.ok(combined.indexOf(first) < combined.indexOf(second));
});

test("and adds nothing but comments", () => {
  // Anything executable that is in the file but in neither migration has never
  // been reviewed as a migration and has never been run by verify:rls.
  const statements = (sql: string) =>
    sql
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--"));

  const fromMigrations = new Set([...statements(first), ...statements(second)]);
  const extra = statements(combined).filter((line) => !fromMigrations.has(line));
  assert.deepEqual(extra, [], `the dashboard file carries SQL that is in neither migration:\n  ${extra.join("\n  ")}`);
});

test("it says it is generated, so nobody edits it by hand", () => {
  assert.match(combined.slice(0, 600), /GENERATED/);
  assert.match(combined.slice(0, 600), /tests\/supabase-apply-file\.mts/);
});

test("every statement in it is safe to run twice", () => {
  // The file is offered as re-runnable, and someone will re-run it. Anything
  // that creates without a guard would fail the second time.
  const unguarded = combined
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^create /i.test(line))
    .filter((line) => !/if not exists/i.test(line))
    .filter((line) => !/^create or replace/i.test(line))
    // A policy is guarded by the `drop policy if exists` immediately above it.
    .filter((line) => !/^create policy/i.test(line))
    // As is the signup trigger, by `drop trigger if exists`.
    .filter((line) => !/^create trigger/i.test(line));
  assert.deepEqual(unguarded, [], `these would fail on a second run:\n  ${unguarded.join("\n  ")}`);
});

test("every create policy really is preceded by a drop", () => {
  // Guarding the exemption above rather than trusting it.
  const lines = combined.split("\n").map((l) => l.trim());
  const unpaired: string[] = [];
  lines.forEach((line, i) => {
    if (!/^create policy/i.test(line)) return;
    const name = line.match(/"([^"]+)"/)?.[1];
    const dropped = lines.slice(Math.max(0, i - 3), i).some((l) => /^drop policy if exists/i.test(l) && (!name || l.includes(name)));
    if (!dropped) unpaired.push(line);
  });
  assert.deepEqual(unpaired, [], `these policies are created without being dropped first:\n  ${unpaired.join("\n  ")}`);
});
