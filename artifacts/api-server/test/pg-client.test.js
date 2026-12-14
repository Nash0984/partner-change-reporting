import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPgQueryFromPools} from '../src/pg-client.js';

test('a cancelled query sends PostgreSQL a backend-cancel request', async () => {
  let queryStarted;
  const started = new Promise(resolve => {
    queryStarted = resolve;
  });
  let rejectActiveQuery;
  let cancellationRequest;
  let released = false;
  const client = {
    processID: 4312,
    async query(sql) {
      if (sql === 'select pg_sleep(60)') {
        queryStarted();
        return new Promise((resolve, reject) => {
          rejectActiveQuery = reject;
        });
      }
      return {rows: []};
    },
    release() {
      released = true;
    },
  };
  const pool = {
    async connect() {
      return client;
    },
    async end() {},
  };
  const cancellationPool = {
    async query(sql, params) {
      cancellationRequest = {sql, params};
      rejectActiveQuery(
        Object.assign(new Error('query cancelled by user request'), {
          code: '57014',
        }),
      );
      return {rows: [{cancelled: true}]};
    },
    async end() {},
  };

  const query = createPgQueryFromPools(pool, cancellationPool);
  const controller = new AbortController();
  const pending = query
    .withAbortSignal(controller.signal)('select pg_sleep(60)')
    .then(
      () => assert.fail('cancelled query unexpectedly succeeded'),
      error => error,
    );

  await started;
  controller.abort();
  const error = await pending;

  assert.equal(error.name, 'AbortError');
  assert.deepEqual(cancellationRequest, {
    sql: 'select pg_cancel_backend($1) as cancelled',
    params: [4312],
  });
  assert.equal(released, true);
});

test('cancelling a transaction rolls it back before releasing its connection', async () => {
  let queryStarted;
  const started = new Promise(resolve => {
    queryStarted = resolve;
  });
  let rejectActiveQuery;
  const statements = [];
  let released = false;
  const client = {
    processID: 4313,
    async query(sql) {
      statements.push(sql);
      if (sql === 'select pg_sleep(60)') {
        queryStarted();
        return new Promise((resolve, reject) => {
          rejectActiveQuery = reject;
        });
      }
      return {rows: []};
    },
    release() {
      released = true;
    },
  };
  const pool = {
    async connect() {
      return client;
    },
    async end() {},
  };
  const cancellationPool = {
    async query(sql, params) {
      assert.equal(sql, 'select pg_cancel_backend($1) as cancelled');
      assert.deepEqual(params, [4313]);
      rejectActiveQuery(
        Object.assign(new Error('query cancelled by user request'), {
          code: '57014',
        }),
      );
      return {rows: [{cancelled: true}]};
    },
    async end() {},
  };

  const query = createPgQueryFromPools(pool, cancellationPool);
  const controller = new AbortController();
  const pending = query
    .withAbortSignal(controller.signal)
    .tx([['select pg_sleep(60)', []]])
    .then(
      () => assert.fail('cancelled transaction unexpectedly succeeded'),
      error => error,
    );

  await started;
  controller.abort();
  const error = await pending;

  assert.equal(error.name, 'AbortError');
  assert.deepEqual(statements, ['BEGIN', 'select pg_sleep(60)', 'ROLLBACK']);
  assert.equal(released, true);
});
