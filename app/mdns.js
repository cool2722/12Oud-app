'use strict';
// Tiny mDNS responder: makes http://<hostname>.local work on iPhones, Macs, Windows 10/11 and most
// modern phones, so nobody has to type an IP address. Fails quietly if it cannot start.
const dgram = require('dgram');

const GROUP = '224.0.0.251', PORT = 5353;

function readName(buf, off) {
  const labels = []; let jumped = false, next = off, guard = 0;
  for (;;) {
    if (off >= buf.length || guard++ > 20) throw new Error('bad name');
    const len = buf[off];
    if (len === 0) { if (!jumped) next = off + 1; break; }
    if ((len & 0xc0) === 0xc0) { const ptr = ((len & 0x3f) << 8) | buf[off + 1]; if (!jumped) next = off + 2; jumped = true; off = ptr; continue; }
    labels.push(buf.toString('utf8', off + 1, off + 1 + len)); off += 1 + len;
    if (!jumped) next = off;
  }
  return { name: labels.join('.'), next };
}
function encodeName(name) {
  const parts = name.split('.').filter(Boolean);
  return Buffer.concat([...parts.map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])), Buffer.from([0])]);
}
function answer(fqdn, ip, id, question) {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(id, 0); head.writeUInt16BE(0x8400, 2);
  head.writeUInt16BE(question ? 1 : 0, 4); head.writeUInt16BE(1, 6);
  const rr = Buffer.alloc(10); rr.writeUInt16BE(1, 0); rr.writeUInt16BE(0x8001, 2); rr.writeUInt32BE(4500, 4); rr.writeUInt16BE(4, 8);
  const addr = Buffer.from(ip.split('.').map(Number));
  return Buffer.concat([head, question || Buffer.alloc(0), encodeName(fqdn), rr, addr]);
}
const sameSubnet = (a, b, mask) => { const n = (x) => x.split('.').reduce((t, o) => (t << 8) + Number(o), 0) >>> 0; return (n(a) & n(mask)) === (n(b) & n(mask)); };

function start(hostname, getIfaces, log) {
  const fqdn = (hostname + '.local').toLowerCase();
  let sock;
  try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch (e) { log('mDNS unavailable: ' + e.message); return null; }
  const joined = new Set();
  const join = () => {
    for (const i of getIfaces()) {
      if (joined.has(i.address)) continue;
      try { sock.addMembership(GROUP, i.address); joined.add(i.address); } catch (e) { /* interface cannot do multicast */ }
    }
  };
  const announce = () => {
    for (const i of getIfaces()) {
      try { sock.setMulticastInterface(i.address); sock.send(answer(fqdn, i.address, 0, null), PORT, GROUP); } catch (e) { /* ignore */ }
    }
  };
  sock.on('error', (e) => { log('mDNS (12oud.local name) not available: ' + e.message); try { sock.close(); } catch (x) { /* ignore */ } });
  sock.on('message', (msg, rinfo) => {
    try {
      if (msg.length < 12 || (msg.readUInt16BE(2) & 0x8000)) return; // ignore responses
      const qd = msg.readUInt16BE(4); let off = 12, want = false, unicast = false, qStart = 12, qEnd = 12;
      for (let k = 0; k < qd; k++) {
        const s = off; const { name, next } = readName(msg, off); off = next;
        if (off + 4 > msg.length) return;
        const type = msg.readUInt16BE(off), cls = msg.readUInt16BE(off + 2); off += 4;
        if (name.toLowerCase() === fqdn && (type === 1 || type === 255)) { want = true; qStart = s; qEnd = off; if (cls & 0x8000) unicast = true; }
      }
      if (!want) return;
      const ifs = getIfaces(); if (!ifs.length) return;
      const hit = ifs.find((i) => sameSubnet(i.address, rinfo.address, i.netmask)) || ifs[0];
      if (rinfo.port !== PORT) sock.send(answer(fqdn, hit.address, msg.readUInt16BE(0), msg.subarray(qStart, qEnd)), rinfo.port, rinfo.address); // legacy resolver
      else if (unicast) sock.send(answer(fqdn, hit.address, 0, null), rinfo.port, rinfo.address);
      else { sock.setMulticastInterface(hit.address); sock.send(answer(fqdn, hit.address, 0, null), PORT, GROUP); }
    } catch (e) { /* malformed packet */ }
  });
  sock.bind(PORT, () => {
    try { sock.setMulticastTTL(255); sock.setMulticastLoopback(true); } catch (e) { /* ignore */ }
    join(); announce(); setTimeout(announce, 1000);
    const t = setInterval(() => { join(); announce(); }, 30 * 60000); t.unref();
  });
  return { fqdn, close: () => { try { sock.close(); } catch (e) { /* ignore */ } } };
}
module.exports = { start };