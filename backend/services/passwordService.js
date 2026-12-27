const crypto = require("node:crypto");

/**
 * Hash de contraseñas centralizado usando triple MD5: md5(md5(md5(password))).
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
