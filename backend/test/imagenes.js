/** PNG mínimos sin dependencias: suficiente para fotos y máscaras de prueba. */
const zlib = require("node:zlib");

function trozo(tipo, datos) {
  const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
  const salida = Buffer.alloc(cuerpo.length + 8);
  salida.writeUInt32BE(datos.length, 0);
  cuerpo.copy(salida, 4);
  salida.writeUInt32BE(zlib.crc32(cuerpo), cuerpo.length + 4);
  return salida;
}

/** color(x, y) devuelve [r, g, b] o un gris; x e y van de 0 a 1. */
function png(ancho, alto, color) {
  const gris = typeof color(0, 0) === "number";
  const canales = gris ? 1 : 3;
  const filas = Buffer.alloc(alto * (ancho * canales + 1));
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      const valor = color(x / ancho, y / alto);
      const i = y * (ancho * canales + 1) + 1 + x * canales;
      if (gris) filas[i] = valor;
      else filas.set(valor, i);
    }
  }
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho, 0);
  cabecera.writeUInt32BE(alto, 4);
  cabecera.set([8, gris ? 0 : 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), trozo("IHDR", cabecera),
    trozo("IDAT", zlib.deflateSync(filas)), trozo("IEND", Buffer.alloc(0)),
  ]);
}

const dentro = (x, y, [x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1;
const VESTIDO = [0.3, 0.2, 0.7, 0.9];
const CINTURON = [0.3, 0.5, 0.7, 0.56];

const foto = (semilla = 0) => png(400, 600, (x, y) => (dentro(x, y, VESTIDO)
  ? [150 + Math.round(40 * Math.sin(x * 60)), 60 + semilla, 90] : [235, 235, 240]));
const mascara = (caja, ancho = 400, alto = 600) => png(ancho, alto, (x, y) => (dentro(x, y, caja) ? 255 : 0));

module.exports = { png, foto, mascara, VESTIDO, CINTURON };
