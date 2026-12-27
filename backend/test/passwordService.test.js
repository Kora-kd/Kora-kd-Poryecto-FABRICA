const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  hashPasswordTripleMd5,
  verifyPasswordTripleMd5,
} = require("../services/passwordService");

const md5 = (value) => crypto.createHash("md5").update(value, "utf8").digest("hex");

test("hashPasswordTripleMd5 calcula exactamente MD5(MD5(MD5(password))) en hex de 32 caracteres", () => {
  const plain = "Bodyloveu2026!";
  const expected = md5(md5(md5(plain)));
  const result = hashPasswordTripleMd5(plain);

  assert.equal(result.length, 32);
  assert.match(result, /^[a-f0-9]{32}$/);
  assert.equal(result, expected);
});

test("hashPasswordTripleMd5 es determinista y soporta caracteres UTF-8", () => {
  const plain = "Contraseña_ñ_★_2026";
  const expected = md5(md5(md5(plain)));

  assert.equal(hashPasswordTripleMd5(plain), expected);
  assert.equal(hashPasswordTripleMd5(plain), hashPasswordTripleMd5(plain));
  assert.notEqual(hashPasswordTripleMd5(plain), hashPasswordTripleMd5("otra"));
});

test("verifyPasswordTripleMd5 acepta la contraseña correcta y es insensible a mayúsculas en el hash", () => {
  const plain = "ClaveSegura123!";
  const hash = hashPasswordTripleMd5(plain);

  assert.equal(verifyPasswordTripleMd5(plain, hash), true);
  assert.equal(verifyPasswordTripleMd5(plain, hash.toUpperCase()), true);
});

test("verifyPasswordTripleMd5 rechaza contraseñas incorrectas y hashes inválidos", () => {
  const hash = hashPasswordTripleMd5("Correcta123!");

  assert.equal(verifyPasswordTripleMd5("Incorrecta123!", hash), false);
  assert.equal(verifyPasswordTripleMd5("Correcta123!", ""), false);
  assert.equal(verifyPasswordTripleMd5("Correcta123!", "no-es-un-hash"), false);
  assert.equal(verifyPasswordTripleMd5("Correcta123!", hash.slice(0, 31)), false);
  assert.equal(verifyPasswordTripleMd5("Correcta123!", `${hash}0`), false);
  assert.equal(verifyPasswordTripleMd5("Correcta123!", null), false);
  assert.equal(verifyPasswordTripleMd5("Correcta123!", undefined), false);
});

test("authController importa el triple MD5 desde passwordService sin recalcular MD5", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "controllers", "authController.js"),
    "utf8",
  );
  assert.match(source, /require\(["']\.\.\/services\/passwordService["']\)/);
  assert.doesNotMatch(source, /createHash\(["']md5["']\)/i);
  assert.match(source, /hashPasswordTripleMd5/);
  assert.match(source, /verifyPasswordTripleMd5/);
});
