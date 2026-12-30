// Day 117: kill only the disposable writer we spawned, never an existing PID.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { recoverAnchoredLookup, hashLookupSnapshot } from "../dist/runtime/sqlite-anchored-evidence-reader.js";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createSignedLookupAuthority } from "../dist/runtime/signed-lookup-authority.js";
import { createDurableSignedLookupRecovery, lookupWatermark } from "../dist/runtime/durable-lookup-authority.js";
import { createExternalRootLookupRecovery } from "../dist/runtime/external-root-lookup-authority.js";
import { SQLiteRecoveryWriterTrustWatermarkStore } from "../dist/runtime/recovery-writer-sqlite-trust-watermark-store.js";
import { createLabLookupAuthority, recoverWithLookupAuthority } from "../dist/runtime/lookup-authority.js";

import { mkdtemp, rm, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { SQLiteAuditSink, decodeAuditRow } from "../dist/security/sqlite-audit-sink.js";
import { SQLiteBusinessEvidence, verifyStoredLookup } from "../dist/runtime/sqlite-business-evidence.js";
import { policy } from "../dist/demos/lookup-fixture.js";
import { recoverReadonlyLookup, readLookupSnapshot } from "../dist/runtime/sqlite-evidence-reader.js";

const self = fileURLToPath(import.meta.url);
const scopeFor = traceId => ({
  traceId, policyVersion: "fixture-policy-v1",
  resourceVersion: "fixture-course-v1", policy
});

async function writer(path, target) {
  const { FixtureProvider, tool, record } = await import("../dist/demos/lookup-fixture.js");
  const { ProductionAgentRuntime } = await import("../dist/runtime/production-runtime.js");
  const { ToolRegistry } = await import("../dist/tools/registry.js");
  const provider = new FixtureProvider("allowed");
  let calls = 0;
  const barrier = async (point, traceId) => {
    if (point !== target) return;
    assert.ok(traceId);
    assert.equal(calls, 1);
    assert.ok(process.send);
    process.send({ kind: "barrier", point, traceId, calls, modelCalls: provider.requests.length });
    // No graceful close, no continuation: the parent owns termination.
    await new Promise(() => { setInterval(() => {}, 1000); });
  };
  class PausingAudit extends SQLiteAuditSink {
    async write(event) {
      assert.equal(event.outcome, "executed");
      await barrier("A", event.traceId);
      await super.write(event);
      await barrier("B", event.traceId);
    }
  }
  const audit = new PausingAudit(path);
  const evidence = new SQLiteBusinessEvidence(path);
  const registry = new ToolRegistry();
  registry.register({
    name: tool, description: "Synthetic course lookup",
    inputSchema: { type: "object", properties: { keyword: { type: "string" } }, required: ["keyword"] }
  }, async args => {
    assert.equal(args.keyword, policy.keyword);
    calls++;
    return { ...record };
  });
  const runtime = new ProductionAgentRuntime(provider, registry, {
    runtimeConfig: {
      environment: "test",
      llm: { provider: "mock", model: "mock-model", timeoutMs: 1000, maxRetries: 1 },
      agent: { maxSteps: 4, maxModelCalls: 6, maxTokens: 50000, maxCostUsd: 1 }
    },
    permissionRules: [{ toolName: tool, riskLevel: "low", sideEffect: "none", enabled: true, requiresApproval: false }],
    auditSink: audit
  });
  const run = await runtime.runStructured(policy.goal);
  assert.equal(run.status, "completed");
  const traceId = run.result.trace.traceId;
  const events = await audit.listByTrace(traceId);
  assert.equal(events.length, 1);
  assert.equal(provider.requests.length, 2);
  await barrier("C", traceId);
  evidence.save(run, events, scopeFor(traceId));
  await barrier("D", traceId);
  throw new Error("writer escaped crash barrier");
}

function counts(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      audit: Number(db.prepare("SELECT count(*) AS n FROM agent_audit_events").get().n),
      evidence: Number(db.prepare("SELECT count(*) AS n FROM lookup_evidence").get().n)
    };
  } finally { db.close(); }
}


// Compare logical contents, not just counts. SQLite metadata/WAL bytes may differ.
function snapshot(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      audit: db.prepare("SELECT seq,event_id,trace_id,payload FROM agent_audit_events ORDER BY seq").all(),
      evidence: db.prepare("SELECT trace_id,payload FROM lookup_evidence ORDER BY trace_id").all()
    };
  } finally { db.close(); }
}

// Only mutates the disposable D fixture, never a user database.
async function verifyNegativeReplay(path, traceId, recover) {
  const db = new DatabaseSync(path);
  try {
    const original = db.prepare("SELECT payload FROM lookup_evidence WHERE trace_id = ?").get(traceId).payload;
    const event = db.prepare("SELECT seq,event_id,trace_id,payload FROM agent_audit_events WHERE trace_id = ?").get(traceId);
    const update = db.prepare("UPDATE lookup_evidence SET payload = ? WHERE trace_id = ?");
    const variants = [
      ["schema", e => { e.schema = 99; }, "EVIDENCE_MISMATCH"],
      ["policy version", e => { e.scope.policyVersion = "stale"; }, "EVIDENCE_MISMATCH"],
      ["trace", e => { e.scope.traceId = "other-trace"; }, "EVIDENCE_MISMATCH"],
      ["audit ID", e => { e.auditId = "other-audit"; }, "AUDIT_MISSING_OR_MISMATCH"],
      ["answer", e => { e.text = "wrong answer"; }, "ANSWER_MISMATCH"],
      ["source", e => { const o = JSON.parse(e.messages[1].content); o.result.sourceId = "other-source"; e.messages[1].content = JSON.stringify(o); }, "SOURCE_MISMATCH"],
      ["cache", e => { const o = JSON.parse(e.messages[1].content); o.fromCache = true; e.messages[1].content = JSON.stringify(o); }, "FRESH_EXECUTION_UNPROVEN"]
    ];
    async function check(label, reason) {
      const before = snapshot(path);
      const first = await recover("confirmed_read_only");
      const second = await recover("confirmed_read_only");
      assert.deepEqual(first, second, label + ": unstable replay");
      assert.equal(first.report.decision, "NOT_ACCEPTED", label);
      assert.equal(first.report.reason, reason, label);
      assert.equal(first.report.traceId, traceId, label);
      assert.deepEqual(snapshot(path), before, label + ": recovery changed rows");
    }
    for (const [label, mutate, reason] of variants) {
      const e = JSON.parse(original);
      mutate(e);
      update.run(JSON.stringify(e), traceId);
      await check(label, reason);
      update.run(original, traceId);
    }
    update.run("{", traceId);
    await check("malformed JSON", "EVIDENCE_UNREADABLE");
    update.run(original, traceId);
    db.prepare("DELETE FROM agent_audit_events WHERE event_id = ?").run(event.event_id);
    await check("missing audit", "AUDIT_MISSING_OR_MISMATCH");
    db.prepare("INSERT INTO agent_audit_events(seq,event_id,trace_id,payload) VALUES (?,?,?,?)")
      .run(event.seq, event.event_id, event.trace_id, event.payload);
    const before = snapshot(path);
    const restored = await recover("confirmed_read_only");
    assert.equal(restored.report.decision, "ACCEPTED");
    assert.equal(restored.report.reason, "FRESH_LOOKUP_VERIFIED");
    assert.deepEqual(snapshot(path), before);
    console.log("Day 117 negative replay: nine cases, restored positive control passed.");
  } finally { db.close(); }
}

async function recovery(path, traceId, knowledge) {
  const before = counts(path);
  const rowsBefore = snapshot(path);
  const report = await recoverReadonlyLookup(path, scopeFor(traceId), knowledge);
  const after = counts(path);
  assert.deepEqual(after, before, "recovery changed row counts");
  assert.deepEqual(snapshot(path), rowsBefore, "recovery changed logical row contents");
  await new Promise((ok, fail) => process.send({ kind: "report", report, before, after },
    error => error ? fail(error) : ok()));
  process.disconnect();
}

