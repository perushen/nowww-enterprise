import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";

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
const dir = new URL("../supabase/migrations/", import.meta.url);
const read = (path: string) => readFileSync(new URL(`../supabase/${path}`, import.meta.url), "utf8");

/** Every migration, in the order they must be applied. */
const names = readdirSync(dir).filter((n) => n.endsWith(".sql")).sort();
const migrations = names.map((name) => ({ name, sql: readFileSync(new URL(name, dir), "utf8") }));
const combined = read("APPLY_IN_DASHBOARD.sql");

test("there is more than one migration, so this is not vacuous", () => {
  assert.ok(migrations.length >= 2, `found ${migrations.length} migration(s)`);
});

test("the dashboard file contains every migration, unaltered", () => {
  for (const { name, sql } of migrations) {
    assert.ok(combined.includes(sql), `${name} is missing from the dashboard file, or has been edited inside it`);
  }
});

test("in the order they must be applied", () => {
  // 001 creates the recursive policies 002 replaces, and 002's create-or-replace
  // re-grants EXECUTE to anon under Supabase's default privileges, which 003
  // revokes. Out of order, the database ends up in the state each later file
  // exists to fix.
  const positions = migrations.map(({ name, sql }) => ({ name, at: combined.indexOf(sql) }));
  for (let i = 1; i < positions.length; i++) {
    assert.ok(
      positions[i - 1].at < positions[i].at,
      `${positions[i].name} appears before ${positions[i - 1].name}`,
    );
  }
});

test("and adds nothing but comments", () => {
  // Anything executable in the file but in no migration has never been reviewed
  // as a migration and has never been run by verify:rls.
  const statements = (sql: string) =>
    sql
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("--"));

  const fromMigrations = new Set(migrations.flatMap(({ sql }) => statements(sql)));
  const extra = statements(combined).filter((line) => !fromMigrations.has(line));
  assert.deepEqual(extra, [], `the dashboard file carries SQL that is in no migration:\n  ${extra.join("\n  ")}`);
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
