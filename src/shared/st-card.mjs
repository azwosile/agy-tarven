import { inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Extracts `tEXt` and `zTXt` chunks from a SillyTavern Character Card PNG buffer.
 */
export function extractPngTextChunks(buf) {
  const buffer = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('无效的 PNG 文件头');
  }
  const chunks = {};
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('latin1');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buffer.length) break;

    if (type === 'tEXt') {
      const payload = buffer.subarray(dataStart, dataEnd);
      const sep = payload.indexOf(0);
      if (sep > 0) {
        const key = payload.subarray(0, sep).toString('latin1').toLowerCase();
        const val = payload.subarray(sep + 1).toString('latin1');
        chunks[key] = val;
      }
    } else if (type === 'zTXt') {
      const payload = buffer.subarray(dataStart, dataEnd);
      const sep = payload.indexOf(0);
      if (sep > 0 && sep + 2 <= payload.length) {
        const key = payload.subarray(0, sep).toString('latin1').toLowerCase();
        const compressionMethod = payload[sep + 1];
        if (compressionMethod === 0) {
          try {
            chunks[key] = inflateSync(payload.subarray(sep + 2)).toString('latin1');
          } catch {
            // Skip malformed compressed chunk
          }
        }
      }
    }

    offset = dataEnd + 4; // skip 4-byte CRC
    if (type === 'IEND') break;
  }
  return chunks;
}

export function parseStCardPngBuffer(buffer) {
  const chunks = extractPngTextChunks(buffer);
  const rawBase64 = chunks.ccv3 || chunks.chara;
  if (!rawBase64) {
    throw new Error('PNG 文件中未包含 chara 或 ccv3 角色卡数据块');
  }
  const jsonText = Buffer.from(rawBase64.replace(/\s+/g, ''), 'base64').toString('utf8');
  const parsed = JSON.parse(jsonText);
  return normalizeStCard(parsed);
}

export function normalizeStCard(rawObj) {
  if (!rawObj || typeof rawObj !== 'object') {
    throw new Error('角色卡 JSON 结构无效');
  }
  const isWrapped = rawObj.data && typeof rawObj.data === 'object';
  const d = isWrapped ? rawObj.data : rawObj;
  const spec = rawObj.spec === 'chara_card_v3'
    ? 'ST V3'
    : (isWrapped ? 'ST V2' : 'ST JSON');

  const name = String(d.name || '未命名角色').trim();
  const description = String(d.description || d.personality || '导入角色设定。').trim();
  const personality = String(d.personality || '').trim();
  const scenario = String(d.scenario || '').trim();
  const systemPrompt = String(d.system_prompt || '').trim();
  const firstMes = String(d.first_mes || `“你好，我是${name}。”`).trim();
  const altGreetings = Array.isArray(d.alternate_greetings)
    ? d.alternate_greetings.map(s => String(s || '').trim()).filter(Boolean)
    : [];
  const greetings = [firstMes, ...altGreetings];

  const rawBookEntries = Array.isArray(d.character_book?.entries)
    ? d.character_book.entries
    : [];
  const lorebookEntries = rawBookEntries
    .filter(en => en && typeof en === 'object' && String(en.content || '').trim())
    .map((en, idx) => {
      const kws = Array.isArray(en.keys)
        ? en.keys.map(k => String(k || '').trim()).filter(Boolean)
        : [];
      const isAlways = Boolean(en.constant) || kws.length === 0;
      const body = String(en.content || '').trim();
      return {
        title: String(en.comment || en.name || `${name} 设定 ${idx + 1}`).trim(),
        type: isAlways ? 'always' : 'keyword',
        kws: isAlways ? [] : kws,
        on: en.enabled !== false,
        tok: Math.max(30, Math.round(body.length * 1.3)),
        body,
      };
    });

  return {
    spec,
    name,
    role: String(d.creator_notes || '').split('\n')[0].trim().slice(0, 28) || '导入角色',
    tag: spec,
    bio: description,
    personality,
    scenario,
    systemPrompt,
    greetings,
    lorebookEntries,
    tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 8) : [],
  };
}

/**
 * Helper used in tests and export: creates a minimal valid PNG containing a tEXt `chara` chunk.
 */
export function buildTestStCardPng(cardObj) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c >>> 0;
  }
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function makeChunk(type, dataBuf) {
    const typeBuf = Buffer.from(type, 'latin1');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(dataBuf.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, dataBuf])), 0);
    return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
  }
  // 1x1 transparent PNG IHDR + IDAT + tEXt(chara) + IEND
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01]);
  const b64 = Buffer.from(JSON.stringify(cardObj), 'utf8').toString('base64');
  const textPayload = Buffer.concat([Buffer.from('chara', 'latin1'), Buffer.from([0]), Buffer.from(b64, 'latin1')]);
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('tEXt', textPayload),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}