function child(args, crashPoint) {
  return new Promise((resolveResult, reject) => {
    const worker = fork(self, args, { execArgv: [], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    let message, failure;
    const deadline = setTimeout(() => {
      failure = new Error("child timeout: " + args[0]);
      worker.kill("SIGKILL");
    }, 15000);
    worker.on("error", error => { failure = error; });
    worker.on("message", value => {
      if (message || (crashPoint ? value?.kind !== "barrier" || value.point !== crashPoint : value?.kind !== "report")) {
        failure = new Error("unexpected IPC message");
        worker.kill("SIGKILL");
        return;
      }
      message = value;
      if (crashPoint && !worker.kill("SIGKILL")) failure = new Error("failed to signal writer");
    });
    worker.once("close", (code, signal) => {
      clearTimeout(deadline);
      if (failure) return reject(failure);
      if (!message || (crashPoint ? code !== null || signal !== "SIGKILL" : code !== 0 || signal !== null))
        return reject(new Error("unexpected child exit: " + JSON.stringify({ code, signal, message })));
      resolveResult(message);
    });
  });
}

// Day 118: use only the disposable D fixture. Interleave real SQLite connections
// synchronously at the second SELECT, not via timing or a production callback.
async function verifySnapshotBoundary(path, traceId) {
  const writer = new DatabaseSync(path);
  const reader = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(writer.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    const before = snapshot(path);
    const schema = () => writer.prepare("SELECT name,sql FROM sqlite_schema ORDER BY name").all();
    const oldSchema = schema();
    for (const sql of [
      "INSERT INTO lookup_evidence(trace_id,payload) VALUES ('day118-probe','{}')",
      "UPDATE lookup_evidence SET payload = '{}'",
      "DELETE FROM agent_audit_events",
      "CREATE TABLE day118_probe(n INTEGER)"
    ]) {
      assert.throws(() => reader.exec(sql), /readonly|read-only/i, sql);
    }
    assert.deepEqual(snapshot(path), before);
    assert.deepEqual(schema(), oldSchema);
    const baseline = readLookupSnapshot(reader, traceId);
    assert.ok(baseline.projection);
    assert.equal(baseline.audit.length, 1);
    const oldProjection = baseline.projection.payload;
    const oldAudit = baseline.audit[0];
    const nextProjection = JSON.parse(oldProjection);
    const nextAudit = JSON.parse(oldAudit.payload);
    nextAudit.id += "-day118";
    nextProjection.auditId = nextAudit.id;
    nextProjection.text = "deliberately invalid fixture answer";
    const updateProjection = writer.prepare("UPDATE lookup_evidence SET payload=? WHERE trace_id=?");
    const updateAudit = writer.prepare("UPDATE agent_audit_events SET event_id=?,payload=? WHERE trace_id=?");
    function replace(projection, eventId, payload) {
      writer.exec("BEGIN IMMEDIATE");
      try {
        assert.equal(Number(updateProjection.run(projection, traceId).changes), 1);
        assert.equal(Number(updateAudit.run(eventId, payload, traceId).changes), 1);
        writer.exec("COMMIT");
      } catch (error) { writer.exec("ROLLBACK"); throw error; }
    }
    let commits = 0;
    let projectionRead = false;
    const interleaved = {
      exec: sql => reader.exec(sql),
      prepare(sql) {
        if (sql.includes("FROM agent_audit_events")) {
          assert.equal(projectionRead, true, "projection must be read before writer commits");
          assert.equal(commits++, 0);
          replace(JSON.stringify(nextProjection), nextAudit.id, JSON.stringify(nextAudit));
        }
        const stmt = reader.prepare(sql);
        if (sql.includes("FROM lookup_evidence")) return {
          get(...args) {
            const result = stmt.get(...args);
            projectionRead = true;
            return result;
          }
        };
        return stmt;
      }
    };
    try {
      const pinned = readLookupSnapshot(interleaved, traceId);
      assert.equal(commits, 1);
      assert.deepEqual(pinned, baseline, "reader mixed snapshot versions");
      const scope = scopeFor(traceId);
      const oldReport = await verifyStoredLookup(scope, "confirmed_read_only",
        () => pinned.projection, () => pinned.audit.map(decodeAuditRow));
      assert.equal(oldReport.reason, "FRESH_LOOKUP_VERIFIED");
      const fresh = readLookupSnapshot(reader, traceId);
      assert.equal(fresh.projection.payload, JSON.stringify(nextProjection));
      assert.equal(fresh.audit[0].event_id, nextAudit.id);
      const newReport = await recoverReadonlyLookup(path, scope, "confirmed_read_only");
      assert.equal(newReport.decision, "NOT_ACCEPTED");
      assert.equal(newReport.reason, "ANSWER_MISMATCH");
    } finally {
      if (commits) replace(oldProjection, oldAudit.event_id, oldAudit.payload);
    }
    assert.deepEqual(snapshot(path), before);
    assert.equal((await recoverReadonlyLookup(path, scopeFor(traceId), "confirmed_read_only")).decision, "ACCEPTED");
    // A failed second SELECT must roll back the transaction on the same reader.
    assert.throws(() => readLookupSnapshot({
      exec: sql => reader.exec(sql),
      prepare(sql) {
        if (sql.includes("FROM agent_audit_events")) throw new Error("fixture read failure");
        return reader.prepare(sql);
      }
    }, traceId), /fixture read failure/);
    assert.deepEqual(readLookupSnapshot(reader, traceId), baseline);
    console.log("Day 118 snapshot: four write denials, pinned and fresh snapshots, rollback and restored control passed.");
  } finally { reader.close(); writer.close(); }
}


// Day 119: a separate test authority pins the untouched D snapshot before any
// adversarial mutations. Never derive the expected digest during recovery.
async function verifyAnchorBoundary(path, traceId) {
  const scope = scopeFor(traceId);
  const db = new DatabaseSync(path, { readOnly: true });
  let captured;
  try { captured = readLookupSnapshot(db, traceId); }
  finally { db.close(); }
  const original = snapshot(path);
  const digest = createHash("sha256").update(JSON.stringify([
    "agent.lookup.snapshot.v1", traceId, captured.projection.payload,
    captured.audit.map(row => [row.event_id, row.trace_id, row.payload])
  ]), "utf8").digest("hex");
  assert.equal(hashLookupSnapshot(traceId, captured), digest);
  const now = 1800000000000;
  const head = Object.freeze({
    purpose: "synthetic_lookup_review", traceId,
    policyVersion: scope.policyVersion, resourceVersion: scope.resourceVersion,
    revision: 2, sha256: digest, notBefore: now - 1000, expiresAt: now + 1000
  });
  const candidate = { ...head };
  assert.deepEqual(await recoverAnchoredLookup(path, scope, "confirmed_read_only", candidate, head, now),
    { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId });
  for (const [c, h, clock, expected] of [
    [undefined, head, now, "ANCHOR_MISSING"],
    [candidate, undefined, now, "ANCHOR_MISSING"],
    [{ ...candidate, purpose: "production" }, head, now, "ANCHOR_INVALID"],
    [{ ...candidate, revision: 1 }, head, now, "ANCHOR_REVISION_MISMATCH"],
    [{ ...candidate, revision: 3 }, head, now, "ANCHOR_REVISION_MISMATCH"],
    [{ ...candidate, policyVersion: "other" }, head, now, "ANCHOR_SCOPE_MISMATCH"],
    [{ ...candidate, sha256: "0".repeat(64) }, head, now, "ANCHOR_PIN_MISMATCH"],
    [{ ...candidate, expiresAt: now + 2000 }, head, now, "ANCHOR_PIN_MISMATCH"],
    [candidate, head, head.expiresAt, "ANCHOR_OUTSIDE_VALIDITY"],
    [candidate, head, head.notBefore - 1, "ANCHOR_OUTSIDE_VALIDITY"]
  ]) {
    assert.deepEqual(await recoverAnchoredLookup(path, scope, "confirmed_read_only", c, h, clock),
      { decision: "NOT_ACCEPTED", reason: expected, traceId });
  }
  assert.deepEqual(await recoverAnchoredLookup(path + ".absent", scope, "unknown", undefined, undefined, now),
    { decision: "NOT_ACCEPTED", reason: "EFFECT_UNKNOWN", traceId });
  assert.equal(existsSync(path + ".absent"), false);
  assert.deepEqual(await recoverAnchoredLookup(path + ".absent", scope, "confirmed_read_only", candidate, head, now),
    { decision: "NOT_ACCEPTED", reason: "EVIDENCE_UNREADABLE", traceId });
  assert.equal(existsSync(path + ".absent"), false);
  assert.deepEqual(snapshot(path), original);
  console.log("Day 119 anchor: positive, metadata/validity, UNKNOWN, absent DB and unchanged rows passed.");

  // Day 121 noon: independently provisioned fixture and a bounded authority port.
  const authority = createLabLookupAuthority(head);
  let calls = 0;
  const observedAuthority = { async getHead(request, signal) {
    calls++;
    assert.deepEqual(request, {
      purpose: "synthetic_lookup_review", traceId,
      policyVersion: scope.policyVersion, resourceVersion: scope.resourceVersion
    });
    assert.equal(Object.isFrozen(request), true);
    return authority.getHead(request, signal);
  }};
  const runAuthority = (dbPath, adapter, knowledge = "confirmed_read_only", c = candidate, clock = () => now) =>
    recoverWithLookupAuthority(dbPath, scope, knowledge, c, adapter, 1000, clock);
  assert.deepEqual(await runAuthority(path, observedAuthority),
    { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId });
  assert.equal(calls, 1);
  const absent = path + ".authority-absent";
  for (const [adapter, knowledge, c, clock, reason] of [
    [observedAuthority, "unknown", candidate, () => now, "EFFECT_UNKNOWN"],
    [undefined, "confirmed_read_only", candidate, () => now, "AUTHORITY_MISSING"],
    [{ async getHead() { throw Error("fixture offline"); } }, "confirmed_read_only", candidate, () => now, "AUTHORITY_UNAVAILABLE"],
    [{ async getHead() { return undefined; } }, "confirmed_read_only", candidate, () => now, "AUTHORITY_HEAD_INVALID"],
    [{ async getHead() { return { ...head, sha256: "bad" }; } }, "confirmed_read_only", candidate, () => now, "AUTHORITY_HEAD_INVALID"],
    [{ async getHead() { return { ...head, traceId: "other" }; } }, "confirmed_read_only", candidate, () => now, "ANCHOR_SCOPE_MISMATCH"],
    [authority, "confirmed_read_only", { ...candidate, revision: 1 }, () => now, "ANCHOR_REVISION_MISMATCH"],
    [authority, "confirmed_read_only", candidate, () => head.expiresAt, "ANCHOR_OUTSIDE_VALIDITY"]
  ]) {
    assert.deepEqual(await runAuthority(absent, adapter, knowledge, c, clock),
      { decision: "NOT_ACCEPTED", reason, traceId });
    assert.equal(existsSync(absent), false);
  }
  assert.equal(calls, 1, "UNKNOWN called authority");
  assert.deepEqual(snapshot(path), original);
  console.log("Day 121 authority port: positive, eight negative cases and unchanged rows passed.");

  // Day 121 evening: observe actual SQL entry, not only missing-file side effects.
  // The prototype spy is confined to this sequential disposable fixture.
  const originalExec = DatabaseSync.prototype.exec;
  const originalPrepare = DatabaseSync.prototype.prepare;
  let sqlCalls = 0;
  DatabaseSync.prototype.exec = function (...args) {
    sqlCalls++;
    return originalExec.apply(this, args);
  };
  DatabaseSync.prototype.prepare = function (...args) {
    sqlCalls++;
    return originalPrepare.apply(this, args);
  };
  try {
    const hold = reason => ({ decision: "NOT_ACCEPTED", reason, traceId });
    const accepted = { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId };
    // Positive control proves that the spy observes the shared reader.
    assert.deepEqual(await runAuthority(path, authority), accepted);
    assert.ok(sqlCalls > 0);
    sqlCalls = 0;
    for (const [adapter, knowledge, c, clock, reason] of [
      [observedAuthority, "unknown", candidate, () => now, "EFFECT_UNKNOWN"],
      [undefined, "confirmed_read_only", candidate, () => now, "AUTHORITY_MISSING"],
      [{ async getHead() { throw Error("offline"); } }, "confirmed_read_only", candidate, () => now, "AUTHORITY_UNAVAILABLE"],
      [{ async getHead() { return {}; } }, "confirmed_read_only", candidate, () => now, "AUTHORITY_HEAD_INVALID"],
      [{ async getHead() { return { ...head, resourceVersion: "other" }; } }, "confirmed_read_only", candidate, () => now, "ANCHOR_SCOPE_MISMATCH"],
      [authority, "confirmed_read_only", { ...candidate, revision: 1 }, () => now, "ANCHOR_REVISION_MISMATCH"],
      [authority, "confirmed_read_only", candidate, () => head.expiresAt, "ANCHOR_OUTSIDE_VALIDITY"],
      [authority, "confirmed_read_only", candidate, () => NaN, "AUTHORITY_HEAD_INVALID"],
      [authority, "confirmed_read_only", candidate, () => { throw Error("clock"); }, "AUTHORITY_HEAD_INVALID"]
    ]) {
      assert.deepEqual(await runAuthority(path, adapter, knowledge, c, clock), hold(reason));
      assert.equal(sqlCalls, 0);
    }
    assert.deepEqual(await recoverWithLookupAuthority(path, scope, "confirmed_read_only",
      candidate, authority, 0, () => now), hold("AUTHORITY_DEADLINE_INVALID"));
    assert.equal(sqlCalls, 0);
    assert.equal(calls, 1);

    // Control the settlement order: the adapter ignores abort until the
    // caller has returned TIMEOUT; then resolve OR reject the same promise.
    for (const late of ["resolve", "reject"]) {
      let settle, rejectLate, signalSeen, requested = 0, aborts = 0, clocks = 0;
      const pending = new Promise((resolve, reject) => { settle = resolve; rejectLate = reject; });
      const mutableScope = { ...scope, policy: { ...scope.policy } };
      const slow = { getHead(request, signal) {
        requested++;
        signalSeen = signal;
        signal.addEventListener("abort", () => { aborts++; }, { once: true });
        mutableScope.traceId = "changed-during-wait";
        return pending;
      }};
      let watchdog;
      try {
        const result = await Promise.race([
          recoverWithLookupAuthority(path, mutableScope, "confirmed_read_only",
            candidate, slow, 25, () => { clocks++; return now; }),
          new Promise((_, reject) => {
            watchdog = setTimeout(() => reject(Error("authority deadline watchdog")), 2000);
          })
        ]);
        assert.deepEqual(result, hold("AUTHORITY_TIMEOUT"));
        assert.equal(signalSeen.aborted, true);
        assert.equal(aborts, 1);
        assert.equal(requested, 1);
        assert.equal(clocks, 0);
        assert.equal(sqlCalls, 0);
        if (late === "resolve") settle({ ...head });
        else rejectLate(Error("late rejection"));
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(result, hold("AUTHORITY_TIMEOUT"));
        assert.equal(requested, 1);
        assert.equal(clocks, 0);
        assert.equal(sqlCalls, 0);
      } finally {
        clearTimeout(watchdog);
        settle(head);
      }
    }

    // Mutation during await cannot replace the pinned ordinary data inputs.
    const mutableScope = { ...scope, policy: { ...scope.policy } };
    const mutableCandidate = { ...candidate };
    const changing = { async getHead() {
      mutableScope.traceId = "changed";
      mutableScope.policy.fact = "changed";
      mutableCandidate.sha256 = "0".repeat(64);
      return { ...head };
    }};
    assert.deepEqual(await recoverWithLookupAuthority(path, mutableScope,
      "confirmed_read_only", mutableCandidate, changing, 1000, () => head.notBefore), accepted);
    assert.ok(sqlCalls > 0);
  } finally {
    DatabaseSync.prototype.exec = originalExec;
    DatabaseSync.prototype.prepare = originalPrepare;
  }
  assert.deepEqual(snapshot(path), original);
  console.log("Day 121 evening authority: SQL boundary, timeout/late resolve/reject, pinned inputs and clock checks passed.");

  // Day 122 noon signed adapter: ephemeral lab keys, no remote service.
  const pair = generateKeyPairSync("ed25519");
  const wrongPair = generateKeyPairSync("ed25519");
  const publicKeyPem = pair.publicKey.export({ type: "spki", format: "pem" });
  const spkiSha256 = createHash("sha256")
    .update(pair.publicKey.export({ type: "spki", format: "der" })).digest("hex");
  const observedNonces = new Set();
  const signedConfig = transport => ({
    authorityId: "fixture-authority", keyId: "fixture-key", publicKeyPem,
    spkiSha256, transport, clock: () => now
  });
  const reply = (request, options = {}) => {
    assert.equal(Object.isFrozen(request), true);
    assert.deepEqual(Object.keys(request).sort(), [
      "authorityId", "domain", "keyId", "nonce", "policyVersion", "purpose",
      "resourceVersion", "traceId"
    ]);
    assert.match(request.nonce, /^[a-f0-9]{64}$/);
    assert.equal(observedNonces.has(request.nonce), false);
    observedNonces.add(request.nonce);
    // Independently assemble the documented positional protocol.
    const h = options.head ?? head;
    const payload = [request.domain, request.authorityId, request.keyId, request.nonce,
      h.purpose, h.traceId, h.policyVersion, h.resourceVersion,
      h.revision, h.sha256, h.notBefore, h.expiresAt,
      options.issuedAt ?? now - 100, options.responseExpiresAt ?? now + 100];
    const signatureBase64 = sign(null, new TextEncoder().encode(JSON.stringify(payload)),
      options.key ?? pair.privateKey).toString("base64");
    if (options.tamper) payload[9] = "0".repeat(64);
    return new TextEncoder().encode(JSON.stringify({
      payload, signatureBase64: options.badSignature ? signatureBase64.slice(0, -2) : signatureBase64
    }));
  };
  const signedAdapter = options => createSignedLookupAuthority(signedConfig({
    async fetch(request, signal) {
      signal.throwIfAborted();
      return reply(request, options);
    }
  }));
  assert.throws(() => createSignedLookupAuthority({
    ...signedConfig({ async fetch() { throw Error("must not call"); } }),
    spkiSha256: "0".repeat(64)
  }), /SIGNED_KEY_PIN_MISMATCH/);
  let signedSql = 0;
  DatabaseSync.prototype.exec = function (...args) {
    signedSql++;
    return originalExec.apply(this, args);
  };
  DatabaseSync.prototype.prepare = function (...args) {
    signedSql++;
    return originalPrepare.apply(this, args);
  };
  try {
    assert.deepEqual(await runAuthority(path, signedAdapter({})),
      { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId });
    assert.ok(signedSql > 0);
    signedSql = 0;
    for (const options of [
      { tamper: true },
      { key: wrongPair.privateKey },
      { badSignature: true },
      { responseExpiresAt: now },
      { issuedAt: now + 1, responseExpiresAt: now + 100 }
    ]) {
      assert.deepEqual(await runAuthority(path, signedAdapter(options)),
        { decision: "NOT_ACCEPTED", reason: "AUTHORITY_UNAVAILABLE", traceId });
      assert.equal(signedSql, 0);
    }
    assert.equal(observedNonces.size, 6);

    // Day 122 evening: a genuinely signed response for another request
    // must fail even if the key, scope, digest and validity are correct.
    const accepted = { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId };
    const hold = reason => ({ decision: "NOT_ACCEPTED", reason, traceId });
    let cached, nonce1, nonce2;
    const replay = createSignedLookupAuthority(signedConfig({
      async fetch(request) {
        if (!cached) {
          nonce1 = request.nonce;
          cached = reply(request);
        } else nonce2 = request.nonce;
        return Uint8Array.from(cached);
      }
    }));
    assert.deepEqual(await runAuthority(path, replay), accepted);
    assert.ok(signedSql > 0);
    signedSql = 0;
    assert.deepEqual(await runAuthority(path, replay), hold("AUTHORITY_UNAVAILABLE"));
    assert.notEqual(nonce1, nonce2);
    assert.equal(signedSql, 0);
    for (const patch of [{ traceId: "other-trace" }, { purpose: "other-purpose" },
      { policyVersion: "other-policy" }, { resourceVersion: "other-resource" }]) {
      // Modify BEFORE signing so the signature itself is valid.
      assert.deepEqual(await runAuthority(path, signedAdapter({ head: { ...head, ...patch } })),
        hold("AUTHORITY_UNAVAILABLE"));
      assert.equal(signedSql, 0);
    }
    // Expiry can be crossed after the adapter checks it but before SQL.
    for (const clock of [() => now + 100, () => now - 101]) {
      assert.deepEqual(await runAuthority(path, signedAdapter({}), "confirmed_read_only",
        candidate, clock), hold("AUTHORITY_RESPONSE_OUTSIDE_VALIDITY"));
      assert.equal(signedSql, 0);
    }
    // Control settlement order rather than racing two wall-clock sleeps.
    let settle, savedRequest, signalSeen, calls = 0, clocks = 0, watchdog;
    const pending = new Promise(resolve => { settle = resolve; });
    const late = createSignedLookupAuthority(signedConfig({
      fetch(request, signal) {
        calls++; savedRequest = request; signalSeen = signal;
        return pending;
      }
    }));
    try {
      const result = await Promise.race([
        recoverWithLookupAuthority(path, scope, "confirmed_read_only",
          candidate, late, 25, () => { clocks++; return now; }),
        new Promise((_, reject) => {
          watchdog = setTimeout(() => reject(Error("signed deadline watchdog")), 2000);
        })
      ]);
      assert.deepEqual(result, hold("AUTHORITY_TIMEOUT"));
      assert.equal(signalSeen.aborted, true);
      assert.equal(calls, 1);
      assert.equal(clocks, 0);
      assert.equal(signedSql, 0);
      settle(reply(savedRequest));
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(result, hold("AUTHORITY_TIMEOUT"));
      assert.equal(calls, 1);
      assert.equal(clocks, 0);
      assert.equal(signedSql, 0);
    } finally {
      clearTimeout(watchdog);
      settle(new Uint8Array());
    }
    console.log("Day 122 evening signed adapter: replay, signed wrong scope, handoff interval and late signed reply passed.");
  } finally {
    DatabaseSync.prototype.exec = originalExec;
    DatabaseSync.prototype.prepare = originalPrepare;
  }
  assert.deepEqual(snapshot(path), original);
  console.log("Day 122 noon signed adapter: pinned key, positive, five negative cases, zero SQL and unchanged rows passed.");

  // Simulate two independently pinned revisions on the disposable fixture.
  // Revision 1 is the original captured bytes; revision 2 is a later coherent
  // event update. This is logical snapshot rollback, not a file/WAL restore.
  const previous = Object.freeze({ ...head, revision: 1 });
  const writer = new DatabaseSync(path);
  const oldRow = captured.audit[0];
  const oldPayload = captured.projection.payload;
  const nextEvent = JSON.parse(oldRow.payload);
  nextEvent.timestamp += 1;
  const newerAudit = { ...oldRow, payload: JSON.stringify(nextEvent) };
  const newer = { projection: captured.projection, audit: [newerAudit] };
  const current = Object.freeze({ ...head, sha256: hashLookupSnapshot(traceId, newer) });
  const replace = (projection, row) => {
    writer.exec("BEGIN IMMEDIATE");
    try {
      assert.equal(Number(writer.prepare("UPDATE lookup_evidence SET payload=? WHERE trace_id=?").run(projection, traceId).changes), 1);
      assert.equal(Number(writer.prepare("UPDATE agent_audit_events SET event_id=?,payload=? WHERE trace_id=?").run(row.event_id, row.payload, traceId).changes), 1);
      writer.exec("COMMIT");
    } catch (error) { writer.exec("ROLLBACK"); throw error; }
  };
  const check = async (c, h, expected, knowledge = "confirmed_read_only") => {
    const before = snapshot(path);
    const first = await recoverAnchoredLookup(path, scope, knowledge, c, h, now);
    const second = await recoverAnchoredLookup(path, scope, knowledge, c, h, now);
    assert.deepEqual(first, second);
    assert.deepEqual(first, { decision: expected === "FRESH_LOOKUP_VERIFIED" ? "ACCEPTED" : "NOT_ACCEPTED", reason: expected, traceId });
    assert.deepEqual(snapshot(path), before);
  };
  try {
    // Original bytes really are valid with their original pin.
    await check(previous, previous, "FRESH_LOOKUP_VERIFIED");
    replace(oldPayload, newerAudit);
    assert.equal((await recoverReadonlyLookup(path, scope, "confirmed_read_only")).decision, "ACCEPTED");
    await check(candidate, head, "ANCHOR_DIGEST_MISMATCH");
    // Lab authority explicitly designates the next revision before rollback.
    await check(current, current, "FRESH_LOOKUP_VERIFIED");
    assert.deepEqual(await runAuthority(path, signedAdapter({ head: current }),
      "confirmed_read_only", current),
      { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId });
    const rewritten = { ...nextEvent, id: nextEvent.id + "-day119" };
    const projection = JSON.parse(oldPayload);
    projection.auditId = rewritten.id;
    replace(JSON.stringify(projection), { ...newerAudit, event_id: rewritten.id, payload: JSON.stringify(rewritten) });
    assert.equal((await recoverReadonlyLookup(path, scope, "confirmed_read_only")).decision, "ACCEPTED");
    await check(current, current, "ANCHOR_DIGEST_MISMATCH");
    replace(oldPayload, oldRow);
    assert.equal((await recoverReadonlyLookup(path, scope, "confirmed_read_only")).decision, "ACCEPTED");
    await check(previous, current, "ANCHOR_REVISION_MISMATCH");
    await check(current, current, "ANCHOR_DIGEST_MISMATCH");
    // Explicit limitation: rolling back the trust source as well defeats this lab.
    await check(previous, previous, "FRESH_LOOKUP_VERIFIED");
    // A fresh nonce does not prevent a trusted signer from reissuing old data.
    // This ACCEPTED is a negative security control, not a deployment success.
    assert.deepEqual(await runAuthority(path, signedAdapter({ head: previous }),
      "confirmed_read_only", previous),
      { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId });
    console.log("Day 122 evening: fresh signature on rolled-back revision accepted (known limitation).");
    // Day 123 noon: separate durable lab trust file, explicitly provisioned.
    // The old entry's ACCEPTED above remains a deliberate negative control.
    const trust = new SQLiteRecoveryWriterTrustWatermarkStore(path + ".trust.db");
    const configFor = options => signedConfig({
      async fetch(request, signal) {
        signal.throwIfAborted();
        return reply(request, options);
      }
    });
    const recoverDurable = (c, options) =>
      createDurableSignedLookupRecovery(configFor(options), trust)(
        path, scope, "confirmed_read_only", c, 1000);
    const denied = reason => ({ decision: "NOT_ACCEPTED", reason, traceId });
    const allowed = { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId };
    const pin1 = lookupWatermark("fixture-authority", previous);
    const pin2 = lookupWatermark("fixture-authority", current);
    try {
      assert.equal(pin1.deploymentId, pin2.deploymentId);
      assert.notEqual(pin1.policySha256, pin2.policySha256);
      assert.deepEqual(await recoverDurable(previous, { head: previous }), denied("WATERMARK_MISSING"));
      assert.equal(await trust.load(pin1.deploymentId), null);
      // Explicit operator fixture, not derived from a received response.
      assert.equal(trust.provisionTrustedAnchor(pin1), true);
      assert.deepEqual(await recoverDurable(previous, { head: previous }), allowed);
      assert.deepEqual(await recoverDurable(current, { head: current, tamper: true }), denied("AUTHORITY_UNAVAILABLE"));
      assert.deepEqual(await trust.load(pin1.deploymentId), pin1);
      // Observe valid revision 2 even though the business DB is still at 1.
      assert.deepEqual(await recoverDurable(current, { head: current }), denied("ANCHOR_DIGEST_MISMATCH"));
      assert.deepEqual(await trust.load(pin2.deploymentId), pin2);
      assert.deepEqual(await recoverDurable(previous, { head: previous }), denied("WATERMARK_ROLLBACK"));
      const conflict = { ...current, expiresAt: current.expiresAt + 1 };
      assert.deepEqual(await recoverDurable(conflict, { head: conflict }), denied("WATERMARK_CONFLICT"));
      assert.deepEqual(await trust.load(pin2.deploymentId), pin2);
      replace(oldPayload, newerAudit);
      assert.deepEqual(await recoverDurable(current, { head: current }), allowed);
      assert.deepEqual(await trust.load(pin2.deploymentId), pin2);
    } finally { trust.close(); }
    console.log("Day 123 noon durable watermark: missing, explicit pin, tamper, advance despite business failure, rollback, conflict and match passed.");

    // Day 123 evening: observe SQL separately for each disposable database.
    const trustPath = path + ".trust.db";
    const racePath = path + ".trust-race.db";
    const backupPath = racePath + ".closed-backup";
    const sqlByPath = new Map();
    const countSql = db => {
      const location = db.location("main");
      sqlByPath.set(location, (sqlByPath.get(location) ?? 0) + 1);
    };
    const sqlAt = file => sqlByPath.get(resolve(file)) ?? 0;
    const probe = async fn => {
      sqlByPath.clear();
      DatabaseSync.prototype.exec = function (...args) {
        countSql(this);
        return originalExec.apply(this, args);
      };
      DatabaseSync.prototype.prepare = function (...args) {
        countSql(this);
        return originalPrepare.apply(this, args);
      };
      try { return await fn(); }
      finally {
        DatabaseSync.prototype.exec = originalExec;
        DatabaseSync.prototype.prepare = originalPrepare;
      }
    };
    const invoke = (store, c, options, timeout = 1000) =>
      createDurableSignedLookupRecovery(configFor(options), store)(
        path, scope, "confirmed_read_only", c, timeout);
    const reopened = new SQLiteRecoveryWriterTrustWatermarkStore(trustPath);
    try {
      assert.deepEqual(await reopened.load(pin2.deploymentId), pin2);
      // Positive control: both actual connections execute SQL.
      assert.deepEqual(await probe(() => invoke(reopened, current, { head: current })), allowed);
      assert.ok(sqlAt(trustPath) > 0);
      assert.ok(sqlAt(path) > 0);
      replace(oldPayload, oldRow);
      assert.deepEqual(await probe(() => invoke(reopened, previous, { head: previous })),
        denied("WATERMARK_ROLLBACK"));
      assert.ok(sqlAt(trustPath) > 0);
      assert.equal(sqlAt(path), 0);
      const changed = { ...current, expiresAt: current.expiresAt + 1 };
      assert.deepEqual(await probe(() => invoke(reopened, changed, { head: changed })),
        denied("WATERMARK_CONFLICT"));
      assert.ok(sqlAt(trustPath) > 0);
      assert.equal(sqlAt(path), 0);
      assert.deepEqual(await reopened.load(pin2.deploymentId), pin2);
    } finally { reopened.close(); }
    // A closed store is an unavailable trust source, not a fallback.
    assert.deepEqual(await probe(() => invoke(reopened, previous, { head: previous })),
      denied("WATERMARK_UNAVAILABLE"));
    assert.equal(sqlAt(path), 0);

    // Explicit clean-close snapshot of the isolated trust file at revision 1.
    const seed = new SQLiteRecoveryWriterTrustWatermarkStore(racePath);
    try { assert.equal(seed.provisionTrustedAnchor(pin1), true); }
    finally { seed.close(); }
    assert.equal(existsSync(racePath + "-wal"), false);
    assert.equal(existsSync(racePath + "-journal"), false);
    await copyFile(racePath, backupPath);
    const a = new SQLiteRecoveryWriterTrustWatermarkStore(racePath);
    const b = new SQLiteRecoveryWriterTrustWatermarkStore(racePath);
    const higher = lookupWatermark("fixture-authority", { ...current, revision: 3 });
    let casAttempts = 0;
    try {
      // Deterministic stale-read schedule, two real connections. A sees 1;
      // B commits 3 before A attempts to advance to 2. No sleeps.
      const interleaved = {
        async load(id) {
          const stale = await a.load(id);
          assert.deepEqual(stale, pin1);
          assert.equal(await b.compareAndSwap(pin1, higher), "advanced");
          return stale;
        },
        async compareAndSwap(expected, next) {
          casAttempts++;
          assert.deepEqual(expected, pin1);
          assert.deepEqual(next, pin2);
          return a.compareAndSwap(expected, next);
        }
      };
      assert.deepEqual(await probe(() => invoke(interleaved, current, { head: current })),
        denied("WATERMARK_CAS_CONFLICT"));
      assert.equal(casAttempts, 1);
      assert.ok(sqlAt(racePath) > 0);
      assert.equal(sqlAt(path), 0);
      assert.deepEqual(await a.load(pin1.deploymentId), higher);
      assert.deepEqual(await b.load(pin1.deploymentId), higher);

      // Correctly signed but late network reply cannot touch either database.
      let settle, seenSignal, requests = 0;
      const lateConfig = signedConfig({
        fetch(request, signal) {
          requests++;
          seenSignal = signal;
          const bytes = reply(request, { head: { ...current, revision: 4 } });
          return new Promise(resolve => { settle = () => resolve(bytes); });
        }
      });
      await probe(async () => {
        const result = await createDurableSignedLookupRecovery(lateConfig, a)(
          path, scope, "confirmed_read_only", { ...current, revision: 4 }, 25);
        assert.deepEqual(result, denied("AUTHORITY_TIMEOUT"));
        assert.equal(requests, 1);
        assert.equal(seenSignal.aborted, true);
        settle();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(result, denied("AUTHORITY_TIMEOUT"));
        assert.equal(requests, 1);
        assert.equal(sqlAt(racePath), 0);
        assert.equal(sqlAt(path), 0);
      });
      assert.deepEqual(await a.load(pin1.deploymentId), higher);
      // Old business rows and a fresh old signature still fail with intact trust.
      assert.deepEqual(await probe(() => invoke(a, previous, { head: previous })),
        denied("WATERMARK_ROLLBACK"));
      assert.equal(sqlAt(path), 0);
    } finally { a.close(); b.close(); }

    // Negative security control: restore the CLOSED disposable trust file too.
    // This is deliberately NOT a deployment success or an OS power-loss test.
    assert.equal(existsSync(racePath + "-wal"), false);
    assert.equal(existsSync(racePath + "-journal"), false);
    await copyFile(backupPath, racePath);
    const rolledBack = new SQLiteRecoveryWriterTrustWatermarkStore(racePath);
    try {
      assert.deepEqual(await rolledBack.load(pin1.deploymentId), pin1);
      assert.deepEqual(await probe(() => invoke(rolledBack, previous, { head: previous })), allowed);
      assert.ok(sqlAt(racePath) > 0);
      assert.ok(sqlAt(path) > 0);
    } finally { rolledBack.close(); }
    console.log("Day 123 evening: reopen, separate SQL probes, closed store, competing CAS, late reply and dual rollback control passed.");
    // Day 124 noon: an independently keyed, in-memory root fixture.
    // This survives the local fixture rollback only, not a root process restart.
    const rootKeys = generateKeyPairSync("ed25519");
    const wrongRootKeys = generateKeyPairSync("ed25519");
    const rootPem = rootKeys.publicKey.export({type:"spki",format:"pem"});
    const rootFingerprint = createHash("sha256").update(
      rootKeys.publicKey.export({type:"spki",format:"der"})).digest("hex");
    let rootState = pin2; // independent explicit fixture provision
    let rootCalls = 0;
    const rootNonces = new Set();
    const rootConfig = mode => ({
      rootId:"fixture-independent-root", keyId:"root-key-1",
      publicKeyPem:rootPem, spkiSha256:rootFingerprint, clock:()=>now,
      transport:{async fetch(request, signal) {
        signal.throwIfAborted();
        rootCalls++;
        assert.match(request.nonce,/^[a-f0-9]{64}$/);
        assert.ok(!rootNonces.has(request.nonce));
        rootNonces.add(request.nonce);
        if(mode==="offline") throw Error("fixture unavailable");
        const next = {deploymentId:request.deploymentId,revision:request.revision,
          policySha256:request.policySha256};
        // One synchronous compare-and-observe in this single-process fixture.
        let decision;
        if(!rootState || rootState.deploymentId!==next.deploymentId) decision="MISSING";
        else if(next.revision<rootState.revision) decision="ROLLBACK";
        else if(next.revision===rootState.revision)
          decision=next.policySha256===rootState.policySha256?"MATCH":"CONFLICT";
        else {rootState=Object.freeze(next);decision="ADVANCED";}
        const payload=["agent.lookup.root.observation.v1",request.rootId,request.keyId,
          mode==="nonce"?"0".repeat(64):request.nonce,request.deploymentId,request.revision,
          request.policySha256,decision,now-100,now+100];
        const signatureBase64=sign(null,Buffer.from(JSON.stringify(payload)),
          mode==="wrongKey"?wrongRootKeys.privateKey:rootKeys.privateKey).toString("base64");
        if(mode==="tamper") payload[7]="ADVANCED";
        return Buffer.from(JSON.stringify({payload,signatureBase64}));
      }}
    });
    const external = (h,mode) => createExternalRootLookupRecovery(
      configFor({head:h}),rootConfig(mode),1000)(
        path,scope,"confirmed_read_only",h,1000);
    assert.deepEqual(await probe(()=>external(previous)),denied("ROOT_ROLLBACK"));
    assert.equal(sqlAt(path),0);
    assert.equal(sqlAt(racePath),0);
    assert.equal(sqlAt(trustPath),0);
    for(const mode of ["offline","nonce","wrongKey","tamper"]) {
      assert.deepEqual(await probe(()=>external(previous,mode)),denied("ROOT_UNAVAILABLE"));
      assert.equal(sqlAt(path),0);
    }
    const rootConflict={...current,expiresAt:current.expiresAt+1};
    assert.deepEqual(await probe(()=>external(rootConflict)),denied("ROOT_CONFLICT"));
    assert.equal(sqlAt(path),0);
    rootState=null;
    assert.deepEqual(await probe(()=>external(previous)),denied("ROOT_MISSING"));
    assert.equal(sqlAt(path),0);
    assert.equal(rootState,null);
    rootState=pin2;
    replace(oldPayload,newerAudit);
    assert.deepEqual(await probe(()=>external(current)),allowed);
    assert.ok(sqlAt(path)>0);
    assert.equal(sqlAt(racePath),0);
    assert.equal(sqlAt(trustPath),0);
    const nextRootHead={...current,revision:3};
    replace(oldPayload,oldRow);
    assert.deepEqual(await probe(()=>external(nextRootHead)),denied("ANCHOR_DIGEST_MISMATCH"));
    assert.deepEqual(rootState,lookupWatermark("fixture-authority",nextRootHead));
    assert.equal(rootCalls,9);
    console.log("Day 124 noon: signed root rollback, unavailable, binding, signature, conflict, missing, match and advance passed.");

    // Day 124 evening: genuine signed root replay, final validity and
    // ambiguous remote commit. All local files are disposable fixtures.
    const runRoot = (h, cfg, deadline = 1000) =>
      createExternalRootLookupRecovery(configFor({head:h}),cfg,deadline)(
        path,scope,"confirmed_read_only",h,1000);
    rootState=pin2;
    replace(oldPayload,newerAudit);
    const replayConfig=rootConfig();
    const replayFetch=replayConfig.transport.fetch;
    let cachedRoot, replayNonce;
    replayConfig.transport={async fetch(request,signal) {
      if(!cachedRoot) {
        replayNonce=request.nonce;
        cachedRoot=await replayFetch(request,signal);
      } else assert.notEqual(request.nonce,replayNonce);
      return Uint8Array.from(cachedRoot);
    }};
    assert.deepEqual(await probe(()=>runRoot(current,replayConfig)),allowed);
    assert.ok(sqlAt(path)>0);
    assert.deepEqual(await probe(()=>runRoot(current,replayConfig)),denied("ROOT_UNAVAILABLE"));
    assert.equal(sqlAt(path),0);

    // Adapter clock is valid; root receipt becomes invalid at final read.
    for(const finalNow of [now+100,now-101,NaN]) {
      let reads=0;
      const cfg={...rootConfig(),clock:()=>++reads===1?now:finalNow};
      assert.deepEqual(await probe(()=>runRoot(current,cfg)),denied("ROOT_RESPONSE_OUTSIDE_VALIDITY"));
      assert.equal(reads,2);
      assert.equal(sqlAt(path),0);
      assert.deepEqual(rootState,pin2);
    }
    let throwingReads=0;
    const throwing={...rootConfig(),clock:()=>{
      if(++throwingReads===1)return now;
      throw Error("clock unavailable");
    }};
    assert.deepEqual(await probe(()=>runRoot(current,throwing)),denied("ROOT_UNAVAILABLE"));
    assert.equal(throwingReads,2);
    assert.equal(sqlAt(path),0);
    // Inclusive issuedAt, exclusive expiresAt.
    let boundaryReads=0;
    const boundary={...rootConfig(),clock:()=>++boundaryReads===1?now:now-100};
    assert.deepEqual(await probe(()=>runRoot(current,boundary)),allowed);
    assert.ok(sqlAt(path)>0);

    const lateHead={...current,revision:4};
    const latePin=lookupWatermark("fixture-authority",lateHead);
    const lateRoot=rootConfig();
    const remoteFetch=lateRoot.transport.fetch;
    let releaseRemote, lateSignal, lateCalls=0;
    lateRoot.transport={fetch(request,signal) {
      lateCalls++;
      lateSignal=signal;
      // Deliberately simulate a server that does not receive cancellation.
      return new Promise((resolve,reject)=>{
        releaseRemote=async()=>{
          try {resolve(await remoteFetch(request,new AbortController().signal));}
          catch(e){reject(e);}
        };
      });
    }};
    await probe(async()=>{
      const result=await runRoot(lateHead,lateRoot,25);
      assert.deepEqual(result,denied("ROOT_TIMEOUT"));
      assert.equal(lateSignal.aborted,true);
      assert.equal(lateCalls,1);
      assert.deepEqual(rootState,pin2);
      await releaseRemote();
      await new Promise(resolve=>setImmediate(resolve));
      assert.deepEqual(rootState,latePin);
      assert.deepEqual(result,denied("ROOT_TIMEOUT"));
      assert.equal(lateCalls,1);
      assert.equal(sqlAt(path),0);
      assert.equal(sqlAt(racePath),0);
      assert.equal(sqlAt(trustPath),0);
    });
    assert.deepEqual(await probe(()=>external(current)),denied("ROOT_ROLLBACK"));
    assert.equal(sqlAt(path),0);
    // A fresh observation of revision 4 matches the already committed root.
    assert.deepEqual(await probe(()=>external(lateHead)),allowed);
    assert.ok(sqlAt(path)>0);
    assert.deepEqual(rootState,latePin);

    // Negative security control: the independent root itself is rolled back.
    rootState=pin1;
    replace(oldPayload,oldRow);
    assert.deepEqual(await probe(()=>external(previous)),allowed);
    assert.ok(sqlAt(path)>0);
    assert.equal(sqlAt(racePath),0);
    assert.equal(sqlAt(trustPath),0);
    console.log("Day 124 evening: root replay, final validity, late commit, fresh observation and root rollback control passed.");

    // Day 125 noon: authenticated client transport, exact permits and atomic
    // single-isolate admission. This fixture is not deployed or durable.
    const {createRootAdmissionLab,createSignedRootIngressTransport,signRootIngress} =
      await import("../dist/runtime/root-ingress.js");
    const clientKeys=generateKeyPairSync("ed25519");
    const signClient=bytes=>sign(null,bytes,clientKeys.privateKey).toString("base64");
    const signRoot=bytes=>sign(null,bytes,rootKeys.privateKey).toString("base64");
    const admission=createRootAdmissionLab({
      rootId:"fixture-independent-root",rootKeyId:"root-key-1",clock:()=>now,
      signReceipt:signRoot,clients:[{clientId:"fixture-client",clientKeyId:"client-key-1",
        publicKeyPem:clientKeys.publicKey.export({type:"spki",format:"pem"}),scopes:[pin1.deploymentId]}],
      seeds:[pin1],permits:[pin1,pin2]
    });
    const liveSignal=new AbortController().signal;
    const makeRequest=(pin,n)=>({...pin,domain:"agent.lookup.root.observation.v1",
      rootId:"fixture-independent-root",keyId:"root-key-1",nonce:n.toString(16).padStart(64,"0")});
    const wire=(pin,n,signer=signClient,client="fixture-client",start=now-1,end=now+100)=>
      signRootIngress(makeRequest(pin,n),client,"client-key-1",start,end,signer);
    const admit=bytes=>admission.handle(bytes,liveSignal);
    const initial=admission.snapshot(pin1.deploymentId);
    assert.throws(()=>admit(wire(pin2,1,signRoot)),/INGRESS_UNAUTHENTICATED/);
    assert.throws(()=>admit(wire(pin2,2,signClient,"unknown-client")),/INGRESS_UNAUTHENTICATED/);
    assert.throws(()=>admit(wire({...pin2,deploymentId:"other-scope"},3)),/INGRESS_FORBIDDEN/);
    assert.throws(()=>admit(wire({...pin2,revision:999999},4)),/INGRESS_EVIDENCE_DENIED/);
    assert.throws(()=>admit(wire({...pin2,policySha256:"a".repeat(64)},5)),/INGRESS_EVIDENCE_DENIED/);
    assert.throws(()=>admit(wire(pin2,6,signClient,"fixture-client",now-100,now)),/INGRESS_EXPIRED/);
    assert.deepEqual(admission.snapshot(pin1.deploymentId),initial);
    const valid=wire(pin2,7);
    assert.equal(JSON.parse(new TextDecoder().decode(admit(valid))).payload[7],"ADVANCED");
    assert.deepEqual(admission.snapshot(pin1.deploymentId).pin,pin2);
    assert.throws(()=>admit(valid),/INGRESS_REPLAY/);
    assert.equal(admission.snapshot(pin1.deploymentId).nonceCount,1);
    assert.equal(admission.snapshot(pin1.deploymentId).auditCount,1);
    const transport=createSignedRootIngressTransport({
      clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
      async send(bytes,signal){return admission.handle(bytes,signal);}
    });
    const secured={...rootConfig(),transport};
    replace(oldPayload,newerAudit);
    assert.deepEqual(await probe(()=>runRoot(current,secured)),allowed);
    assert.ok(sqlAt(path)>0);
    assert.equal(admission.snapshot(pin1.deploymentId).nonceCount,2);
    assert.equal(admission.snapshot(pin1.deploymentId).auditCount,2);
    // A correctly authenticated but unpermitted head cannot enter business SQL.
    const beforeDenied=admission.snapshot(pin1.deploymentId);
    assert.deepEqual(await probe(()=>runRoot({...current,revision:999999},secured)),denied("ROOT_UNAVAILABLE"));
    assert.equal(sqlAt(path),0);
    assert.deepEqual(admission.snapshot(pin1.deploymentId),beforeDenied);
    console.log("Day 125 noon: signed ingress, scope, exact permit, expiry, replay, positive recovery and zero SQL denial passed.");

    // Day 125 evening: deterministic ordering, not concurrent processes.
    const makeAdmission=(seed=pin1,signReceipt=signRoot)=>createRootAdmissionLab({
      rootId:"fixture-independent-root",rootKeyId:"root-key-1",clock:()=>now,
      signReceipt,clients:[{clientId:"fixture-client",clientKeyId:"client-key-1",
        publicKeyPem:clientKeys.publicKey.export({type:"spki",format:"pem"}),scopes:[pin1.deploymentId]}],
      seeds:[seed],permits:[pin1,pin2]
    });
    const rootScope=pin1.deploymentId;
    const beforeRevoke=makeAdmission();
    const preSigned=wire(pin2,21);
    beforeRevoke.revoke("fixture-client","client-key-1");
    const revokedState=beforeRevoke.snapshot(rootScope);
    assert.equal(revokedState.aclRevision,1);
    assert.throws(()=>beforeRevoke.handle(preSigned,liveSignal),/INGRESS_UNAUTHENTICATED/);
    assert.deepEqual(beforeRevoke.snapshot(rootScope),revokedState);
    assert.deepEqual(beforeRevoke.auditRecords(),[]);
    const cfgRevoked={...rootConfig(),transport:createSignedRootIngressTransport({
      clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
      async send(bytes,signal){return beforeRevoke.handle(bytes,signal);}
    })};
    assert.deepEqual(await probe(()=>runRoot(current,cfgRevoked)),denied("ROOT_UNAVAILABLE"));
    assert.equal(sqlAt(path),0);
    assert.deepEqual(beforeRevoke.snapshot(rootScope),revokedState);

    const afterRevoke=makeAdmission();
    const committedWire=wire(pin2,22);
    assert.equal(JSON.parse(new TextDecoder().decode(afterRevoke.handle(committedWire,liveSignal))).payload[7],"ADVANCED");
    afterRevoke.revoke("fixture-client","client-key-1");
    const committedState=afterRevoke.snapshot(rootScope);
    assert.deepEqual(committedState,{pin:pin2,nonceCount:1,auditCount:1,aclRevision:1});
    assert.throws(()=>afterRevoke.handle(wire(pin2,23),liveSignal),/INGRESS_UNAUTHENTICATED/);
    assert.deepEqual(afterRevoke.snapshot(rootScope),committedState);
    const recorded=afterRevoke.auditRecords();
    assert.ok(Object.isFrozen(recorded)&&Object.isFrozen(recorded[0]));
    assert.deepEqual(recorded,[{clientId:"fixture-client",clientKeyId:"client-key-1",
      deploymentId:rootScope,revision:pin2.revision,policySha256:pin2.policySha256,
      aclRevision:0,decision:"ADVANCED"}]);

    // Root commit happens before receipt signing; an error is not rollback.
    let failReceipt=true,signAttempts=0,captured;
    const uncertain=makeAdmission(pin1,bytes=>{
      signAttempts++;
      if(failReceipt)throw Error("fixture signing failure");
      return signRoot(bytes);
    });
    const cfgUncertain={...rootConfig(),transport:createSignedRootIngressTransport({
      clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
      async send(bytes,signal){captured=Uint8Array.from(bytes);return uncertain.handle(bytes,signal);}
    })};
    assert.deepEqual(await probe(()=>runRoot(current,cfgUncertain)),denied("ROOT_UNAVAILABLE"));
    assert.equal(sqlAt(path),0);
    const failedReceiptWire=captured;
    const uncertainState=uncertain.snapshot(rootScope);
    assert.deepEqual(uncertainState,{pin:pin2,nonceCount:1,auditCount:1,aclRevision:0});
    assert.equal(signAttempts,1);
    failReceipt=false;
    assert.throws(()=>uncertain.handle(failedReceiptWire,liveSignal),/INGRESS_REPLAY/);
    assert.deepEqual(uncertain.snapshot(rootScope),uncertainState);
    assert.equal(signAttempts,1);
    assert.deepEqual(await probe(()=>runRoot(current,cfgUncertain)),allowed);
    assert.ok(sqlAt(path)>0);
    assert.deepEqual(uncertain.snapshot(rootScope),{pin:pin2,nonceCount:2,auditCount:2,aclRevision:0});
    assert.deepEqual(uncertain.auditRecords().map(e=>e.decision),["ADVANCED","MATCH"]);
    assert.equal(signAttempts,2);

    // Negative control: rebuild from the correct pin but lose nonce history.
    // No process restart is claimed; this is a new in-memory fixture.
    const rebuilt=makeAdmission(pin2);
    assert.equal(JSON.parse(new TextDecoder().decode(rebuilt.handle(failedReceiptWire,liveSignal))).payload[7],"MATCH");
    assert.deepEqual(rebuilt.snapshot(rootScope),{pin:pin2,nonceCount:1,auditCount:1,aclRevision:0});
    console.log("Day 125 evening: revoke-before/after, audit revision, failed receipt commit, fresh retry and lost nonce control passed.");

    // Day 126 noon: same signed transport and recovery entry, durable root state.
    const {provisionSQLiteRootAdmission,openSQLiteRootAdmission} =
      await import("../dist/runtime/root-ingress.js");
    const durableDb=new DatabaseSync(path+".day126-root-admission.db");
    try {
      const rootIdentity={rootId:"fixture-independent-root",rootKeyId:"root-key-1"};
      const durableConfig={...rootIdentity,clock:()=>now,signReceipt:signRoot};
      const seed={...rootIdentity,clients:[{clientId:"fixture-client",clientKeyId:"client-key-1",
        publicKeyPem:clientKeys.publicKey.export({type:"spki",format:"pem"}),scopes:[rootScope]}],
        seeds:[pin1],permits:[pin1,pin2]};
      assert.throws(()=>openSQLiteRootAdmission(durableDb,durableConfig));
      provisionSQLiteRootAdmission(durableDb,seed);
      const durable=openSQLiteRootAdmission(durableDb,durableConfig);
      assert.deepEqual(durable.snapshot(rootScope),{pin:pin1,nonceCount:0,auditCount:0,aclRevision:0});
      assert.throws(()=>durable.handle(wire({...pin2,revision:999999},101),liveSignal),/INGRESS_EVIDENCE_DENIED/);
      assert.deepEqual(durable.snapshot(rootScope),{pin:pin1,nonceCount:0,auditCount:0,aclRevision:0});
      const durableWire=wire(pin2,102);
      assert.equal(JSON.parse(new TextDecoder().decode(durable.handle(durableWire,liveSignal))).payload[7],"ADVANCED");
      assert.throws(()=>durable.handle(durableWire,liveSignal),/INGRESS_REPLAY/);
      assert.deepEqual(durable.snapshot(rootScope),{pin:pin2,nonceCount:1,auditCount:1,aclRevision:0});
      const durableTransport=createSignedRootIngressTransport({
        clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
        async send(bytes,signal){return durable.handle(bytes,signal);}
      });
      const durableRootCfg={...rootConfig(),transport:durableTransport};
      assert.deepEqual(await probe(()=>runRoot(current,durableRootCfg)),allowed);
      assert.ok(sqlAt(path)>0);
      const committed=durable.snapshot(rootScope);
      assert.deepEqual(committed,{pin:pin2,nonceCount:2,auditCount:2,aclRevision:0});
      assert.deepEqual(await probe(()=>runRoot({...current,revision:999999},durableRootCfg)),denied("ROOT_UNAVAILABLE"));
      assert.equal(sqlAt(path),0);
      assert.deepEqual(durable.snapshot(rootScope),committed);
      const records=durableDb.prepare("SELECT revision,digest,acl_revision,decision FROM root_admission_audit ORDER BY seq").all();
      assert.deepEqual(records.map(r=>[r.revision,r.digest,r.acl_revision,r.decision]),
        [[pin2.revision,pin2.policySha256,0,"ADVANCED"],[pin2.revision,pin2.policySha256,0,"MATCH"]]);
      assert.throws(()=>provisionSQLiteRootAdmission(durableDb,seed));
      assert.deepEqual(durable.snapshot(rootScope),committed);
      console.log("Day 126 noon: explicit provision, SQLite admission, replay, durable audit and signed recovery passed.");
    } finally { durableDb.close(); }

    // Day 126 evening: fault injection, persistent replay and lock contention.
    // All files are disposable; close/reopen is not a process-kill test.
    const eveningPath=path+".day126-evening.db";
    const backupRoot=eveningPath+".backup";
    const eveningIdentity={rootId:"fixture-independent-root",rootKeyId:"root-key-1"};
    const eveningSeed={...eveningIdentity,clients:[{clientId:"fixture-client",clientKeyId:"client-key-1",
      publicKeyPem:clientKeys.publicKey.export({type:"spki",format:"pem"}),scopes:[rootScope]}],
      seeds:[pin1],permits:[pin1,pin2]};
    let signingFails=false, receiptAttempts=0;
    const eveningCfg={...eveningIdentity,clock:()=>now,signReceipt:bytes=>{
      receiptAttempts++;
      if(signingFails)throw Error("fixture receipt failure");
      return signRoot(bytes);
    }};
    const bootstrapDb=new DatabaseSync(eveningPath);
    try { provisionSQLiteRootAdmission(bootstrapDb,eveningSeed); }
    finally { bootstrapDb.close(); }
    assert.equal(existsSync(eveningPath+"-wal"),false);
    assert.equal(existsSync(eveningPath+"-journal"),false);
    await copyFile(eveningPath,backupRoot);
    const firstDb=new DatabaseSync(eveningPath);
    const testWire=wire(pin2,201);
    const startState={pin:pin1,nonceCount:0,auditCount:0,aclRevision:0};
    const committedRoot={pin:pin2,nonceCount:1,auditCount:1,aclRevision:0};
    try {
      const first=openSQLiteRootAdmission(firstDb,eveningCfg);
      firstDb.exec("CREATE TRIGGER day126_fault BEFORE INSERT ON root_admission_audit BEGIN SELECT RAISE(ABORT,'fixture audit fault'); END");
      assert.throws(()=>first.handle(testWire,liveSignal),/fixture audit fault/);
      assert.deepEqual(first.snapshot(rootScope),startState);
      assert.equal(receiptAttempts,0);
      firstDb.exec("DROP TRIGGER day126_fault");
      const locker=new DatabaseSync(eveningPath);
      try {
        locker.exec("BEGIN IMMEDIATE");
        try { assert.throws(()=>first.handle(testWire,liveSignal),/locked|busy/i); }
        finally { locker.exec("ROLLBACK"); }
      } finally { locker.close(); }
      assert.deepEqual(first.snapshot(rootScope),startState);
      assert.equal(receiptAttempts,0);
      signingFails=true;
      assert.throws(()=>first.handle(testWire,liveSignal),/fixture receipt failure/);
      assert.deepEqual(first.snapshot(rootScope),committedRoot);
      assert.equal(receiptAttempts,1);
    } finally { firstDb.close(); }
    signingFails=false;
    const reopenDb=new DatabaseSync(eveningPath);
    try {
      const reopened=openSQLiteRootAdmission(reopenDb,eveningCfg);
      assert.deepEqual(reopened.snapshot(rootScope),committedRoot);
      assert.throws(()=>reopened.handle(testWire,liveSignal),/INGRESS_REPLAY/);
      assert.equal(receiptAttempts,1);
      const peerDb=new DatabaseSync(eveningPath);
      try {
        const peer=openSQLiteRootAdmission(peerDb,eveningCfg);
        assert.throws(()=>peer.handle(testWire,liveSignal),/INGRESS_REPLAY/);
        const transport=createSignedRootIngressTransport({
          clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
          async send(bytes,signal){return peer.handle(bytes,signal);}
        });
        replace(oldPayload,newerAudit);
        assert.deepEqual(await probe(()=>runRoot(current,{...rootConfig(),transport})),allowed);
        assert.ok(sqlAt(path)>0);
        assert.equal(receiptAttempts,2);
        assert.deepEqual(reopened.snapshot(rootScope),{...committedRoot,nonceCount:2,auditCount:2});
        reopened.revoke("fixture-client","client-key-1");
        assert.throws(()=>peer.handle(wire(pin2,202),liveSignal),/INGRESS_UNAUTHENTICATED/);
        assert.deepEqual(await probe(()=>runRoot(current,{...rootConfig(),transport})),denied("ROOT_UNAVAILABLE"));
        assert.equal(sqlAt(path),0);
        assert.deepEqual(peer.snapshot(rootScope),{...committedRoot,nonceCount:2,auditCount:2,aclRevision:1});
        assert.equal(receiptAttempts,2);
      } finally { peerDb.close(); }
    } finally { reopenDb.close(); }
    // Negative control: restoring the entire closed root restores ACL and nonce history too.
    assert.equal(existsSync(eveningPath+"-wal"),false);
    assert.equal(existsSync(eveningPath+"-journal"),false);
    await copyFile(backupRoot,eveningPath);
    const restoredDb=new DatabaseSync(eveningPath);
    try {
      const restored=openSQLiteRootAdmission(restoredDb,eveningCfg);
      assert.deepEqual(restored.snapshot(rootScope),startState);
      assert.equal(JSON.parse(new TextDecoder().decode(restored.handle(testWire,liveSignal))).payload[7],"ADVANCED");
      assert.deepEqual(restored.snapshot(rootScope),committedRoot);
    } finally { restoredDb.close(); }
    console.log("Day 126 evening: audit rollback, write contention, failed receipt, reopen replay, peer revoke and whole-root rollback control passed.");

    // Day 127 noon: opt-in offline sealed startup gate; synthetic independent witness.
    const {canonicalRootStateDigest,openVerifiedRootAdmission,recoveryWitnessFields}=
      await import("../dist/runtime/root-recovery-startup.js");
    const sealedDb=new DatabaseSync(path+".day127-sealed.db");
    const staleDb=new DatabaseSync(path+".day127-stale.db");
    const witnessKeys=generateKeyPairSync("ed25519");
    let gateReceipts=0;
    const gateConfig={...eveningIdentity,clock:()=>now,signReceipt:bytes=>{
      gateReceipts++;return signRoot(bytes);
    }};
    try{
      provisionSQLiteRootAdmission(sealedDb,eveningSeed);
      provisionSQLiteRootAdmission(staleDb,eveningSeed);
      const oldDigest=canonicalRootStateDigest(sealedDb,eveningIdentity.rootId,eveningIdentity.rootKeyId);
      assert.equal(oldDigest,canonicalRootStateDigest(staleDb,eveningIdentity.rootId,eveningIdentity.rootKeyId));
      // Trusted fixture setup seals a known-current DB; never seed witness from restored candidates.
      openSQLiteRootAdmission(sealedDb,gateConfig).handle(wire(pin2,301),liveSignal);
      const sealedDigest=canonicalRootStateDigest(sealedDb,eveningIdentity.rootId,eveningIdentity.rootKeyId);
      assert.notEqual(oldDigest,sealedDigest);
      assert.equal(sealedDigest,canonicalRootStateDigest(sealedDb,eveningIdentity.rootId,eveningIdentity.rootKeyId));
      const witness={
        keyId:"fixture-witness-key",publicKeyPem:witnessKeys.publicKey.export({type:"spki",format:"pem"}),
        spkiSha256:createHash("sha256").update(witnessKeys.publicKey.export({type:"spki",format:"der"})).digest("hex"),
        async fetch(request,signal){
          signal.throwIfAborted();
          const fields=recoveryWitnessFields(request,"fixture-witness-key",2,sealedDigest,"SEALED",true,now,now+30000);
          const payload=new TextEncoder().encode(JSON.stringify(fields));
          return new TextEncoder().encode(JSON.stringify([fields,sign(null,payload,witnessKeys.privateKey).toString("base64")]));
        }
      };
      const beforeGate=gateReceipts;
      await assert.rejects(openVerifiedRootAdmission(staleDb,gateConfig,witness),/ROOT_RECOVERY_STATE_MISMATCH/);
      assert.equal(gateReceipts,beforeGate);
      assert.equal(canonicalRootStateDigest(staleDb,eveningIdentity.rootId,eveningIdentity.rootKeyId),oldDigest);
      // Day 127 evening: actual closed-file restore, same-count edits and invalid evidence.
      // All changes below are isolated fixture changes, never a production recovery procedure.
      const recoveryFile=path+".day127-restore.db", recoveryBackup=recoveryFile+".backup";
      const bootstrap=new DatabaseSync(recoveryFile);
      try{provisionSQLiteRootAdmission(bootstrap,eveningSeed);}
      finally{bootstrap.close();}
      assert.equal(existsSync(recoveryFile+"-wal"),false);
      assert.equal(existsSync(recoveryFile+"-journal"),false);
      await copyFile(recoveryFile,recoveryBackup);
      const liveDb=new DatabaseSync(recoveryFile);
      try{
        openSQLiteRootAdmission(liveDb,{...gateConfig,signReceipt:signRoot}).handle(wire(pin2,301),liveSignal);
        assert.equal(canonicalRootStateDigest(liveDb,eveningIdentity.rootId,eveningIdentity.rootKeyId),sealedDigest);
      }finally{liveDb.close();}
      assert.equal(existsSync(recoveryFile+"-wal"),false);
      assert.equal(existsSync(recoveryFile+"-journal"),false);
      await copyFile(recoveryBackup,recoveryFile);
      const restored=new DatabaseSync(recoveryFile);
      try{
        assert.equal(Object.values(restored.prepare("PRAGMA integrity_check").get())[0],"ok");
        assert.equal(canonicalRootStateDigest(restored,eveningIdentity.rootId,eveningIdentity.rootKeyId),oldDigest);
        await assert.rejects(openVerifiedRootAdmission(restored,gateConfig,witness),/ROOT_RECOVERY_STATE_MISMATCH/);
        const refusedTransport=createSignedRootIngressTransport({
          clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
          async send(bytes,signal){
            const handler=await openVerifiedRootAdmission(restored,gateConfig,witness);
            return handler.handle(bytes,signal);
          }
        });
        replace(oldPayload,newerAudit);
        assert.deepEqual(await probe(()=>runRoot(current,{...rootConfig(),transport:refusedTransport})),denied("ROOT_UNAVAILABLE"));
        assert.equal(sqlAt(path),0);
        assert.equal(canonicalRootStateDigest(restored,eveningIdentity.rootId,eveningIdentity.rootKeyId),oldDigest);
      }finally{restored.close();}
      assert.equal(gateReceipts,beforeGate);

      const digestNow=()=>canonicalRootStateDigest(sealedDb,eveningIdentity.rootId,eveningIdentity.rootKeyId);
      const permitCount=()=>sealedDb.prepare("SELECT COUNT(*) AS n FROM root_permits").get().n;
      const originalCount=permitCount();
      const changedDigest=(pin2.policySha256[0]==="a"?"b":"a")+pin2.policySha256.slice(1);
      sealedDb.prepare("UPDATE root_permits SET digest=? WHERE scope=? AND revision=? AND digest=?")
        .run(changedDigest,rootScope,pin2.revision,pin2.policySha256);
      assert.equal(permitCount(),originalCount);
      assert.notEqual(digestNow(),sealedDigest);
      await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,witness),/ROOT_RECOVERY_STATE_MISMATCH/);
      sealedDb.prepare("UPDATE root_permits SET digest=? WHERE scope=? AND revision=? AND digest=?")
        .run(pin2.policySha256,rootScope,pin2.revision,changedDigest);
      assert.equal(digestNow(),sealedDigest);

      // Preserve row counts and audit linkage while changing a consumed request's expiry.
      const nonceRow=sealedDb.prepare("SELECT client_id,nonce,expires_at FROM root_nonces").get();
      const nonceCount=()=>sealedDb.prepare("SELECT COUNT(*) AS n FROM root_nonces").get().n;
      const originalNonceCount=nonceCount();
      sealedDb.prepare("UPDATE root_nonces SET expires_at=? WHERE client_id=? AND nonce=?")
        .run(nonceRow.expires_at+1,nonceRow.client_id,nonceRow.nonce);
      assert.equal(nonceCount(),originalNonceCount);
      assert.notEqual(digestNow(),sealedDigest);
      await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,witness),/ROOT_RECOVERY_STATE_MISMATCH/);
      sealedDb.prepare("UPDATE root_nonces SET expires_at=? WHERE client_id=? AND nonce=?")
        .run(nonceRow.expires_at,nonceRow.client_id,nonceRow.nonce);
      assert.equal(digestNow(),sealedDigest);

      const signedProof=(request,overrides={},privateKey=witnessKeys.privateKey)=>{
        const fields=recoveryWitnessFields(request,witness.keyId,2,sealedDigest,
          "SEALED",true,now,now+30000);
        for(const [index,value] of Object.entries(overrides))fields[Number(index)]=value;
        const bytes=new TextEncoder().encode(JSON.stringify(fields));
        return new TextEncoder().encode(JSON.stringify([fields,sign(null,bytes,privateKey).toString("base64")]));
      };
      const wrongKey=generateKeyPairSync("ed25519");
      for(const [overrides,key,reason] of [
        [{4:"0".repeat(64)},witnessKeys.privateKey,"EVIDENCE_INVALID"],
        [{9:now-30000,10:now},witnessKeys.privateKey,"EVIDENCE_INVALID"],
        [{},wrongKey.privateKey,"EVIDENCE_INVALID"],
        [{7:"UNSEALED"},witnessKeys.privateKey,"UNCERTAIN"],
        [{8:false},witnessKeys.privateKey,"UNCERTAIN"]
      ]){
        await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,{
          ...witness,async fetch(request){return signedProof(request,overrides,key);}
        }),new RegExp("ROOT_RECOVERY_"+reason));
        assert.equal(digestNow(),sealedDigest);
        assert.equal(gateReceipts,beforeGate);
      }
      let lateResolve, lateSignal;
      await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,{
        ...witness,fetch(request,signal){
          lateSignal=signal;
          return new Promise(resolve=>{lateResolve=()=>resolve(signedProof(request));});
        }
      },30),/ROOT_RECOVERY_UNAVAILABLE/);
      assert.equal(lateSignal.aborted,true);
      lateResolve();
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(gateReceipts,beforeGate);
      assert.equal(digestNow(),sealedDigest);

      // Force a state change during witness await; second digest must detect it.
      await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,{
        ...witness,async fetch(request){
          sealedDb.prepare("UPDATE root_meta SET acl_revision=1 WHERE singleton=1").run();
          return signedProof(request);
        }
      }),/ROOT_RECOVERY_STATE_MISMATCH/);
      sealedDb.prepare("UPDATE root_meta SET acl_revision=0 WHERE singleton=1").run();
      assert.equal(digestNow(),sealedDigest);

      let shadowFetches=0;
      sealedDb.exec("CREATE TEMP TABLE root_meta(singleton INTEGER PRIMARY KEY)");
      try{
        await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,{
          ...witness,async fetch(request){shadowFetches++;return signedProof(request);}
        }),/ROOT_RECOVERY_INTEGRITY_FAILED/);
        assert.equal(shadowFetches,0);
      }finally{sealedDb.exec("DROP TABLE temp.root_meta");}
      assert.equal(digestNow(),sealedDigest);
      assert.equal(gateReceipts,beforeGate);
      console.log("Day 127 evening: closed-file rollback, same-count permit/nonce edits, invalid proof, late witness, changed state and TEMP shadow rejection passed.");
      const opened=await openVerifiedRootAdmission(sealedDb,gateConfig,witness);
      assert.equal(gateReceipts,beforeGate);
      assert.deepEqual(opened.snapshot(rootScope),{pin:pin2,nonceCount:1,auditCount:1,aclRevision:0});
      const transport=createSignedRootIngressTransport({
        clientId:"fixture-client",clientKeyId:"client-key-1",clock:()=>now,sign:signClient,
        async send(bytes,signal){return opened.handle(bytes,signal);}
      });
      replace(oldPayload,newerAudit);
      assert.deepEqual(await probe(()=>runRoot(current,{...rootConfig(),transport})),allowed);
      assert.ok(sqlAt(path)>0);
      assert.equal(gateReceipts,beforeGate+1);
      // Serving changed the state; reusing the old seal must now fail.
      await assert.rejects(openVerifiedRootAdmission(sealedDb,gateConfig,witness),/ROOT_RECOVERY_STATE_MISMATCH/);
      assert.equal(gateReceipts,beforeGate+1);
      console.log("Day 127 noon: canonical state, signed sealed startup, stale rejection and recovery handoff passed.");
    }finally{sealedDb.close();staleDb.close();}






    replace(oldPayload, newerAudit);
    await check(current, current, "EFFECT_UNKNOWN", "unknown");
    await check(current, current, "FRESH_LOOKUP_VERIFIED");
  } finally {
    try { replace(oldPayload, oldRow); } finally { writer.close(); }
  }
  assert.deepEqual(snapshot(path), original);
  console.log("Day 119 provenance: coherent rewrites, logical rollback, rolled-back trust control, UNKNOWN and restored rows passed.");

}

