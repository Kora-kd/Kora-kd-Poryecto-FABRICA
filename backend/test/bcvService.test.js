require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const assert = require("node:assert/strict");
const test = require("node:test");
const { parseApibsPayload } = require("../services/bcvService");

test("valida y normaliza una tasa automática recibida desde APIBs", () => {
  const rate = parseApibsPayload({
    rate: 36.5,
    effective_date: "2025-03-08",
    source: "rapanuti/APIBs",
    fetched_at: "2025-03-08T12:00:00.000Z",
  });

  assert.equal(rate.rate, 36.5);
  assert.equal(rate.effectiveDate, "2025-03-08");
  assert.equal(rate.source, "rapanuti/APIBs");
});

test("rechaza datos BCV inválidos en la respuesta automática", () => {
  assert.throws(() => parseApibsPayload({
    rate: 0,
    effective_date: "2025-03-08",
  }), /formato inválido/);
  assert.throws(() => parseApibsPayload({
    rate: 36.5,
    effective_date: "fecha",
  }), /fecha valor inválida/);
});
