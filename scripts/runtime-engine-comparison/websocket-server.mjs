// Minimal dependency-free WebSocket endpoint for the comparison loopback bridge.
// It implements the small RFC6455 subset needed by Godot WebSocketPeer: text frames,
// ping/pong, close, and masked client packets. No production service uses this file.

import { createHash, randomBytes } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

function encodeFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function encodeControl(opcode, payload = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload]);
}

class SocketDecoder {
  constructor(socket, client) {
    this.socket = socket;
    this.client = client;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = 0;
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      if (this.buffer.length < 2) return;
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < offset + 2) return;
        len = this.buffer.readUInt16BE(offset); offset += 2;
      } else if (len === 127) {
        if (this.buffer.length < offset + 8) return;
        const big = this.buffer.readBigUInt64BE(offset); offset += 8;
        if (big > BigInt(32 * 1024 * 1024)) return this.client.close(1009, 'frame too large');
        len = Number(big);
      }
      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + len) return;
      let payload = this.buffer.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      this.buffer = this.buffer.subarray(offset + maskLen + len);
      if (opcode === 0x8) {
        this.client.close();
        return;
      }
      if (opcode === 0x9) {
        this.socket.write(encodeControl(0xA, payload));
        continue;
      }
      if (opcode === 0xA) continue;
      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) this.client._message(payload);
        else {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
        }
        continue;
      }
      if (opcode === 0x0 && this.fragmentOpcode) {
        this.fragments.push(payload);
        if (fin) {
          this.client._message(Buffer.concat(this.fragments));
          this.fragments = [];
          this.fragmentOpcode = 0;
        }
      }
    }
  }
}

export function attachWebSocketServer(server, path, onConnection) {
  server.on('upgrade', (request, socket) => {
    if (!request.url || !request.url.startsWith(path)) {
      socket.destroy();
      return;
    }
    const key = request.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(key)}`,
      ...(request.headers['sec-websocket-protocol'] ? [`Sec-WebSocket-Protocol: ${request.headers['sec-websocket-protocol'].split(',')[0]}`] : []),
      '',
      '',
    ].join('\r\n'));
    socket.setNoDelay(true);
    const client = {
      id: randomBytes(8).toString('hex'),
      socket,
      request,
      open: true,
      send(value) {
        if (!this.open) return false;
        socket.write(encodeFrame(typeof value === 'string' ? value : JSON.stringify(value)));
        return true;
      },
      close(code = 1000, reason = '') {
        if (!this.open) return;
        this.open = false;
        const reasonBytes = Buffer.from(reason);
        const payload = Buffer.alloc(2 + reasonBytes.length);
        payload.writeUInt16BE(code, 0);
        reasonBytes.copy(payload, 2);
        try { socket.write(encodeControl(0x8, payload)); } catch (_) {}
        socket.end();
      },
      _message(payload) {
        if (this.onMessage) this.onMessage(payload.toString('utf8'));
      },
    };
    const decoder = new SocketDecoder(socket, client);
    socket.on('data', (chunk) => {
      try { decoder.push(chunk); } catch (_) { client.close(1002, 'protocol error'); }
    });
    socket.on('close', () => {
      client.open = false;
      if (client.onClose) client.onClose();
    });
    socket.on('error', () => {
      client.open = false;
      if (client.onClose) client.onClose();
    });
    onConnection(client);
  });
}
