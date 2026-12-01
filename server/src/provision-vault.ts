import { connect, environment, lockPolicy } from "./runtime.js";
import { normalizeUsername } from "./policy.js";

const [id, name, username] = process.argv.slice(2);
if (!id || !/^[a-z0-9-]{1,70}$/.test(id) || !name?.trim() || name.trim().length > 100 || !username?.trim()) {
  throw new Error('Kullanım npm run vault:provision -- kasa-kodu "Kasa Adı" yönetici.kullanıcı');
}
const { url } = environment();
const db = connect(url);
try {
  await db.$transaction(async tx => {
    await lockPolicy(tx);
    const manager = await tx.user.findUnique({ where: { username: normalizeUsername(username) } });
    if (!manager?.active || manager.recovery) throw new Error("Kasa yöneticisi olarak korumalı olmayan aktif bir hesap seç.");
    await tx.vault.upsert({ where: { id }, create: { id, name: name.trim(), description: "", icon: "lock" }, update: {} });
    await tx.grant.upsert({
      where: { vaultId_userId: { vaultId: id, userId: manager.id } },
      create: { vaultId: id, userId: manager.id, level: "MANAGE" }, update: { level: "MANAGE" },
    });
    await tx.user.update({ where: { id: manager.id }, data: { version: { increment: 1 } } });
  });
  console.log("Kasa ve yönetici ataması hazır.");
} finally {
  await db.$disconnect();
}
