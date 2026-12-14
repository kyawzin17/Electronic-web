
export function intelHexToProgram(hex: string): Uint16Array {
  const bytes = new Map<number, number>();

  let upperAddress = 0;
  let eofFound = false;

  for (const [lineIndex, raw] of hex.split(/\r?\n/).entries()) {
    const line = raw.trim();

    if (!line) continue;

    if (eofFound) {
      throw new Error(
        `Unexpected data after Intel HEX EOF at line ${lineIndex + 1}.`,
      );
    }

    if (!line.startsWith(":")) {
      throw new Error(
        `Invalid Intel HEX record at line ${lineIndex + 1}.`,
      );
    }

    const text = line.slice(1);

    // Each HEX byte must contain exactly two hexadecimal characters.
    if (
      text.length < 10 ||
      text.length % 2 !== 0 ||
      !/^[0-9a-fA-F]+$/.test(text)
    ) {
      throw new Error(
        `Malformed Intel HEX record at line ${lineIndex + 1}.`,
      );
    }

    // Convert HEX pairs into numeric bytes.
    const values: number[] = [];

    for (let i = 0; i < text.length; i += 2) {
      values.push(
        Number.parseInt(text.slice(i, i + 2), 16),
      );
    }

    const count = values[0];
    const address = values[1] * 0x100 + values[2];
    const type = values[3];

    // A record contains:
    // 1 byte count + 2 bytes address + 1 byte type
    // + N data bytes + 1 byte checksum.
    const expectedLength = count + 5;

    if (values.length !== expectedLength) {
      throw new Error(
        `Intel HEX byte count mismatch at line ${lineIndex + 1}.`,
      );
    }

    const data = values.slice(4, 4 + count);
    const checksum = values[values.length - 1];

    // Validate the Intel HEX checksum.
    const checksumSum = values.reduce(
      (sum, value) => (sum + value) & 0xff,
      0,
    );

    if (checksumSum !== 0 || checksum > 0xff) {
      throw new Error(
        `Intel HEX checksum mismatch at line ${lineIndex + 1}.`,
      );
    }

    switch (type) {
      // Data Record
      case 0x00: {
        const baseAddress = upperAddress + address;

        for (let i = 0; i < data.length; i++) {
          const currentAddress = baseAddress + i;

          if (!Number.isSafeInteger(currentAddress)) {
            throw new Error(
              `Invalid Intel HEX memory address at line ${lineIndex + 1}.`,
            );
          }

          // Prevent conflicting overlapping data records.
          const existingValue = bytes.get(currentAddress);
          const newValue = data[i];

          if (
            existingValue !== undefined &&
            existingValue !== newValue
          ) {
            throw new Error(
              `Conflicting Intel HEX data at address 0x${currentAddress.toString(16)}.`,
            );
          }

          bytes.set(currentAddress, newValue);
        }

        break;
      }

      // End Of File Record
      case 0x01: {
        if (count !== 0 || address !== 0) {
          throw new Error(
            `Invalid Intel HEX EOF record at line ${lineIndex + 1}.`,
          );
        }

        eofFound = true;
        break;
      }

      // Extended Segment Address Record
      case 0x02: {
        if (count !== 2 || address !== 0) {
          throw new Error(
            `Invalid Intel HEX segment address record at line ${lineIndex + 1}.`,
          );
        }

        upperAddress =
          (data[0] * 0x100 + data[1]) * 0x10;

        break;
      }

      // Start Segment Address Record
      case 0x03: {
        if (count !== 4 || address !== 0) {
          throw new Error(
            `Invalid Intel HEX start segment address record at line ${lineIndex + 1}.`,
          );
        }

        // Not required for AVR program loading.
        break;
      }

      // Extended Linear Address Record
      case 0x04: {
        if (count !== 2 || address !== 0) {
          throw new Error(
            `Invalid Intel HEX linear address record at line ${lineIndex + 1}.`,
          );
        }

        upperAddress =
          (data[0] * 0x100 + data[1]) * 0x10000;

        break;
      }

      // Start Linear Address Record
      case 0x05: {
        if (count !== 4 || address !== 0) {
          throw new Error(
            `Invalid Intel HEX start linear address record at line ${lineIndex + 1}.`,
          );
        }

        // Not required for AVR program loading.
        break;
      }

      // Unsupported Record Type
      default: {
        throw new Error(
          `Unsupported Intel HEX record type 0x${type.toString(16)} at line ${lineIndex + 1}.`,
        );
      }
    }
  }

  // A valid Intel HEX file must contain an EOF record.
  if (!eofFound) {
    throw new Error("Intel HEX EOF record is missing.");
  }

  // Return an empty program if there is no data.
  if (bytes.size === 0) {
    return new Uint16Array(0);
  }

  // Find the highest memory address without spreading Map keys.
  let maxAddress = 0;

  for (const address of bytes.keys()) {
    if (address > maxAddress) {
      maxAddress = address;
    }
  }

  // Two bytes are combined into one 16-bit program word.
  const programLength = Math.ceil((maxAddress + 1) / 2);

  if (
    !Number.isSafeInteger(programLength) ||
    programLength <= 0
  ) {
    throw new Error("Invalid Intel HEX program size.");
  }

  let program: Uint16Array;

  try {
    program = new Uint16Array(programLength);
  } catch {
    throw new Error(
      "Intel HEX program is too large to fit in memory.",
    );
  }

  // Convert Intel HEX bytes into AVR 16-bit program words.
  for (const [address, value] of bytes) {
    const wordIndex = Math.floor(address / 2);

    if ((address & 1) === 0) {
      // Even address: Low Byte
      program[wordIndex] = value;
    } else {
      // Odd address: High Byte
      program[wordIndex] |= value << 8;
    }
  }

  return program;
}

// export function intelHexToProgram(hex: string): Uint16Array {
//   const bytes = new Map<number, number>();
//   let upperAddress = 0;
//   for (const raw of hex.split(/\r?\n/)) {
//     const line = raw.trim();
//     if (!line) continue;
//     if (!line.startsWith(":")) throw new Error("Invalid Intel HEX record.");
//     const text = line.slice(1);
//     if (text.length < 10 || text.length % 2 !== 0) throw new Error("Malformed Intel HEX record.");
//     const values: number[] = [];
//     for (let i = 0; i < text.length; i += 2) values.push(parseInt(text.slice(i, i + 2), 16));
//     if (values.some(Number.isNaN)) throw new Error("Invalid Intel HEX byte.");
//     const count = values[0];
//     const address = (values[1] << 8) | values[2];
//     const type = values[3];
//     const data = values.slice(4, 4 + count);
//     if (values.slice(0, 4 + count + 1).reduce((a, b) => (a + b) & 0xff, 0) !== 0) {
//       throw new Error("Intel HEX checksum mismatch.");
//     }
//     if (type === 0x00) {
//       const base = upperAddress + address;
//       data.forEach((value, index) => bytes.set(base + index, value));
//     } else if (type === 0x01) break;
//     else if (type === 0x02 && data.length === 2) upperAddress = ((data[0] << 8) | data[1]) << 4;
//     else if (type === 0x04 && data.length === 2) upperAddress = ((data[0] << 8) | data[1]) << 16;
//   }
//   if (bytes.size === 0) return new Uint16Array(0);
//   const max = Math.max(...bytes.keys());
//   const program = new Uint16Array(Math.ceil((max + 1) / 2));
//   for (const [address, value] of bytes) {
//     const word = Math.floor(address / 2);
//     if ((address & 1) === 0) program[word] = value;
//     else program[word] |= value << 8;
//   }
//   return program;
// }
