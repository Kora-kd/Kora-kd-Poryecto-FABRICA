const ROLE_ALIASES = Object.freeze({
  root: "superadministrador",
  administrador: "administradora",
  usuario_normal: "cliente",
});

function applicationRole(role) {
  return ROLE_ALIASES[role] || role;
}

module.exports = { applicationRole };
