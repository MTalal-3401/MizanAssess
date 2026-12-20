import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const attemptId = '11111111-1111-4111-8111-111111111111';
for (const slug of ['mark-attempt', 'transcribe-attempt']) {
  const source = readFileSync(new URL(`../supabase/functions/${slug}/index.ts`, import.meta.url), 'utf8');
  const js = stripTypeScriptTypes(source.replace(/^import .*;\s*$/gm, '')).replace('export default', 'globalThis.endpoint =');
  async function invoke({ role = 'student', active = true, caller = 'student-a', owner = 'student-a', method = 'POST', found = true, profileError = false } = {}) {
    const calls = [];
    let lookups = 0;
    const box = { Response, console, withSupabase: (options, handler) => {
      assert.equal(options.auth, 'user'); return handler;
    }, fetch: () => { throw Error('Authorization tests must not call an AI provider'); } };
    vm.runInNewContext(js, box);
    const ctx = {
      userClaims: caller ? { id: caller } : {},
      supabase: { from(table) {
        assert.equal(table, 'profiles');
        return { select() { return this; }, eq(column, id) { assert.equal(id, caller); return this; },
          async single() { return { data: { role, active }, error: profileError ? {} : null }; } };
      } },
      supabaseAdmin: {
        from(table) {
          assert.equal(table, 'attempts', 'No assessment-owner restriction for the system administrator');
          lookups++;
          return { select() { return this; }, eq(column, id) { assert.equal(id, attemptId); return this; },
            async single() { return { data: found ? { student_id: owner } : null, error: null }; } };
        },
        async rpc(name, args) {
          assert.equal(name, slug === 'mark-attempt' ? 'claim_attempt_ai_marking' : 'claim_attempt_ai_transcription');
          calls.push(args);
          // Stop before any marking, file reads or paid provider call. Simulate the
          // database ownership predicate using the caller-derived student identity.
          return { data: null, error: { message: args.p_student_id === owner ? 'authorized-boundary' : 'Attempt not found' } };
        }
      }
    };
    const request = { method, json: async () => ({ attemptPublicId: attemptId, studentId: owner, role: 'admin' }) };
    const response = await box.endpoint.fetch(request, ctx);
    return { status: response.status, body: await response.json(), calls, lookups };
  }
  for (const role of ['teacher', 'admin']) {
    test(`${slug}: active ${role} delegates for another student's attempt`, async () => {
      const r = await invoke({ role, caller: 'staff', owner: 'student-b' });
      assert.equal(r.body.error, 'authorized-boundary');
      assert.equal(r.calls[0].p_student_id, 'student-b');
      assert.equal(r.lookups, 1);
    });
  }
  test(`${slug}: student uses own identity`, async () => {
    const r = await invoke(); assert.equal(r.body.error, 'authorized-boundary');
    assert.equal(r.calls[0].p_student_id, 'student-a'); assert.equal(r.lookups, 0);
  });
  test(`${slug}: body cannot impersonate another student or an administrator`, async () => {
    const r = await invoke({ owner: 'student-b' });
    assert.equal(r.status, 409); assert.equal(r.body.error, 'Attempt not found');
    assert.equal(r.calls[0].p_student_id, 'student-a'); assert.equal(r.lookups, 0);
  });
  for (const role of ['teacher', 'admin', 'student']) {
    test(`${slug}: inactive ${role} denied before privileged access`, async () => {
      const r = await invoke({ role, active: false });
      assert.equal(r.status, 403); assert.equal(r.calls.length, 0); assert.equal(r.lookups, 0);
    });
  }
  test(`${slug}: unknown role denied`, async () => {
    const r = await invoke({ role: 'guest' }); assert.equal(r.status, 403); assert.equal(r.calls.length, 0);
  });
  test(`${slug}: missing identity denied`, async () => {
    const r = await invoke({ caller: null }); assert.equal(r.status, 401); assert.equal(r.calls.length, 0);
  });
  test(`${slug}: failed profile lookup denied`, async () => {
    const r = await invoke({ profileError: true }); assert.equal(r.status, 403); assert.equal(r.calls.length, 0);
  });
  test(`${slug}: nonexistent delegated attempt denied`, async () => {
    const r = await invoke({ role: 'teacher', found: false }); assert.equal(r.status, 404); assert.equal(r.calls.length, 0);
  });
  test(`${slug}: non-POST rejected`, async () => {
    const r = await invoke({ method: 'GET' }); assert.equal(r.status, 405); assert.equal(r.calls.length, 0);
  });
}
