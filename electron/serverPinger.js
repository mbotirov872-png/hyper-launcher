const net = require('net');

function writeVarInt(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let temp = v & 0x7f;
    v >>>= 7;
    if (v !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function readVarInt(buffer, offset = 0) {
  let numRead = 0;
  let result = 0;
  let read;
  do {
    if (offset + numRead >= buffer.length) return null;
    read = buffer[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead++;
    if (numRead > 5) throw new Error('VarInt too big');
  } while ((read & 0x80) !== 0);
  return { value: result, size: numRead };
}

function createPacket(packetId, dataBuffers = []) {
  const idBuf = writeVarInt(packetId);
  const payload = Buffer.concat([idBuf, ...dataBuffers]);
  const lengthBuf = writeVarInt(payload.length);
  return Buffer.concat([lengthBuf, payload]);
}

function parseMotd(description) {
  if (!description) return '';
  if (typeof description === 'string') {
    return description.replace(/§[0-9a-fk-or]/gi, '').trim();
  }
  let text = description.text || '';
  if (Array.isArray(description.extra)) {
    text += description.extra.map((part) => parseMotd(part)).join('');
  }
  return text.replace(/§[0-9a-fk-or]/gi, '').trim();
}

function pingMinecraftServer(host, port = 25565, timeoutMs = 3500) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    let chunks = Buffer.alloc(0);
    let expectedLength = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.on('timeout', () => {
      finish({ online: false, error: 'Timeout', latency: null });
    });

    socket.on('error', (err) => {
      finish({ online: false, error: err.message || 'Unreachable', latency: null });
    });

    socket.connect(port, host, () => {
      const hostBuf = Buffer.from(host, 'utf8');
      const hostLen = writeVarInt(hostBuf.length);
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port, 0);
      const protocolBuf = writeVarInt(765); // MC 1.20.4+ compatible SLP
      const nextStateBuf = writeVarInt(1);

      const handshake = createPacket(0x00, [
        protocolBuf,
        hostLen,
        hostBuf,
        portBuf,
        nextStateBuf
      ]);
      const statusRequest = createPacket(0x00);

      socket.write(Buffer.concat([handshake, statusRequest]));
    });

    socket.on('data', (chunk) => {
      chunks = Buffer.concat([chunks, chunk]);
      try {
        if (expectedLength === null) {
          const lenVar = readVarInt(chunks, 0);
          if (!lenVar) return;
          expectedLength = lenVar.value + lenVar.size;
        }
        if (chunks.length < expectedLength) return;

        let offset = 0;
        const packetLen = readVarInt(chunks, offset);
        offset += packetLen.size;
        const packetId = readVarInt(chunks, offset);
        offset += packetId.size;
        if (packetId.value !== 0x00) {
          return finish({ online: false, error: 'Invalid packet', latency: null });
        }
        const jsonLen = readVarInt(chunks, offset);
        if (!jsonLen) return;
        offset += jsonLen.size;
        const jsonStr = chunks.subarray(offset, offset + jsonLen.value).toString('utf8');
        const data = JSON.parse(jsonStr);

        finish({
          online: true,
          latency: Date.now() - start,
          players: {
            online: data.players?.online ?? 0,
            max: data.players?.max ?? 0
          },
          version: data.version?.name || '',
          motd: parseMotd(data.description),
          favicon: data.favicon || null
        });
      } catch (err) {
        finish({ online: false, error: err.message, latency: null });
      }
    });
  });
}

module.exports = { pingMinecraftServer };
