// Bits: what the core sends is packed bit by bit, so a yes or no takes one bit and a number only as many as its
// range needs. A writer grows as it's written; a reader never throws on a short or broken run, it says so
// (isWhole), since bytes from someone else are never trusted.

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** How many bits hold a whole number from 0 to maximumNumber. */
export function bitCountFor(maximumNumber) {
  let bitCount = 1;
  while (bitCount < 32 && maximumNumber >= 2 ** bitCount) bitCount += 1;
  return bitCount;
}

/** A growing run of bits to write into, lowest bit first. */
export function createBitWriter(initialByteCount = 256) {
  let bytes = new Uint8Array(initialByteCount);
  let writtenBitCount = 0;
  const makeRoom = (bitCount) => {
    const neededByteCount = (writtenBitCount + bitCount + 7) >>> 3;
    if (neededByteCount <= bytes.length) return;
    const grown = new Uint8Array(Math.max(bytes.length * 2, neededByteCount));
    grown.set(bytes);
    bytes = grown;
  };
  const writer = {
    /** A whole number from 0, in bitCount bits (up to 32). */
    bits(givenNumber, bitCount) {
      makeRoom(bitCount);
      let leftNumber = givenNumber >>> 0;
      let leftBitCount = bitCount;
      while (leftBitCount > 0) {
        const usedBitCount = writtenBitCount & 7;
        const takenBitCount = Math.min(8 - usedBitCount, leftBitCount);
        bytes[writtenBitCount >>> 3] |= (leftNumber & ((1 << takenBitCount) - 1)) << usedBitCount;
        leftNumber >>>= takenBitCount;
        leftBitCount -= takenBitCount;
        writtenBitCount += takenBitCount;
      }
    },
    /** A yes or no, in one bit. */
    flag(isSet) {
      writer.bits(isSet ? 1 : 0, 1);
    },
    /** A whole number from 0 that's usually small: four bits at a time, each with one more saying whether more follow. */
    smallCount(givenCount) {
      let leftCount = givenCount >>> 0;
      for (;;) {
        const hasMore = leftCount > 15;
        writer.bits((leftCount & 15) | (hasMore ? 16 : 0), 5);
        if (!hasMore) return;
        leftCount >>>= 4;
      }
    },
    /** A whole number that may be below 0, in bitCount bits. */
    signed(givenNumber, bitCount) {
      writer.bits(givenNumber < 0 ? givenNumber + 2 ** bitCount : givenNumber, bitCount);
    },
    /** Short text: its length in bytes, then its UTF-8. */
    text(text) {
      const encoded = textEncoder.encode(text);
      writer.smallCount(encoded.length);
      for (const byte of encoded) writer.bits(byte, 8);
    },
    /** Everything written by another writer, bit for bit. */
    append(otherWriter) {
      const otherBytes = otherWriter.peek();
      let leftBitCount = otherWriter.bitCount;
      for (let byteIndex = 0; leftBitCount > 0; byteIndex += 1) {
        writer.bits(otherBytes[byteIndex], Math.min(8, leftBitCount));
        leftBitCount -= 8;
      }
    },
    /** How many bits are written. */
    get bitCount() {
      return writtenBitCount;
    },
    /** How many bytes they take. */
    get byteCount() {
      return (writtenBitCount + 7) >>> 3;
    },
    /** The bytes as they are now, not copied: read them before writing more. */
    peek: () => bytes,
    /** The bytes written, copied. */
    done: () => bytes.slice(0, (writtenBitCount + 7) >>> 3),
    /** Empties it, to write again without making a new one. */
    reset() {
      bytes.fill(0, 0, (writtenBitCount + 7) >>> 3);
      writtenBitCount = 0;
    },
  };
  return writer;
}

/** Reads a run of bits from firstByteIndex on. A read past the end answers 0 and isWhole turns false: check it once, after reading. */
export function createBitReader(bytes, firstByteIndex = 0) {
  const endBitCount = bytes.length * 8;
  let readBitCount = firstByteIndex * 8;
  let isWhole = true;
  const reader = {
    bits(bitCount) {
      if (readBitCount + bitCount > endBitCount) {
        isWhole = false;
        readBitCount = endBitCount;
        return 0;
      }
      let readNumber = 0;
      let placedBitCount = 0;
      while (placedBitCount < bitCount) {
        const usedBitCount = readBitCount & 7;
        const takenBitCount = Math.min(8 - usedBitCount, bitCount - placedBitCount);
        readNumber += ((bytes[readBitCount >>> 3] >>> usedBitCount) & ((1 << takenBitCount) - 1)) * 2 ** placedBitCount;
        placedBitCount += takenBitCount;
        readBitCount += takenBitCount;
      }
      return readNumber;
    },
    flag: () => reader.bits(1) === 1,
    /** Marks what's read as broken: what follows can't be trusted. */
    fail() {
      isWhole = false;
      readBitCount = endBitCount;
    },
    smallCount() {
      let readCount = 0;
      for (let placedBitCount = 0; placedBitCount < 32; placedBitCount += 4) {
        const groupNumber = reader.bits(5);
        readCount += (groupNumber & 15) * 2 ** placedBitCount;
        if (!(groupNumber & 16)) return readCount;
      }
      isWhole = false;
      return 0;
    },
    signed(bitCount) {
      const readNumber = reader.bits(bitCount);
      return readNumber >= 2 ** (bitCount - 1) ? readNumber - 2 ** bitCount : readNumber;
    },
    /** Text of up to maximumByteCount bytes; longer, and the run is broken. */
    text(maximumByteCount = 255) {
      const byteCount = reader.smallCount();
      if (byteCount > maximumByteCount || readBitCount + byteCount * 8 > endBitCount) {
        isWhole = false;
        readBitCount = endBitCount;
        return "";
      }
      const encoded = new Uint8Array(byteCount);
      for (let index = 0; index < byteCount; index += 1) encoded[index] = reader.bits(8);
      return textDecoder.decode(encoded);
    },
    /** How many bits have been read, counted from the start of the bytes. */
    get readBitCount() {
      return readBitCount;
    },
    /** Carries on reading from a bit counted from the start of the bytes: for stepping over a part by its length. */
    skipTo(bitCount) {
      if (bitCount > endBitCount || bitCount < readBitCount) isWhole = false;
      else readBitCount = bitCount;
    },
    /** Whether every read so far was there. */
    get isWhole() {
      return isWhole;
    },
  };
  return reader;
}
