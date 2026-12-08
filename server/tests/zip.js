import { crc32, inflateRawSync } from 'node:zlib';

/** Cere exportul și păstrează corpul ca Buffer: `const res = await downloadZip(agent, '/api/export')`. */
export function downloadZip(agent, url) {
  return agent.get(url).buffer().parse((res, cb) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk)).on('end', () => cb(null, Buffer.concat(chunks)));
  });
}

/**
 * Citește o arhivă ZIP din memorie, după directorul central de la finalul ei.
 * Aruncă dacă arhiva este trunchiată sau dacă un fișier nu corespunde sumei CRC.
 * @returns {Map<string, Buffer>} conținutul după numele intrării
 */
export function readZip(zip) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error('Arhivă ZIP incompletă.');
  const entries = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('Director ZIP invalid.');
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + zip.readUInt32LE(at + 20));
    const content = zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(raw) : raw;
    if (crc32(content) !== zip.readUInt32LE(at + 16)) throw new Error(`CRC greșit: ${name}`);
    if (entries.has(name)) throw new Error(`Intrare dublă: ${name}`);
    entries.set(name, content);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}
