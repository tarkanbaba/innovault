import assert from "node:assert/strict";
import { test } from "node:test";
import { configSchema, defaultSettings, parse } from "../src/validation.js";
import { directoryTransport } from "../src/directory.js";

const input = { ...defaultSettings, enabled: false, version: 1 };

test("LDAP adresi yapıştırıldığında adres, port ve güvenli taşıma ayrıştırılır", () => {
  const ldaps = parse(configSchema, { ...input, host: " LDAPS://DC01.KURUM.EXAMPLE:1636/ ", startTLS: true });
  assert.equal(ldaps.host, "dc01.kurum.example");
  assert.equal(ldaps.port, 1636);
  assert.equal(directoryTransport(ldaps, "primary"), "ldaps");

  const startTls = parse(configSchema, { ...input, startTLS: true, host: "ldap://dc01.kurum.example", port: 0, secondaryHost: "ldaps://dc02.kurum.example:1636" });
  assert.equal(startTls.port, 389);
  assert.equal(startTls.secondaryHost, "dc02.kurum.example");
  assert.equal(startTls.secondaryPort, 1636);
  assert.equal(directoryTransport(startTls, "primary"), "starttls");
  assert.equal(directoryTransport(startTls, "secondary"), "ldaps");
  const globalCatalog = parse(configSchema, { ...input, host: "ldap://dc01.kurum.example", port: 3268 });
  assert.equal(globalCatalog.port, 3268);
  assert.equal(directoryTransport(globalCatalog, "primary"), "ldap");
  assert.equal(parse(configSchema, { ...input, host: "ldaps://[::1]:1636" }).host, "::1");
  assert.equal(parse(configSchema, { ...input, host: "::1", port: 1636 }).port, 1636);
});

test("LDAP ayar hataları ilgili alanı açıklar ve adres içindeki hassas metni yansıtmaz", () => {
  assert.throws(() => parse(configSchema, { ...input, host: "ldaps://kullanici:gizli@dc01.kurum.example" }), {
    message: /^Birincil sunucu adresi\. Sunucu adresine/,
  });
  assert.throws(() => parse(configSchema, { ...input, host: "ldaps://dc01.kurum.example:65536" }), {
    message: /^Birincil port\. 1 ile 65535/,
  });
});

test("daha önce şemasız kaydedilen uç noktaların taşıması korunur", () => {
  assert.equal(directoryTransport({ ...defaultSettings, host: "dc01.kurum.example" }, "primary"), "ldaps");
  assert.equal(directoryTransport({ ...defaultSettings, host: "dc01.kurum.example", startTLS: true }, "primary"), "starttls");
});
