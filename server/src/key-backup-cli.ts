import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { emitKeypressEvents } from "node:readline";
import { backupMasterKey, readMasterKey, restoreMasterKey, sameMasterKey } from "./key-backup.js";

async function password(prompt: string) {
  const file = process.env.KASA_BACKUP_PASSWORD_FILE;
  if (file) {
    const value = await readFile(file, "utf8");
    if (Buffer.byteLength(value) > 4096) throw new Error("Parola dosyası çok büyük.");
    return value.replace(/\r?\n$/, "");
  }
  if (!process.stdin.isTTY) throw new Error("Etkileşimli terminal veya KASA_BACKUP_PASSWORD_FILE gerekli.");
  process.stdout.write(prompt);
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise<string>((resolvePassword, reject) => {
    let input = "";
    const finish = () => { process.stdin.off("keypress", onKey); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write("\n"); };
    const onKey = (value: string | undefined, key: { name?: string; ctrl?: boolean }) => {
      if (key.ctrl && key.name === "c") { finish(); reject(new Error("İşlem iptal edildi.")); }
      else if (key.name === "return" || key.name === "enter") { finish(); resolvePassword(input); }
      else if (key.name === "backspace") input = [...input].slice(0, -1).join("");
      else if (value && !key.ctrl && !/[\x00-\x1f\x7f]/.test(value) && input.length < 512) input += value;
    };
    process.stdin.on("keypress", onKey);
  });
}

try {
  const [command, source, destination] = process.argv.slice(2);
  if (!["backup", "verify", "restore"].includes(command) || !source || (command !== "verify" && !destination)) throw new Error("Kullanım: key:backup -- <anahtar> <yedek.innovault-key> | key:verify -- <yedek> <anahtar> | key:restore -- <yedek> <yeni-dosya>");
  const pass = await password("Yedek parolası: ");
  if (command === "backup") {
    if (!process.env.KASA_BACKUP_PASSWORD_FILE && pass !== await password("Yedek parolası (tekrar): ")) throw new Error("Parolalar eşleşmiyor.");
    const key = readMasterKey(source);
    try {
      const backup = await backupMasterKey(key, pass);
      const checked = await restoreMasterKey(backup, pass);
      try { if (!sameMasterKey(key, checked)) throw new Error("Yedek doğrulanamadı."); } finally { checked.fill(0); }
      await writeFile(destination, backup, { flag: "wx", mode: 0o600 });
    } finally { key.fill(0); }
    console.log("Şifreli anahtar yedeği oluşturuldu ve doğrulandı.");
  } else {
    const key = await restoreMasterKey(await readFile(source, "utf8"), pass);
    try {
      if (command === "verify") {
        if (!destination) throw new Error("Karşılaştırılacak anahtar dosyası gerekli.");
        const current = readMasterKey(destination);
        try { if (!sameMasterKey(key, current)) throw new Error("Yedek mevcut anahtarla eşleşmiyor."); } finally { current.fill(0); }
        console.log("Yedek mevcut anahtarla eşleşiyor; geri açma doğrulandı.");
      } else {
        if (resolve(source) === resolve(destination)) throw new Error("Hedef yeni bir dosya olmalı.");
        await writeFile(destination, key.toString("base64url") + "\n", { flag: "wx", mode: 0o600 });
        console.log("Anahtar yeni dosyaya geri alındı. Mevcut anahtar değiştirilmedi.");
      }
    } finally { key.fill(0); }
  }
} catch {
  console.error("Anahtar yedeği işlemi tamamlanamadı. Dosya yollarını, erişim izinlerini ve yedek parolasını kontrol edin. Mevcut dosyaların üzerine yazılmaz.");
  process.exitCode = 1;
}
