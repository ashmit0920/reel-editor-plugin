// Minimal zip reading and writing, so installing never depends on an unzip tool being present
// (Windows, macOS and Linux all differ there). Plain zip only: stored or deflated entries, no
// zip64 (every file we handle is far below 4 GB), no encryption.
import { closeSync, openSync, readFileSync, statSync, writeSync } from "node:fs";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The entries of a zip archive: [{ name, method, size, csize, offset, mode }]. */
export function zipEntries(file) {
  const buf = readFileSync(file);
  // The end record sits in the last 64 KB + 22 bytes (it may carry a comment).
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      e = i;
      break;
    }
  }
  if (e < 0) throw new Error("not a zip archive");
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== CENTRAL) throw new Error("broken zip directory");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const external = buf.readUInt32LE(p + 38);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    out.push({ name, method, size, csize, offset, mode: external >>> 16 });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { buf, entries: out };
}

/** The bytes of one entry, checked against its stored size. */
export function readEntry(archive, entry) {
  const { buf } = archive;
  const at = entry.offset;
  if (buf.readUInt32LE(at) !== LOCAL) throw new Error(`broken zip entry ${entry.name}`);
  const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
  const raw = buf.subarray(start, start + entry.csize);
  const data = entry.method === 0 ? Buffer.from(raw) : entry.method === 8 ? inflateRawSync(raw) : null;
  if (!data) throw new Error(`unsupported zip method ${entry.method} for ${entry.name}`);
  if (data.length !== entry.size) throw new Error(`zip entry ${entry.name} has the wrong size`);
  return data;
}

/**
 * Write a zip. `files` is [{ name, data } | { name, file }], with an optional unix `mode`
 * (0o755 keeps a script runnable once unpacked). Deflates everything except media and fonts,
 * which do not shrink.
 */
export function writeZip(target, files) {
  const fd = openSync(target, "w");
  const central = [];
  let offset = 0;
  const put = (b) => {
    writeSync(fd, b);
    offset += b.length;
  };
  try {
    for (const f of files) {
      const data = f.data ?? readFileSync(f.file);
      const mode = f.mode ?? (f.file ? statSync(f.file).mode & 0o777 : 0o644);
      const store = /\.(mp4|mov|jpg|jpeg|png|woff2|zip|gz|onnx)$/i.test(f.name);
      const body = store ? data : deflateRawSync(data, { level: 9 });
      const crc = crc32(data);
      const name = Buffer.from(f.name.replaceAll("\\", "/"), "utf8");
      const local = Buffer.alloc(30);
      local.writeUInt32LE(LOCAL, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6); // names are UTF-8
      local.writeUInt16LE(store ? 0 : 8, 8);
      local.writeUInt32LE(0x00210000, 10); // a fixed date (1980-01-01), so builds are reproducible
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      const at = offset;
      put(local);
      put(name);
      put(body);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(CENTRAL, 0);
      c.writeUInt16LE((3 << 8) | 20, 4); // made on unix, so the mode below is read
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(store ? 0 : 8, 10);
      c.writeUInt32LE(0x00210000, 12);
      c.writeUInt32LE(crc, 16);
      c.writeUInt32LE(body.length, 20);
      c.writeUInt32LE(data.length, 24);
      c.writeUInt16LE(name.length, 28);
      c.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 38);
      c.writeUInt32LE(at, 42);
      central.push(Buffer.concat([c, name]));
    }
    const dirStart = offset;
    for (const c of central) put(c);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(EOCD, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - dirStart, 12);
    end.writeUInt32LE(dirStart, 16);
    put(end);
  } finally {
    closeSync(fd);
  }
  return { files: files.length, bytes: offset };
}
