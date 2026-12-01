import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo, type Socket, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecureContext, createServer as createTlsServer, TLSSocket } from "node:tls";
import { test } from "node:test";
import { Attribute, BerReader, BerWriter, BindRequest, SearchRequest } from "ldapts";
import { ldap } from "../src/directory.js";
import { defaultSettings } from "../src/validation.js";

const openssl = ["openssl", ...(process.platform === "win32" ? ["C:/Program Files/Git/usr/bin/openssl.exe"] : [])]
  .find(binary => spawnSync(binary, ["version"], { windowsHide: true }).status === 0);
const baseDN = "DC=kurum,DC=example";
const bindDN = `CN=Kasa,${baseDN}`;
const userDN = `CN=Ornek,${baseDN}`;
const guid = Buffer.from("00112233445566778899aabbccddeeff", "hex");

function packet(id: number, operation: number, write: (frame: BerWriter) => void) {
  const frame = new BerWriter();
  frame.startSequence();
  frame.writeInt(id);
  frame.startSequence(operation);
  write(frame);
  frame.endSequence();
  frame.endSequence();
  return frame.buffer;
}
const result = (id: number, operation: number, status = 0) => packet(id, operation, frame => {
  frame.writeEnumeration(status);
  frame.writeString("");
  frame.writeString("");
});

function peer(socket: Socket, upgrade?: (socket: Socket) => void) {
  let pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  socket.on("error", () => undefined);
  function data(chunk: Buffer) {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length) {
      const reader = new BerReader(pending);
      if (!reader.readSequence() || reader.remain < reader.length) return;
      const size = reader.offset + reader.length;
      const messageId = reader.readInt()!;
      const operation = reader.readSequence();
      if (operation === 0x60) {
        const request = new BindRequest({ messageId });
        request.parse(reader, []);
        const permitted = request.dn === bindDN && request.password === "fixture-bind-secret" ||
          request.dn === userDN && request.password === "fixture-user-secret";
        socket.write(result(messageId, 0x61, permitted ? 0 : 49));
      } else if (operation === 0x63) {
        const request = new SearchRequest({ messageId });
        request.parse(reader, []);
        const attributes = request.scope === "base" ? { objectClass: ["domain"] } : {
          objectClass: ["user"], sAMAccountName: ["ornek.hesap"], displayName: ["Örnek Hesap"],
          givenName: ["Örnek"], sn: ["Hesap"], department: ["Finans"], userAccountControl: ["512"], objectGUID: [guid],
        };
        socket.write(packet(messageId, 0x64, frame => {
          frame.writeString(request.scope === "base" ? request.baseDN : userDN);
          frame.startSequence();
          for (const [type, values] of Object.entries(attributes)) {
            if (values) new Attribute({ type, values }).write(frame);
          }
          frame.endSequence();
        }));
        socket.write(result(messageId, 0x65));
      } else if (operation === 0x77 && upgrade) {
        socket.removeListener("data", data);
        socket.write(result(messageId, 0x78), () => upgrade(socket));
        return;
      } else if (operation === 0x42) {
        socket.end();
        return;
      } else {
        socket.destroy();
        return;
      }
      pending = pending.subarray(size);
    }
  }
  socket.on("data", data);
}

test("LDAP istemcisi LDAPS, StartTLS, sertifika adı ve yedek sunucu davranışları", { skip: !openssl, timeout: 25000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "kurum-kasa-ldap-"));
  const files = ["ca.key", "ca.crt", "ldap.key", "ldap.csr", "ldap.crt", "ldap.ext", "ca.srl"];
  const servers: Server[] = [];
  const sockets = new Set<Socket>();
  async function listen(server: Server) {
    servers.push(server);
    server.on("connection", socket => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return (server.address() as AddressInfo).port;
  }
  try {
    const run = (...args: string[]) => execFileSync(openssl!, args, { cwd: folder, stdio: "ignore", windowsHide: true });
    run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=Kurum Kasa Test CA",
      "-addext", "basicConstraints=critical,CA:TRUE", "-keyout", "ca.key", "-out", "ca.crt");
    run("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=127.0.0.1", "-keyout", "ldap.key", "-out", "ldap.csr");
    await writeFile(join(folder, "ldap.ext"), "subjectAltName=IP:127.0.0.1\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n");
    run("x509", "-req", "-days", "1", "-in", "ldap.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-extfile", "ldap.ext", "-out", "ldap.crt");
    const [key, cert, ca] = await Promise.all(["ldap.key", "ldap.crt", "ca.crt"].map(file => readFile(join(folder, file), "utf8")));
    const primary = await listen(createTlsServer({ key, cert }, socket => peer(socket)));
    const rejected = await listen(createServer(socket => socket.destroy()));
    const secureContext = createSecureContext({ key, cert });
    const startTls = await listen(createServer(socket => peer(socket, original => {
      const secure = new TLSSocket(original, { isServer: true, secureContext });
      peer(secure);
    })));
    const plain = await listen(createServer(socket => peer(socket)));
    const config = { ...defaultSettings, host: "127.0.0.1", port: primary, baseDN, bindDN, bindPassword: "fixture-bind-secret", ca, timeoutMs: 1500 };
    assert.equal(await ldap.test(config), "primary");
    assert.equal(await ldap.test({ ...config, port: rejected, secondaryHost: "127.0.0.1", secondaryPort: primary }), "secondary");
    const found = await ldap.search(config, "Örnek");
    assert.equal(found[0].id, `ad:${guid.toString("hex")}`);
    assert.equal(found[0].department, "Finans");
    assert.equal(await ldap.authenticate({ ...config, port: rejected, secondaryHost: "127.0.0.1", secondaryPort: primary }, "ornek.hesap", found[0].id, "fixture-user-secret"), true);
    assert.equal(await ldap.authenticate(config, "ornek.hesap", found[0].id, "wrong"), false);
    assert.equal(await ldap.authenticate(config, "ornek.hesap", "ad:mismatched", "fixture-user-secret"), false);
    assert.equal(await ldap.test({ ...config, port: startTls, startTLS: true }), "primary");
    assert.equal(await ldap.test({ ...config, port: plain, hostScheme: "ldap" }), "primary");
    assert.equal(await ldap.authenticate({ ...config, port: plain, hostScheme: "ldap" }, "ornek.hesap", found[0].id, "fixture-user-secret"), true);
    await assert.rejects(ldap.test({ ...config, ca: "" }), /güven zinciri/);
    await assert.rejects(ldap.test({ ...config, host: "localhost" }), /sunucu adresiyle eşleşmiyor/);
  } finally {
    for (const socket of sockets) socket.destroy();
    await Promise.all(servers.map(server => new Promise<void>(resolve => server.close(() => resolve()))));
    await Promise.all(files.map(file => unlink(join(folder, file)).catch(error => { if (error.code !== "ENOENT") throw error; })));
    await rmdir(folder);
  }
});
