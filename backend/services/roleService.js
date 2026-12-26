const CANONICAL_ROLES = Object.freeze([
  "root",
  "administrador",
  "almacenista",
  "usuario_normal",
]);

const ROLE_ALIASES = Object.freeze({
  root: "superadministrador",
  administrador: "administradora",
  almacenista: "almacenista",
  usuario_normal: "cliente",
});

const CANONICAL_BY_ALIAS = Object.freeze({
  root: "root",
  superadministrador: "root",
  administrador: "administrador",
  administradora: "administrador",
  almacenista: "almacenista",
  usuario_normal: "usuario_normal",
  cliente: "usuario_normal",
});

function canonicalRole(role) {
  const key = String(role || "").trim().toLowerCase();
  return CANONICAL_BY_ALIAS[key] || key;
}

function applicationRole(role) {
  const canonical = canonicalRole(role);
  return ROLE_ALIASES[canonical] || role;
}

function roleMatches(user, allowedRoles) {
  if (!user || !Array.isArray(allowedRoles) || !allowedRoles.length) return false;
  const userCanonical = canonicalRole(user.rolBase || user.rol);
  return allowedRoles.some(allowed => {
    const normalized = canonicalRole(allowed);
    return normalized === userCanonical || allowed === user.rol || allowed === user.rolBase;
  });
}

module.exports = {
  CANONICAL_ROLES,
  ROLE_ALIASES,
  canonicalRole,
  applicationRole,
  roleMatches,
};
