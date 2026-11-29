'use strict';

const { Readable } = require('node:stream');

/**
 * Wraps a WHATWG ReadableStream as a Node.js Readable stream with
 * backpressure, error propagation, and cancellation on destroy.
 */
class FromWhatWGReadableStream extends Readable {
  /**
   * @param {import('node:stream').ReadableOptions | ReadableStream} [options]
   * @param {ReadableStream} [whatwgStream]
   */
  constructor(options, whatwgStream) {
    let streamOptions = options;
    let sourceStream = whatwgStream;

    if (
      sourceStream === undefined &&
      streamOptions &&
      typeof streamOptions.getReader === 'function'
    ) {
      sourceStream = streamOptions;
      streamOptions = undefined;
    }

    super(streamOptions);

    if (!sourceStream || typeof sourceStream.getReader !== 'function') {
      throw new TypeError(
        'Expected a WHATWG ReadableStream with a getReader() method'
      );
    }

    this._reader = sourceStream.getReader();
    this._reading = false;
    this._needMore = false;
    this._ended = false;
    this._errored = false;
  }

  /**
   * Normalizes a chunk from the WHATWG reader for Node.js Readable.push().
   * @param {unknown} value
   */
  _formatChunk(value) {
    if (this.readableObjectMode) {
      return value;
    }

    if (typeof value === 'string' || value instanceof Uint8Array) {
      return value;
    }

    if (value instanceof ArrayBuffer) {
      return Buffer.from(value);
    }

    if (ArrayBuffer.isView(value)) {
      return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    }

    throw new TypeError(
      `Expected chunk to be a string, Buffer, Uint8Array, ArrayBuffer, or ArrayBufferView; received ${
        value === null ? 'null' : typeof value
      }`
    );
  }

  _read() {
    this._needMore = true;
    if (this._reading || this._ended || this.destroyed) {
      return;
    }
    this._pump();
  }

  async _pump() {
    this._reading = true;
    try {
      while (this._needMore && !this._ended && !this.destroyed) {
        this._needMore = false;
        const { value, done } = await this._reader.read();

        if (this.destroyed || this._ended) {
          return;
        }

        if (done) {
          this._ended = true;
          this.push(null);
          return;
        }

        const chunk = this._formatChunk(value);
        if (chunk === null) {
          this._ended = true;
          this.push(null);
          return;
        }

        if (this.push(chunk)) {
          this._needMore = true;
        }
      }
    } catch (err) {
      this._errored = true;
      if (!this.destroyed) {
        this.destroy(err);
      }
    } finally {
      this._reading = false;
      if (this._needMore && !this._ended && !this.destroyed) {
        this._pump();
      }
    }
  }

  _destroy(err, callback) {
    if (this._ended || this._errored) {
      try {
        this._reader.releaseLock();
      } catch {
        // Ignore if lock was already released.
      }
      callback(err);
      return;
    }

    this._ended = true;
    Promise.resolve(this._reader.cancel(err)).then(
      () => callback(err),
      () => callback(err)
    );
  }
}

module.exports = {
  FromWhatWGReadableStream,
};