async function checkMissingStorage(root) {
  const scope = scopeFor("missing-fixture-trace");
  const absent = join(root, "absent.db");
  const expected = { decision: "NOT_ACCEPTED", reason: "EVIDENCE_UNREADABLE", traceId: scope.traceId };
  assert.deepEqual(await recoverReadonlyLookup(absent, scope, "confirmed_read_only"), expected);
  assert.equal(existsSync(absent), false, "reader created missing DB");
  assert.deepEqual(await recoverReadonlyLookup(absent, scope, "unknown"),
    { decision: "NOT_ACCEPTED", reason: "EFFECT_UNKNOWN", traceId: scope.traceId });
  assert.equal(existsSync(absent), false);
  for (const [name, ddl] of [
    ["no-audit", "CREATE TABLE lookup_evidence(trace_id TEXT PRIMARY KEY,payload TEXT NOT NULL)"],
    ["no-projection", "CREATE TABLE agent_audit_events(seq INTEGER PRIMARY KEY,event_id TEXT,trace_id TEXT,payload TEXT)"]
  ]) {
    const path = join(root, name + ".db");
    const writer = new DatabaseSync(path);
    try {
      writer.exec(ddl);
      const schema = () => writer.prepare("SELECT name,sql FROM sqlite_schema ORDER BY name").all();
      const before = schema();
      assert.deepEqual(await recoverReadonlyLookup(path, scope, "confirmed_read_only"), expected);
      assert.deepEqual(schema(), before, "reader changed schema");
    } finally { writer.close(); }
  }
  console.log("Day 118 missing storage: no DB creation or schema initialization.");
}

