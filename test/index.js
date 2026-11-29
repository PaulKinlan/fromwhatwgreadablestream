'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const { FromWhatWGReadableStream } = require('../lib/index.js');

async function collectBytes(readable) {
  const chunks = [];
  for await (const chunk of readable) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

test('preserves binary Uint8Array chunks without .toString() corruption', async () => {
  const encoder = new TextEncoder();
  const whatwgStream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('Hello, '));
      controller.enqueue(encoder.encode('world! 🌍'));
      controller.close();
    },
  });

  const nodeStream = new FromWhatWGReadableStream({}, whatwgStream);
  const result = await collectBytes(nodeStream);
  assert.equal(result.toString('utf8'), 'Hello, world! 🌍');
});

test('supports ArrayBuffer, ArrayBufferView, and string chunks', async () => {
  const ab = new Uint8Array([65, 66]).buffer; // "AB"
  const view = new DataView(new Uint8Array([67, 68]).buffer); // "CD"
  const whatwgStream = new ReadableStream({
    start(controller) {
      controller.enqueue(ab);
      controller.enqueue(view);
      controller.enqueue('EF');
      controller.close();
    },
  });

  const nodeStream = new FromWhatWGReadableStream(whatwgStream);
  const result = await collectBytes(nodeStream);
  assert.equal(result.toString('utf8'), 'ABCDEF');
});

test('supports encoding option and single-argument constructor', async () => {
  const whatwgStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('streamed text'));
      controller.close();
    },
  });

  const nodeStream = new FromWhatWGReadableStream(
    { encoding: 'utf8' },
    whatwgStream
  );
  const parts = [];
  for await (const chunk of nodeStream) {
    assert.equal(typeof chunk, 'string');
    parts.push(chunk);
  }
  assert.equal(parts.join(''), 'streamed text');
});

test('supports objectMode streams', async () => {
  const items = [{ id: 1 }, 42, false, 'ok'];
  const whatwgStream = new ReadableStream({
    start(controller) {
      for (const item of items) {
        controller.enqueue(item);
      }
      controller.close();
    },
  });

  const nodeStream = new FromWhatWGReadableStream(
    { objectMode: true },
    whatwgStream
  );
  const received = [];
  for await (const chunk of nodeStream) {
    received.push(chunk);
  }
  assert.deepEqual(received, items);
});

test('respects backpressure and only pulls when consumer reads', async () => {
  let pulls = 0;
  const whatwgStream = new ReadableStream(
    {
      pull(controller) {
        pulls += 1;
        if (pulls <= 10) {
          controller.enqueue(Buffer.alloc(16, pulls));
        } else {
          controller.close();
        }
      },
    },
    // Ensure WHATWG internal queue does not pre-pull before consumer reads.
    { highWaterMark: 0 }
  );

  const nodeStream = new FromWhatWGReadableStream(
    { highWaterMark: 16 },
    whatwgStream
  );

  // Before reading/flowing, no data has been pulled by the Node stream.
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(pulls, 0);

  // Trigger a single read; Node pulls 1 chunk to satisfy highWaterMark (16 bytes) and pauses.
  const firstChunk = await new Promise((resolve, reject) => {
    nodeStream.once('error', reject);
    nodeStream.once('readable', () => {
      resolve(nodeStream.read(16));
    });
  });
  assert.equal(firstChunk.length, 16);
  assert.equal(firstChunk[0], 1);

  await new Promise((resolve) => setTimeout(resolve, 20));
  // Only 1-2 pulls happen (the read chunk + at most 1 refill to HWM=16), never all 10.
  assert.ok(pulls <= 2, `expected backpressure to limit pulls, got ${pulls}`);

  // Drain remaining chunks.
  const rest = await collectBytes(nodeStream);
  assert.equal(rest.length, 9 * 16);
  assert.equal(pulls, 11);
});

test('propagates errors from the WHATWG ReadableStream', async () => {
  const expectedError = new Error('upstream failure');
  const whatwgStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
    },
    pull() {
      throw expectedError;
    },
  });

  const nodeStream = new FromWhatWGReadableStream({}, whatwgStream);
  await assert.rejects(async () => {
    await collectBytes(nodeStream);
  }, (err) => err === expectedError);
});

test('cancels the underlying WHATWG stream when destroyed early', async () => {
  let cancelledReason = null;
  let cancelCalled = false;

  const whatwgStream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3, 4]));
    },
    cancel(reason) {
      cancelCalled = true;
      cancelledReason = reason;
    },
  });

  const nodeStream = new FromWhatWGReadableStream({}, whatwgStream);
  const abortError = new Error('consumer aborted');

  await new Promise((resolve) => {
    nodeStream.once('close', resolve);
    nodeStream.once('error', () => {});
    nodeStream.destroy(abortError);
  });

  assert.equal(cancelCalled, true);
  assert.equal(cancelledReason, abortError);
});

test('destroys stream on invalid chunk type in byte mode', async () => {
  const whatwgStream = new ReadableStream({
    start(controller) {
      controller.enqueue({ not: 'bytes' });
    },
  });

  const nodeStream = new FromWhatWGReadableStream({}, whatwgStream);
  await assert.rejects(
    async () => {
      await collectBytes(nodeStream);
    },
    { name: 'TypeError' }
  );
});

test('validates constructor argument and locked streams', () => {
  assert.throws(() => new FromWhatWGReadableStream({}, null), TypeError);
  assert.throws(() => new FromWhatWGReadableStream({}), TypeError);

  const lockedStream = new ReadableStream();
  lockedStream.getReader();
  assert.throws(
    () => new FromWhatWGReadableStream({}, lockedStream),
    TypeError
  );
});

test('works with local HTTP fetch response.body and pipeline', async () => {
  const payload = 'chunk-one|chunk-two|chunk-three';
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(payload);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}/`);
    assert.ok(response.body);

    const nodeStream = new FromWhatWGReadableStream({}, response.body);
    const received = [];
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        received.push(chunk);
        callback();
      },
    });

    await pipeline(nodeStream, sink);
    assert.equal(Buffer.concat(received).toString('utf8'), payload);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('supports ESM named import', async () => {
  const modUrl = pathToFileURL(
    path.resolve(__dirname, '../lib/index.js')
  ).href;
  const mod = await import(modUrl);
  assert.equal(mod.FromWhatWGReadableStream, FromWhatWGReadableStream);
});
