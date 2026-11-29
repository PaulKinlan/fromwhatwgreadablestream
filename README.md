# Make a Node Readable stream from a WHATWG ReadableStream

Wraps a WHATWG `ReadableStream` (such as `fetch` `response.body`) as a Node.js `stream.Readable` with backpressure, error propagation, and stream cancellation support.

> Note: Node.js 20+ also provides built-in `Readable.fromWeb(readableStream)`. This package provides a compatible `Readable` subclass (`FromWhatWGReadableStream`) that works with any WHATWG-style stream exposing `getReader()`.

## Requirements

- Node.js `>=20.0.0`

## Installation

```sh
npm install fromwhatwgreadablestream
```

## Example usage

```js
const { FromWhatWGReadableStream } = require('fromwhatwgreadablestream');

async function pipeResponse(url, destinationStream) {
  const response = await fetch(url);
  const stream = new FromWhatWGReadableStream({}, response.body);
  stream.pipe(destinationStream, { end: true });
}
```

You can also omit `options` or pass `objectMode: true` for object streams:

```js
const stream = new FromWhatWGReadableStream(whatwgReadableStream);
const objectStream = new FromWhatWGReadableStream({ objectMode: true }, objectWhatwgStream);
```

## Development

```sh
npm run check
npm test
```
