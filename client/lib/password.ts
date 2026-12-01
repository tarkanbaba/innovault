const groups = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%*-_?"];

function randomIndex(length: number) {
  const bytes = new Uint8Array(1);
  const limit = 256 - (256 % length);
  do { crypto.getRandomValues(bytes); } while (bytes[0] >= limit);
  return bytes[0] % length;
}

export function generatePassword() {
  const alphabet = groups.join("");
  const characters = groups.map(group => group[randomIndex(group.length)]);
  while (characters.length < 16) characters.push(alphabet[randomIndex(alphabet.length)]);
  for (let index = characters.length - 1; index > 0; index--) {
    const other = randomIndex(index + 1);
    [characters[index], characters[other]] = [characters[other], characters[index]];
  }
  return characters.join("");
}
