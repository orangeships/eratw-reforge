import { gzipSync } from "node:zlib";
function i32(value: number): Buffer {
  const data = Buffer.alloc(4);
  data.writeInt32LE(value);
  return data;
}

function u32(value: number): Buffer {
  const data = Buffer.alloc(4);
  data.writeUInt32LE(value);
  return data;
}

function i64(value: bigint): Buffer {
  const data = Buffer.alloc(8);
  data.writeBigInt64LE(value);
  return data;
}

function dotNetString(value: string): Buffer {
  const body = Buffer.from(value, "utf16le");
  const prefix: number[] = [];
  let length = body.length;
  do {
    let byte = length & 0x7f;
    length >>>= 7;
    if (length > 0) byte |= 0x80;
    prefix.push(byte);
  } while (length > 0);
  return Buffer.concat([Buffer.from(prefix), body]);
}

function compact(value: number): Buffer {
  if (value >= 0 && value <= 0xcf) return Buffer.from([value]);
  return Buffer.concat([Buffer.from([0xd1]), i32(value)]);
}

function scalarInt(name: string, value: number): Buffer {
  return Buffer.concat([Buffer.from([0x00]), dotNetString(name), compact(value)]);
}

function scalarString(name: string, value: string): Buffer {
  return Buffer.concat([Buffer.from([0x10]), dotNetString(name), dotNetString(value)]);
}

function intArray(name: string, length: number, values: Array<[number, number]>): Buffer {
  const chunks = [Buffer.from([0x01]), dotNetString(name), i32(length)];
  let cursor = 0;
  for (const [index, value] of values) {
    if (index > cursor) chunks.push(Buffer.from([0xf0]), compact(index - cursor));
    chunks.push(compact(value));
    cursor = index + 1;
  }
  chunks.push(Buffer.from([0xff]));
  return Buffer.concat(chunks);
}

export function eraFixture(code = 7153n, version = 0n, zip = true): Buffer {
  const payload = Buffer.concat([
    Buffer.from([0x00]),
    i64(code),
    i64(version),
    dotNetString("第8日 测试"),
    i64(2n),
    scalarInt("NO", 0), intArray("BASE", 100, [[0, 800]]), scalarString("NAME", "主角"), Buffer.from([0xfe]),
    scalarInt("NO", 1), scalarString("NAME", "灵梦"), intArray("CFLAG", 400, [[2, 18_504]]), Buffer.from([0xfe]),
    intArray("TIME", 20, [[0, 600]]), intArray("MONEY", 10, [[0, 3456]]), intArray("DAY", 20, [[0, 8]]), Buffer.from([0xff]),
    Buffer.from([0x22]), dotNetString("DT_LOG"), dotNetString("<schema />"), dotNetString("<data />"),
    Buffer.from([0xff]),
  ]);
  const header = Buffer.concat([
    Buffer.from([0x89, 0x45, 0x52, 0x41, 0x5a, 0x49, 0x50, 0x0a]),
    u32(1808),
    u32(0),
  ]);
  if (!zip) header.set([0x0d, 0x0a, 0x1a], 4);
  return Buffer.concat([header, zip ? gzipSync(payload) : payload]);
}
