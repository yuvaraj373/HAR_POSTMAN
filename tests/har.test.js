import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/har.js';

const har = globalThis.HarConverter;

test('reads a valid HAR and identifies API requests', () => {
  const data = {
    log: {
      entries: [{
        _resourceType: 'fetch',
        request: {
          method: 'POST',
          url: 'https://api.example.com/v1/items',
          headers: [{ name: 'Authorization', value: 'Bearer secret-token' }],
          postData: { mimeType: 'application/json', text: '{"name":"one","password":"secret"}' }
        },
        response: {
          status: 201,
          statusText: 'Created',
          headers: [{ name: 'Content-Type', value: 'application/json' }],
          content: { mimeType: 'application/json', text: '{"id":1}' }
        },
        time: 12
      }]
    }
  };

  const result = har.readHar(data);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].method, 'POST');
  assert.equal(result.rows[0].authKind, 'Bearer');
  assert.equal(result.rows[0].api, true);
  assert.equal(result.rows[0].response.status, 201);
});

test('rejects an empty or malformed HAR', () => {
  assert.throws(() => har.readHar({}), /HAR request list/i);
  assert.throws(() => har.readHar({ log: { entries: [] } }), /HAR is empty/i);
});

test('builds a masked Postman collection', () => {
  const data = {
    log: { entries: [{
      _resourceType: 'xhr',
      request: {
        method: 'POST',
        url: 'https://api.example.com/login',
        headers: [{ name: 'Authorization', value: 'Bearer secret-token' }],
        postData: { mimeType: 'application/json', text: '{"password":"secret","username":"sam"}' }
      },
      response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: 'application/json', text: '{}' } }
    }] }
  };
  const { rows } = har.readHar(data);
  const result = har.buildCollection(rows, 'Login', { mask: true, examples: true });

  assert.equal(result.collection.info.name, 'Login');
  assert.equal(result.collection.item[0].request.auth.type, 'bearer');
  assert.match(result.collection.item[0].request.body.raw, /har_password/);
  assert.ok(result.variables.length > 0);
});

test('can build an unmasked collection', () => {
  const data = { log: { entries: [{
    request: { method: 'GET', url: 'https://example.com/health', headers: [] },
    response: { status: 200, statusText: 'OK', headers: [], content: { text: 'ok' } }
  }] } };
  const { rows } = har.readHar(data);
  const result = har.buildCollection(rows, 'Health', { mask: false, examples: false });

  assert.equal(result.collection.item.length, 1);
  assert.equal(result.collection.item[0].response, undefined);
});
