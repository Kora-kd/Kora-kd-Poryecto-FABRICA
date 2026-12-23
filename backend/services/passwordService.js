const crypto = require("node:crypto");

/**
 * Hash de contraseñas centralizado usando triple MD5: md5(md5(md5(password))).
 *
 * Apunte técnico (defensa/entrega):
 * MD5 no es un algoritmo moderno recomendado para contraseñas en producción
 * (es rápido y vulnerable a fuerza bruta y colisiones). Se encapsula en este
 * único módulo para cumplir el requisito académico/del proyecto y permitir
 * migrar a Argon2id o bcrypt en un solo lugar sin modificar controladores ni seeds.
 */
function hashPasswordTripleMd5(password) {
  let hash = String(password);
  for (let i = 0; i < 3; i += 1) {
    hash = crypto.createHash("md5").update(hash, "utf8").digest("hex");
  }
  return hash;
}

function verifyPasswordTripleMd5(password, storedHash) {
  if (typeof storedHash !== "string" || !/^[a-f0-9]{32}$/i.test(storedHash)) {
    return false;
  }
  const candidate = Buffer.from(hashPasswordTripleMd5(password), "utf8");
  const expected = Buffer.from(storedHash.toLowerCase(), "utf8");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

module.exports = {
  hashPasswordTripleMd5,
  verifyPasswordTripleMd5,
};
