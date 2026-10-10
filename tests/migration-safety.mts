import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assessMigrationHistory, describeMigrationFailure, validateMigrationConnection, validateMigrationDispatch } from "../scripts/migration-safety.mjs";

const dispatch = { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/codex/staging", INPUT_TARGET: "staging", INPUT_MODE: "status" };
const connection = { DIRECT_URL: "postgresql://postgres.synthetic:synthetic%21@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require", MIGRATION_DB_HOST: "aws-0-eu-west-1.pooler.supabase.com", MIGRATION_DB_NAME: "postgres", MIGRATION_DB_USER: "postgres.synthetic" };

test("hosted provider diagnostics distinguish actionable categories without leaking details", () => {
  for (const [code, expected] of [["28P01", /authentication/], ["28000", /authorisation/], ["42501", /privileges/], ["ENOTFOUND", /hostname resolution/], ["EAI_AGAIN", /hostname resolution/], ["ECONNREFUSED", /network connection/], ["ECONNRESET", /network connection/], ["ETIMEDOUT", /timed out/], ["57014", /cancelled or exceeded/], ["SELF_SIGNED_CERT_IN_CHAIN", /TLS certificate/], ["ERR_TLS_CERT_ALTNAME_INVALID", /TLS certificate/]] as const) {
    const provider = Object.assign(new Error("postgresql://private-user:private-password@private-host/database"), {code, detail:"private-detail", cause:new Error("private-cause")});
    const diagnostic = describeMigrationFailure(provider);
    assert.match(diagnostic,expected);
    assert.doesNotMatch(diagnostic,/private-|postgresql:|Error:|\n/);
  }
});
test("password rejection and authentication access rejection remain distinct without provider details", () => {
  const password = describeMigrationFailure({code:"28P01", message:"private-password private-host", detail:"private-detail"});
  const access = describeMigrationFailure({code:"28000", message:"private-password private-host", detail:"private-detail"});
  assert.notEqual(password,access);
  assert.match(password,/password authentication was rejected/);
  assert.doesNotMatch(access,/password authentication was rejected/);
  for (const diagnostic of [password,access]) assert.doesNotMatch(diagnostic,/private-|28P01|28000|postgresql:|\n/);
});
test("unknown or hostile provider errors cannot forge log content or expose nested secrets", () => {
  const fallback = describeMigrationFailure(null);
  for (const error of [undefined, "private-password", {code:"28P01\nforged-secret",message:"private-secret"}, {code:"UNKNOWN",cause:{code:"28P01",message:"private-secret"}}, {message:"timeout expired private-secret"}, new Proxy({}, {getOwnPropertyDescriptor(){throw new Error("private-secret");}})]) assert.equal(describeMigrationFailure(error),fallback);
  let getterRead = false;
  assert.equal(describeMigrationFailure({get code(){getterRead=true;throw new Error("private-secret");},get message(){getterRead=true;throw new Error("private-secret");}}),fallback);
  assert.equal(getterRead,false);
});
test("code-free pg timeouts use exact fixed messages and retain strict TLS", () => {
  for (const message of ["timeout expired", "Connection terminated due to connection timeout", "Query read timeout"]) assert.match(describeMigrationFailure(new Error(message)),/timed out/);
  assert.match(describeMigrationFailure({code:"SELF_SIGNED_CERT_IN_CHAIN"}),/Certificate validation remains enabled/);
  assert.match(readFileSync("scripts/migration-runner.mts","utf8"),/ssl: tls\.ssl/);
  assert.match(readFileSync("scripts/migration-tls.mjs","utf8"),/rejectUnauthorized: true/);
  assert.match(readFileSync("scripts/migration-runner.mts","utf8"),/describeMigrationFailure\(error\)/);
});

test("staging status is explicitly read-only without deploy confirmation", () => assert.deepEqual(validateMigrationDispatch(dispatch), {target:"staging",mode:"status"}));
for (const target of ["staging", "production"]) {
  test(`${target} deploy needs exact target confirmation`, () => {
    const env = {...dispatch, GITHUB_REF:"refs/heads/main", INPUT_TARGET:target, INPUT_MODE:"deploy"};
    assert.throws(() => validateMigrationDispatch(env));
    assert.throws(() => validateMigrationDispatch({...env, INPUT_CONFIRM:`migrate the ${target === "staging" ? "production" : "staging"} database`}));
    assert.equal(validateMigrationDispatch({...env, INPUT_CONFIRM:`migrate the ${target} database`}).target, target);
  });
}
for (const [key,value] of [["GITHUB_EVENT_NAME","push"],["INPUT_TARGET",""],["INPUT_TARGET","other"],["INPUT_MODE","reset"],["INPUT_MODE",""]]) {
  test(`invalid ${key}=${value} cannot reach a migration`, () => assert.throws(() => validateMigrationDispatch({...dispatch,[key]:value})));
}
test("production status and deploy both refuse a feature branch", () => {
  for (const mode of ["status","deploy"]) assert.throws(() => validateMigrationDispatch({...dispatch,INPUT_TARGET:"production",INPUT_MODE:mode,INPUT_CONFIRM:"migrate the production database"}));
});
test("quotes, command substitution and newlines remain inert process input", () => {
  const dir = mkdtempSync(join(tmpdir(),"nowww-migration-input-"));
  const marker = join(dir,"should-not-exist");
  try {
    const child = spawnSync(process.execPath,["scripts/migration-safety.mjs"],{encoding:"utf8",env:{...process.env,...dispatch,INPUT_MODE:"deploy",INPUT_CONFIRM:`\"; touch '${marker}'; $(touch '${marker}')\n`,GITHUB_OUTPUT:join(dir,"output")}});
    assert.equal(child.status,1);
    assert.equal(existsSync(marker),false);
    assert.equal(existsSync(join(dir,"output")),false);
    assert.doesNotMatch(child.stderr,/touch|should-not-exist/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test("validated workflow outputs contain only the allowed target and mode", () => {
  const dir = mkdtempSync(join(tmpdir(),"nowww-migration-output-"));
  try {
    const output = join(dir,"output");
    const child = spawnSync(process.execPath,["scripts/migration-safety.mjs"],{encoding:"utf8",env:{...process.env,...dispatch,GITHUB_OUTPUT:output}});
    assert.equal(child.status,0); assert.equal(readFileSync(output,"utf8"),"target=staging\nmode=status\n");
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test("Supabase session endpoint is accepted without rewriting its hostname", () => assert.equal(validateMigrationConnection(connection).hostname,connection.MIGRATION_DB_HOST));
test("staging original passwords survive reserved characters, Unicode and literal percent encodings exactly once", () => {
  for (const password of ["reserved:@/#?[]+&=\\\\!", "literal%40%25", " isiZulu-é-🍛 ", " leading and trailing "]) {
    const url = validateMigrationConnection({...connection,INPUT_TARGET:"staging",DIRECT_URL:"stale-malformed-uri",MIGRATION_DB_PASSWORD:password});
    assert.equal(decodeURIComponent(url.password),password);
    assert.equal(decodeURIComponent(url.username),connection.MIGRATION_DB_USER);
    assert.equal(url.hostname,connection.MIGRATION_DB_HOST);
    assert.equal(url.port,"5432");
    assert.equal(url.searchParams.get("sslmode"),"require");
    assert.equal(url.searchParams.get("sslaccept"),"strict");
  }
});
test("original password input cannot alter connection identity or TLS", () => {
  const password = "private-pass@attacker.invalid:6543/other?sslmode=disable#fragment";
  const url = validateMigrationConnection({...connection,INPUT_TARGET:"staging",MIGRATION_DB_PASSWORD:password});
  assert.equal(decodeURIComponent(url.password),password);
  assert.equal(url.hostname,connection.MIGRATION_DB_HOST);
  assert.equal(url.pathname,"/postgres");
  assert.equal(url.hash,"");
  assert.equal(url.searchParams.get("sslmode"),"require");
  assert.equal(url.searchParams.get("sslaccept"),"strict");
});
test("separate password is staging-only and errors never expose it", () => {
  for (const INPUT_TARGET of [undefined,"production","other"]) {
    assert.throws(()=>validateMigrationConnection({...connection,INPUT_TARGET,MIGRATION_DB_PASSWORD:"private-password"}),error=>{
      assert.match(String(error),/staging-only/);assert.doesNotMatch(String(error),/private-password/);return true;
    });
  }
  for (const password of ["private-password\n", "private-password\r", "private-password\u0000", "private-password\ud800"]) {
    assert.throws(()=>validateMigrationConnection({...connection,INPUT_TARGET:"staging",MIGRATION_DB_PASSWORD:password}),error=>{
      assert.doesNotMatch(String(error),/private-password|postgresql:\/\//);return true;
    });
  }
});
test("separate password requires all identity variables and refuses malformed hosts", () => {
  const env={...connection,INPUT_TARGET:"staging",MIGRATION_DB_PASSWORD:"private-password"};
  for (const key of ["MIGRATION_DB_HOST","MIGRATION_DB_NAME","MIGRATION_DB_USER"]) assert.throws(()=>validateMigrationConnection({...env,[key]:""}));
  for (const host of ["localhost","aws-0-eu-west-1.pooler.supabase.com:6543","bad host","host/other","host@other"]) {
    assert.throws(()=>validateMigrationConnection({...env,MIGRATION_DB_HOST:host}));
  }
});
test("missing separate password preserves existing production DIRECT_URL behaviour", () => {
  for (const MIGRATION_DB_PASSWORD of [undefined,""]) {
    const url=validateMigrationConnection({...connection,INPUT_TARGET:"production",MIGRATION_DB_PASSWORD});
    assert.equal(decodeURIComponent(url.password),"synthetic!");
  }
});
test("both protected workflows pass the password only to the database job", () => {
  for (const path of [".github/workflows/migrate.yml",".github/workflows/supabase-policies.yml"]) {
    const workflow=readFileSync(path,"utf8");
    assert.equal((workflow.match(/secrets\.MIGRATION_DB_PASSWORD/g)??[]).length,1);
    const beforeDatabaseJob=workflow.slice(0,workflow.indexOf("  migrate:")>=0?workflow.indexOf("  migrate:"):workflow.indexOf("  policies:"));
    assert.doesNotMatch(beforeDatabaseJob,/secrets\.MIGRATION_DB_PASSWORD/);
    assert.doesNotMatch(workflow,/run:.*MIGRATION_DB_PASSWORD/);
  }
});
test("direct PostgreSQL endpoint is accepted when independently bound", () => assert.equal(validateMigrationConnection({...connection,DIRECT_URL:"postgres://postgres:synthetic@db.synthetic.supabase.co:5432/postgres?sslmode=verify-full",MIGRATION_DB_HOST:"db.synthetic.supabase.co",MIGRATION_DB_USER:"postgres"}).hostname,"db.synthetic.supabase.co"));
test("Prisma CLI URI is normalised to its required TLS and strict certificate form", () => {
  for (const mode of ["require","verify-full"]) {
    const url = validateMigrationConnection({...connection,DIRECT_URL:connection.DIRECT_URL.replace("sslmode=require",`sslmode=${mode}`)});
    assert.equal(url.searchParams.get("sslmode"),"require"); assert.equal(url.searchParams.get("sslaccept"),"strict");
  }
  assert.equal(validateMigrationConnection({...connection,DIRECT_URL:`${connection.DIRECT_URL}&sslaccept=strict`}).searchParams.get("sslaccept"),"strict");
});
for (const [label,url] of [
  ["missing",""], ["malformed","secret-not-a-uri"], ["placeholder",connection.DIRECT_URL.replace("synthetic%21","[YOUR-PASSWORD]")],
  ["transaction port",connection.DIRECT_URL.replace(":5432",":6543")], ["transaction flag",`${connection.DIRECT_URL}&pgbouncer=true`],
  ["unknown pooler",connection.DIRECT_URL.replace("aws-0-eu-west-1.pooler.supabase.com","ep-synthetic-pooler.eu.neon.tech")],
  ["no TLS",connection.DIRECT_URL.replace("sslmode=require","sslmode=disable")], ["wrong protocol",connection.DIRECT_URL.replace("postgresql:","https:")],
  ["wrong schema",`${connection.DIRECT_URL}&schema=private`], ["newline",`${connection.DIRECT_URL}\nforged`],
  ["duplicate TLS mode",`${connection.DIRECT_URL}&sslmode=disable`], ["certificate bypass",`${connection.DIRECT_URL}&sslaccept=accept_invalid_certs`],
  ["ambiguous database path",connection.DIRECT_URL.replace("/postgres?","/postgres/other?")],
  ...["host=other","user=other","port=6543","password=other","options=-c%20search_path=private","ssl=no-verify"].map(value => [value.split("=")[0] + " query override",`${connection.DIRECT_URL}&${value}`]),
]) {
  test(`${label} fails without exposing URI or password`, () => {
    assert.throws(() => validateMigrationConnection({...connection,DIRECT_URL:url}), error => {
      assert.doesNotMatch(String(error),/postgresql:\/\/|synthetic%21|secret-not-a-uri|YOUR-PASSWORD|forged/); return true;
    });
  });
}
for (const key of ["MIGRATION_DB_HOST","MIGRATION_DB_NAME","MIGRATION_DB_USER"]) {
  test(`${key} binds shared Supabase pooler to this project's identity`, () => {
    assert.throws(() => validateMigrationConnection({...connection,[key]:"different-project"}));
    assert.throws(() => validateMigrationConnection({...connection,[key]:""}));
  });
}
const committed = new Map([["001_first","aaa"],["002_second","bbb"]]);
const row = {migration_name:"001_first",checksum:"aaa",finished_at:new Date(),rolled_back_at:null};
test("fresh empty database reports pending migrations without querying nonexistent history", () => assert.deepEqual(assessMigrationHistory(committed,[],false,0),{fresh:true,applied:0,pending:["001_first","002_second"]}));
test("nonempty database without history cannot be silently baselined", () => assert.throws(() => assessMigrationHistory(committed,[],false,1)));
test("applied prefix reports remaining committed migrations", () => assert.deepEqual(assessMigrationHistory(committed,[row],true,2),{fresh:false,applied:1,pending:["002_second"]}));
test("unfinished migration blocks even if other migrations are pending", () => assert.throws(() => assessMigrationHistory(committed,[{...row,finished_at:null}],true,1)));
test("unknown migration and altered SQL checksum both block", () => {
  assert.throws(() => assessMigrationHistory(committed,[{...row,migration_name:"unknown"}],true,1));
  assert.throws(() => assessMigrationHistory(committed,[{...row,checksum:"changed"}],true,1));
});
test("duplicate active history and non-prefix application both block", () => {
  assert.throws(() => assessMigrationHistory(committed,[row,row],true,1));
  assert.throws(() => assessMigrationHistory(committed,[{...row,migration_name:"002_second",checksum:"bbb"}],true,1));
});
test("explicitly rolled-back history is not mistaken for an applied migration", () => assert.equal(assessMigrationHistory(committed,[{...row,finished_at:null,rolled_back_at:new Date()}],true,1).applied,0));
test("migration CLI selects DIRECT_URL while leaving DATABASE_URL fallback intact", () => {
  const probe = "import imported from './prisma.config.ts'; const config = imported.default ?? imported; console.log(config.datasource.url);";
  for (const direct of ["postgresql://synthetic/migrate", ""]) {
    const env = {...process.env,DATABASE_URL:"postgresql://synthetic/runtime",DIRECT_URL:direct};
    if (!direct) delete (env as NodeJS.ProcessEnv).DIRECT_URL;
    const child = spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",probe],{encoding:"utf8",env});
    assert.equal(child.status,0,child.stderr); assert.equal(child.stdout.trim(),direct || env.DATABASE_URL);
  }
});
test("manual workflow never embeds input expressions in executable shell text", () => {
  const workflow = readFileSync(".github/workflows/migrate.yml","utf8");
  assert.doesNotMatch(workflow,/run:.*\$\{\{|\|\| true|hostname\.replace|secrets\.DATABASE_URL/);
  assert.match(workflow,/environment: \$\{\{ needs\.validate\.outputs\.target \}\}/);
  assert.match(workflow,/run: npm ci --ignore-scripts/);
  assert.equal((workflow.match(/secrets\.DIRECT_URL/g) ?? []).length,1);
});
test("credential-bearing runner fails before connecting and suppresses malformed secrets", () => {
  const child = spawnSync(process.execPath,["--import","tsx","scripts/migration-runner.mts"],{encoding:"utf8",env:{...process.env,...dispatch,...connection,DIRECT_URL:"private-synthetic-malformed-secret"}});
  assert.equal(child.status,1);
  assert.match(child.stderr,/valid PostgreSQL URI/);
  assert.doesNotMatch(child.stdout+child.stderr,/private-synthetic-malformed-secret|Validated staging database|Schema agreement|Apply committed/);
});
