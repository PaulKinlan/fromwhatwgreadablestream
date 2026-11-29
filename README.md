# fromwhatwgreadablestream

Wraps a WHATWG `ReadableStream` (such as `fetch` `response.body`) as a Node.js `stream.Readable` with backpressure, chunk normalization, error propagation, and reader cancellation on destroy.

- **npm package:** [fromwhatwgreadablestream](https://www.npmjs.com/package/fromwhatwgreadablestream)

> **Note:** Node.js 20+ includes built-in `Readable.fromWeb(readableStream)`. This package provides a compatible `Readable` subclass (`FromWhatWGReadableStream`) that works with any WHATWG-style stream exposing `getReader()`.

## Features

- **Flexible constructor signature:** Accepts `(options, whatwgStream)` or `(whatwgStream)` directly.
- **Backpressure-aware pumping:** Pulls from `whatwgStream.getReader()` only when downstream consumers request data via `_read()`.
- **Chunk normalization:** Passes through `string` and `Uint8Array`, converts `ArrayBuffer` and `ArrayBufferView` chunks to `Buffer`, and supports `objectMode: true` streams verbatim.
- **Clean teardown:** Releases reader locks after completion/error and cancels active readers when `.destroy()` is called.

## Requirements

- Node.js `>=20.0.0`

## Installation

```sh
npm install fromwhatwgreadablestream
```

## Usage

```js
const { FromWhatWGReadableStream } = require('fromwhatwgreadablestream');

async function pipeResponse(url, destinationStream) {
  const response = await fetch(url);
  const stream = new FromWhatWGReadableStream({}, response.body);
  stream.pipe(destinationStream, { end: true });
}
```

Pass a stream directly without options, or enable `objectMode` for object streams:

```js
const stream = new FromWhatWGReadableStream(whatwgReadableStream);
const objectStream = new FromWhatWGReadableStream({ objectMode: true }, objectWhatwgStream);
```

## Development

```sh
npm run check
npm test
```

- `npm run check` — Syntax-check `lib/index.js` and `test/index.js` with `node --check`
- `npm test` — Run unit tests (`node --test test/index.js`)

## Project Layout

- `lib/index.js` — `FromWhatWGReadableStream` implementation
- `test/index.js` — `node:test` test suite
- `LICENCE` — Apache License 2.0 text

## License

Licensed under the [Apache License 2.0](LICENCE).