export async function runCrashMatrix() {
  const root = await mkdtemp(join(tmpdir(), "agent-day117-"));
  try {
    await checkMissingStorage(root);
    const {checkNonceRetention}=await import("./day128-nonce-retention-test.mjs");
    await checkNonceRetention();
    const {checkKeyLifecycle}=await import("./day130-key-lifecycle-test.mjs");
    checkKeyLifecycle();
    const {checkSignedAdmin}=await import("./day131-signed-admin-test.mjs");
    checkSignedAdmin();
    const {checkAuditAnchor}=await import("./day129-audit-anchor-test.mjs");
    checkAuditAnchor();
    for (const [point, expected] of [
      ["A", { audit: 0, evidence: 0 }],
      ["B", { audit: 1, evidence: 0 }],
      ["C", { audit: 1, evidence: 0 }],
      ["D", { audit: 1, evidence: 1 }]
    ]) {
      const path = join(root, point + ".db");
      const stopped = await child(["writer", path, point], point);
      assert.equal(stopped.calls, 1);
      assert.equal(stopped.modelCalls, ["A", "B"].includes(point) ? 1 : 2);
      assert.deepEqual(counts(path), expected);
      const recover = knowledge => child(["recover", path, stopped.traceId, knowledge]);
      const first = await recover("confirmed_read_only");
      const second = await recover("confirmed_read_only");
      assert.deepEqual(first, second, "replay decision or counts changed");
      assert.deepEqual(first.before, expected);
      assert.equal(first.report.traceId, stopped.traceId);
      assert.equal(first.report.decision, point === "D" ? "ACCEPTED" : "NOT_ACCEPTED");
      assert.equal(first.report.reason, point === "D" ? "FRESH_LOOKUP_VERIFIED" : "EVIDENCE_MISSING");
      if (point === "D") {
        const unknown = await recover("unknown");
        assert.equal(unknown.report.decision, "NOT_ACCEPTED");
        assert.equal(unknown.report.reason, "EFFECT_UNKNOWN");
        assert.deepEqual(unknown.before, expected);
        await verifyNegativeReplay(path, stopped.traceId, recover);
        await verifySnapshotBoundary(path, stopped.traceId);
        await verifyAnchorBoundary(path, stopped.traceId);
      }
      assert.deepEqual(counts(path), expected);
      console.log("Day 117 " + point + ": SIGKILL; " + first.report.reason + "; replay stable");
    }
    console.log("Day 117 process crash matrix passed.");
  } finally { await rm(root, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  const [mode, path, value, knowledge] = process.argv.slice(2);
  if (mode === "writer") await writer(path, value);
  else if (mode === "recover") await recovery(path, value, knowledge);
  else if (mode === undefined) await runCrashMatrix();
  else throw new Error("unknown mode");
}
