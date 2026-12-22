/**
 * Editor de máscaras sobre Canvas, sin dependencias.
 *
 * Cada capa guarda su máscara en el canal alfa de un lienzo del tamaño de la
 * foto: 0 = no se toca, 255 = tela completa, intermedio = tela traslúcida.
 */
(() => {
  "use strict";

  const MAX_HISTORIAL = 60;
  const MAX_PIXELES_HISTORIAL = 60_000_000;
  const ZOOM_MAXIMO = 12;

  function lienzo(ancho, alto) {
    const c = document.createElement("canvas");
    c.width = ancho;
    c.height = alto;
    return c;
  }

  class EditorMascaras {
    /** alCambiar() avisa de trazos, historial, zoom y selección. */
    constructor(canvas, { alCambiar = () => {} } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.alCambiar = alCambiar;
      this.foto = null;
      this.capas = new Map();
      this.capaActiva = null;
      this.herramienta = "pincel";
      this.tamano = 40;
      this.intensidad = 1;
      this.opacidad = 0.55;
      this.limites = true;
      this.vista = { escala: 1, x: 0, y: 0 };
      this.reiniciarInteraccion();
      this.hechos = [];
      this.deshechos = [];
      this.conectar();
    }

    reiniciarInteraccion() {
      this.punteros = new Map();
      this.trazo = null;
      this.poligono = [];
      this.puntos = [];
      this.caja = null;
      this.cajaNueva = null;
      this.propuesta = null;
      this.cursor = null;
    }

    // ---------- Carga ----------

    /** capas: [{ id, color, visible, mascara: ImageBitmap | null }] */
    abrir(foto, capas) {
      this.foto = foto;
      this.capas.clear();
      this.reiniciarInteraccion();
      this.hechos = [];
      this.deshechos = [];
      this.trazoLienzo = lienzo(foto.width, foto.height);
      for (const capa of capas) this.agregarCapa(capa);
      this.ajustar();
    }

    cerrar() {
      this.foto = null;
      this.capas.clear();
      this.reiniciarInteraccion();
      this.pintar();
    }

    agregarCapa({ id, color, visible = true, mascara = null }) {
      const { width, height } = this.foto;
      const capa = {
        id, color, visible, sucia: false, origen: "manual",
        mascara: lienzo(width, height), tinte: lienzo(width, height), borde: null,
      };
      capa.ctx = capa.mascara.getContext("2d", { willReadFrequently: true });
      if (mascara) capa.ctx.putImageData(this.grisAAlfa(mascara), 0, 0);
      this.capas.set(id, capa);
      this.refrescarTinte(capa);
      return capa;
    }

    quitarCapa(id) {
      this.capas.delete(id);
      this.hechos = this.hechos.filter(h => h.capa !== id);
      this.deshechos = this.deshechos.filter(h => h.capa !== id);
      if (this.capaActiva === id) this.capaActiva = null;
      this.pintar();
    }

    grisAAlfa(imagen) {
      const { width, height } = this.foto;
      const temporal = lienzo(width, height).getContext("2d", { willReadFrequently: true });
      temporal.drawImage(imagen, 0, 0, width, height);
      const datos = temporal.getImageData(0, 0, width, height);
      for (let i = 0; i < datos.data.length; i += 4) {
        datos.data[i + 3] = datos.data[i];
        datos.data[i] = datos.data[i + 1] = datos.data[i + 2] = 255;
      }
      return datos;
    }

    /** PNG en gris de la capa, listo para el servidor. */
    exportar(id) {
      const { width, height } = this.foto;
      const datos = this.capas.get(id).ctx.getImageData(0, 0, width, height);
      for (let i = 0; i < datos.data.length; i += 4) {
        datos.data[i] = datos.data[i + 1] = datos.data[i + 2] = datos.data[i + 3];
        datos.data[i + 3] = 255;
      }
      const salida = lienzo(width, height);
      salida.getContext("2d").putImageData(datos, 0, 0);
      return new Promise((resolve, reject) => {
        salida.toBlob(b => (b ? resolve(b) : reject(new Error("No se pudo exportar la máscara."))), "image/png");
      });
    }

    get sucias() {
      return [...this.capas.values()].filter(c => c.sucia);
    }

    // ---------- Edición ----------

    /** Fija la máscara a `intensidad` en la zona cubierta por `forma`. */
    aplicar(capa, forma, intensidad, zona, modo = "fijar") {
      const { width, height } = this.foto;
      const x = Math.max(0, Math.floor(zona[0]));
      const y = Math.max(0, Math.floor(zona[1]));
      const ancho = Math.min(width, Math.ceil(zona[2])) - x;
      const alto = Math.min(height, Math.ceil(zona[3])) - y;
      if (ancho <= 0 || alto <= 0) return;
      const antes = capa.ctx.getImageData(x, y, ancho, alto);
      const c = capa.ctx;
      c.save();
      if (modo === "reemplazar") c.clearRect(0, 0, width, height);
      else {
        c.globalCompositeOperation = "destination-out";
        c.drawImage(forma, 0, 0);
      }
      if (intensidad > 0) {
        c.globalCompositeOperation = "lighter";
        c.globalAlpha = intensidad;
        c.drawImage(forma, 0, 0);
      }
      c.restore();
      this.registrar({ capa: capa.id, x, y, antes, despues: c.getImageData(x, y, ancho, alto) });
      capa.sucia = true;
      this.refrescarTinte(capa);
      this.alCambiar();
    }

    registrar(paso) {
      this.hechos.push(paso);
      this.deshechos = [];
      const peso = () => this.hechos.reduce((s, h) => s + h.antes.width * h.antes.height * 2, 0);
      while (this.hechos.length > 1 && (this.hechos.length > MAX_HISTORIAL || peso() > MAX_PIXELES_HISTORIAL)) this.hechos.shift();
    }

    mover(origen, destino, campo) {
      const paso = origen.pop();
      if (!paso) return;
      const capa = this.capas.get(paso.capa);
      capa.ctx.putImageData(paso[campo], paso.x, paso.y);
      capa.sucia = true;
      destino.push(paso);
      this.refrescarTinte(capa);
      this.pintar();
      this.alCambiar();
    }

    deshacer() {
      if (this.poligono.length) {
        this.poligono.pop();
        this.pintar();
        return this.alCambiar();
      }
      return this.mover(this.hechos, this.deshechos, "antes");
    }

    rehacer() {
      this.mover(this.deshechos, this.hechos, "despues");
    }

    vaciar() {
      const capa = this.capas.get(this.capaActiva);
      if (!capa) return;
      const { width, height } = this.foto;
      this.aplicar(capa, lienzo(1, 1), 0, [0, 0, width, height], "reemplazar");
      this.pintar();
    }

    refrescarTinte(capa) {
      const t = capa.tinte.getContext("2d");
      t.globalCompositeOperation = "copy";
      t.drawImage(capa.mascara, 0, 0);
      t.globalCompositeOperation = "source-in";
      t.fillStyle = capa.color;
      t.fillRect(0, 0, capa.tinte.width, capa.tinte.height);
      t.globalCompositeOperation = "source-over";
      capa.borde = null;
    }

    /** Contorno exterior de la capa, de grosor constante en pantalla. */
    bordeDe(capa) {
      const grosor = Math.max(1, Math.round(1.6 / this.vista.escala));
      if (capa.borde?.grosor === grosor) return capa.borde.lienzo;
      const salida = lienzo(this.foto.width, this.foto.height);
      const c = salida.getContext("2d");
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
        c.drawImage(capa.tinte, dx * grosor, dy * grosor);
      }
      c.globalCompositeOperation = "destination-out";
      c.drawImage(capa.mascara, 0, 0);
      capa.borde = { grosor, lienzo: salida };
      return salida;
    }

    // ---------- Propuestas de selección ----------

    seleccion() {
      const { width, height } = this.foto;
      const unidad = (v, total) => Math.min(1, Math.max(0, v / total));
      return {
        puntos: this.puntos.map(p => ({ x: unidad(p.x, width), y: unidad(p.y, height), incluir: p.incluir })),
        caja: this.caja && [unidad(this.caja[0], width), unidad(this.caja[1], height), unidad(this.caja[2], width), unidad(this.caja[3], height)],
      };
    }

    proponer(imagen) {
      const capa = lienzo(this.foto.width, this.foto.height);
      capa.getContext("2d").putImageData(this.grisAAlfa(imagen), 0, 0);
      const tinte = lienzo(capa.width, capa.height);
      const t = tinte.getContext("2d");
      t.drawImage(capa, 0, 0);
      t.globalCompositeOperation = "source-in";
      t.fillStyle = "#00B8D9";
      t.fillRect(0, 0, tinte.width, tinte.height);
      this.propuesta = { mascara: capa, tinte };
      this.pintar();
      this.alCambiar();
    }

    /** modo: "sumar", "restar" o "reemplazar" */
    resolverPropuesta(modo) {
      const capa = this.capas.get(this.capaActiva);
      if (modo && capa && this.propuesta) {
        const { width, height } = this.foto;
        this.aplicar(capa, this.propuesta.mascara, modo === "restar" ? 0 : 1, [0, 0, width, height],
          modo === "reemplazar" ? "reemplazar" : "fijar");
        capa.origen = "asistida";
      }
      this.propuesta = null;
      this.limpiarSeleccion();
    }

    limpiarSeleccion() {
      this.puntos = [];
      this.caja = null;
      this.poligono = [];
      this.propuesta = null;
      this.pintar();
      this.alCambiar();
    }

    // ---------- Vista ----------

    medir() {
      const { clientWidth, clientHeight } = this.canvas;
      const razon = window.devicePixelRatio || 1;
      const ancho = Math.max(1, Math.round(clientWidth * razon));
      const alto = Math.max(1, Math.round(clientHeight * razon));
      if (this.canvas.width !== ancho || this.canvas.height !== alto) {
        this.canvas.width = ancho;
        this.canvas.height = alto;
      }
      return { clientWidth, clientHeight, razon };
    }

    ajustar() {
      if (!this.foto) return;
      const { clientWidth: w, clientHeight: h } = this.medir();
      this.ajustada = true;
      if (!w || !h) return; // Oculto: se ajusta al mostrarse.
      const escala = Math.min(w / this.foto.width, h / this.foto.height) * 0.96;
      this.escalaMinima = escala * 0.5;
      this.vista = { escala, x: (w - this.foto.width * escala) / 2, y: (h - this.foto.height * escala) / 2 };
      this.pintar();
      this.alCambiar();
    }

    /** Acerca o aleja manteniendo fijo el punto (x, y) de la pantalla. */
    zoom(factor, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) {
      if (!this.foto) return;
      this.ajustada = false;
      const escala = Math.min(ZOOM_MAXIMO, Math.max(this.escalaMinima, this.vista.escala * factor));
      const f = escala / this.vista.escala;
      this.vista = { escala, x: x - (x - this.vista.x) * f, y: y - (y - this.vista.y) * f };
      this.pintar();
      this.alCambiar();
    }

    pintar() {
      cancelAnimationFrame(this.cuadro);
      this.cuadro = requestAnimationFrame(() => this.dibujar());
    }

    dibujar() {
      const { razon } = this.medir();
      const c = this.ctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (!this.foto) return;
      const { escala, x, y } = this.vista;
      c.setTransform(razon * escala, 0, 0, razon * escala, razon * x, razon * y);
      c.imageSmoothingEnabled = escala < 3;
      c.fillStyle = "#FFFFFF";
      c.fillRect(0, 0, this.foto.width, this.foto.height);
      c.drawImage(this.foto, 0, 0);

      for (const capa of this.capas.values()) {
        if (!capa.visible) continue;
        c.globalAlpha = this.opacidad;
        c.drawImage(capa.tinte, 0, 0);
        c.globalAlpha = 1;
        if (this.limites && !this.trazo) c.drawImage(this.bordeDe(capa), 0, 0);
      }
      if (this.trazo) {
        c.globalAlpha = this.herramienta === "borrador" ? 0.5 : Math.max(0.25, this.opacidad * this.intensidad);
        c.drawImage(this.trazoLienzo, 0, 0);
        c.globalAlpha = 1;
      }
      if (this.propuesta) {
        c.globalAlpha = 0.6;
        c.drawImage(this.propuesta.tinte, 0, 0);
        c.globalAlpha = 1;
      }
      this.dibujarGuias(c, 1 / escala);
    }

    dibujarGuias(c, px) {
      const trazar = (color, ancho, raya = []) => {
        c.strokeStyle = color;
        c.lineWidth = ancho * px;
        c.setLineDash(raya.map(v => v * px));
        c.stroke();
        c.setLineDash([]);
      };
      const caja = this.cajaNueva || this.caja;
      if (caja) {
        c.beginPath();
        c.rect(caja[0], caja[1], caja[2] - caja[0], caja[3] - caja[1]);
        trazar("#FFFFFF", 3);
        trazar("#8E1046", 1.5, [6, 4]);
      }
      if (this.poligono.length) {
        c.beginPath();
        this.poligono.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
        if (this.cursor) c.lineTo(this.cursor.x, this.cursor.y);
        trazar("#FFFFFF", 3);
        trazar("#8E1046", 1.5);
        for (const p of this.poligono) this.dibujarPunto(c, p, px, "#8E1046");
      }
      for (const p of this.puntos) this.dibujarPunto(c, p, px, p.incluir ? "#168C5A" : "#C62828", 7);
      if (this.cursor && ["pincel", "borrador"].includes(this.herramienta)) {
        c.beginPath();
        c.arc(this.cursor.x, this.cursor.y, this.tamano / 2, 0, Math.PI * 2);
        trazar("#FFFFFF", 2.5);
        trazar("#3B1A2A", 1);
      }
    }

    dibujarPunto(c, p, px, color, radio = 4.5) {
      c.beginPath();
      c.arc(p.x, p.y, radio * px, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
      c.strokeStyle = "#FFFFFF";
      c.lineWidth = 2 * px;
      c.stroke();
    }

    // ---------- Punteros ----------

    conectar() {
      const c = this.canvas;
      const local = e => {
        const r = c.getBoundingClientRect();
        return { px: e.clientX - r.left, py: e.clientY - r.top };
      };
      const enFoto = ({ px, py }) => ({
        x: (px - this.vista.x) / this.vista.escala, y: (py - this.vista.y) / this.vista.escala,
      });

      c.addEventListener("pointerdown", e => {
        if (!this.foto || e.button > 1) return;
        e.preventDefault();
        c.focus({ preventScroll: true });
        c.setPointerCapture(e.pointerId);
        const p = local(e);
        this.punteros.set(e.pointerId, p);
        if (this.punteros.size === 2) {
          // Dos dedos: acercar y mover, sin dejar un trazo a medias.
          this.cancelarTrazo();
          this.cajaNueva = null;
          return;
        }
        if (this.herramienta === "mover" || e.button === 1 || this.espacio) this.arrastre = p;
        else this.empezar(enFoto(p));
      });

      c.addEventListener("pointermove", e => {
        if (!this.foto) return;
        const p = local(e);
        this.cursor = enFoto(p);
        const previo = this.punteros.get(e.pointerId);
        if (previo && this.punteros.size === 2) {
          const [otroId] = [...this.punteros.keys()].filter(id => id !== e.pointerId);
          const otro = this.punteros.get(otroId);
          const distancia = q => Math.hypot(q.px - otro.px, q.py - otro.py) || 1;
          this.vista.x += (p.px - previo.px) / 2;
          this.vista.y += (p.py - previo.py) / 2;
          this.punteros.set(e.pointerId, p);
          this.zoom(distancia(p) / distancia(previo), (p.px + otro.px) / 2, (p.py + otro.py) / 2);
          return;
        }
        if (previo && this.arrastre) {
          this.ajustada = false;
          this.vista.x += p.px - previo.px;
          this.vista.y += p.py - previo.py;
        } else if (previo) {
          const eventos = e.getCoalescedEvents?.() || [];
          for (const evento of eventos.length ? eventos : [e]) this.continuar(enFoto(local(evento)));
        }
        if (previo) this.punteros.set(e.pointerId, p);
        this.pintar();
      });

      const soltar = e => {
        if (!this.punteros.delete(e.pointerId)) return;
        this.arrastre = null;
        if (e.type === "pointercancel") this.cancelarTrazo();
        else this.terminar();
      };
      c.addEventListener("pointerup", soltar);
      c.addEventListener("pointercancel", soltar);
      c.addEventListener("pointerleave", () => { this.cursor = null; this.pintar(); });
      c.addEventListener("dblclick", () => this.cerrarPoligono());
      c.addEventListener("wheel", e => {
        if (!this.foto) return;
        e.preventDefault();
        const { px, py } = local(e);
        this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), px, py);
      }, { passive: false });
      c.addEventListener("keydown", e => this.tecla(e));
      c.addEventListener("keyup", e => { if (e.code === "Space") this.espacio = false; });
      new ResizeObserver(() => this.foto && (this.ajustada ? this.ajustar() : this.pintar())).observe(c);
    }

    tecla(e) {
      const tecla = e.key.toLowerCase();
      const acciones = {
        enter: () => this.cerrarPoligono(),
        escape: () => { this.cancelarTrazo(); this.limpiarSeleccion(); },
        "+": () => this.zoom(1.25),
        "=": () => this.zoom(1.25),
        "-": () => this.zoom(0.8),
        "0": () => this.ajustar(),
        "[": () => { this.tamano = Math.max(2, Math.round(this.tamano * 0.85)); this.alCambiar(); this.pintar(); },
        "]": () => { this.tamano = Math.min(400, Math.ceil(this.tamano * 1.15)); this.alCambiar(); this.pintar(); },
        " ": () => { this.espacio = true; },
      };
      if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(tecla)) {
        e.preventDefault();
        if (tecla === "y" || e.shiftKey) this.rehacer();
        else this.deshacer();
      } else if (!e.ctrlKey && !e.metaKey && acciones[tecla]) {
        e.preventDefault();
        acciones[tecla]();
      }
    }

    empezar(p) {
      const capa = this.capas.get(this.capaActiva);
      if (["punto", "punto-fuera"].includes(this.herramienta)) {
        this.puntos.push({ ...p, incluir: this.herramienta === "punto" });
        this.pintar();
        return this.alCambiar();
      }
      if (this.herramienta === "caja") {
        this.cajaInicio = p;
        return undefined;
      }
      if (!capa || !capa.visible) return this.alCambiar("Elige una capa visible para dibujar.");
      if (this.herramienta.startsWith("poligono")) {
        const [primero] = this.poligono;
        if (this.poligono.length > 2 && Math.hypot(p.x - primero.x, p.y - primero.y) * this.vista.escala < 12) {
          return this.cerrarPoligono();
        }
        this.poligono.push(p);
        this.pintar();
        return this.alCambiar();
      }
      const c = this.trazoLienzo.getContext("2d");
      c.clearRect(0, 0, this.foto.width, this.foto.height);
      c.fillStyle = c.strokeStyle = this.herramienta === "borrador" ? "#FFFFFF" : capa.color;
      c.lineCap = c.lineJoin = "round";
      c.lineWidth = this.tamano;
      c.beginPath();
      c.arc(p.x, p.y, this.tamano / 2, 0, Math.PI * 2);
      c.fill();
      this.trazo = { capa, ultimo: p, zona: [p.x, p.y, p.x, p.y] };
      return this.pintar();
    }

    continuar(p) {
      if (this.cajaInicio) {
        const { x, y } = this.cajaInicio;
        const limitar = (v, m) => Math.min(m, Math.max(0, v));
        this.cajaNueva = [
          limitar(Math.min(x, p.x), this.foto.width), limitar(Math.min(y, p.y), this.foto.height),
          limitar(Math.max(x, p.x), this.foto.width), limitar(Math.max(y, p.y), this.foto.height)];
      }
      if (!this.trazo) return;
      const c = this.trazoLienzo.getContext("2d");
      c.beginPath();
      c.moveTo(this.trazo.ultimo.x, this.trazo.ultimo.y);
      c.lineTo(p.x, p.y);
      c.stroke();
      const z = this.trazo.zona;
      this.trazo.zona = [Math.min(z[0], p.x), Math.min(z[1], p.y), Math.max(z[2], p.x), Math.max(z[3], p.y)];
      this.trazo.ultimo = p;
    }

    terminar() {
      if (this.cajaInicio) {
        const n = this.cajaNueva;
        if (n && n[2] - n[0] > 8 && n[3] - n[1] > 8) this.caja = n;
        this.cajaInicio = this.cajaNueva = null;
        this.alCambiar();
      }
      if (this.trazo) {
        const { capa, zona } = this.trazo;
        const margen = this.tamano / 2 + 2;
        this.trazo = null;
        this.aplicar(capa, this.trazoLienzo, this.herramienta === "borrador" ? 0 : this.intensidad,
          [zona[0] - margen, zona[1] - margen, zona[2] + margen, zona[3] + margen]);
      }
      this.pintar();
    }

    cancelarTrazo() {
      this.trazo = null;
      this.cajaInicio = this.cajaNueva = null;
      this.pintar();
    }

    cerrarPoligono() {
      const puntos = this.poligono;
      const capa = this.capas.get(this.capaActiva);
      if (puntos.length < 3 || !capa) return;
      const c = this.trazoLienzo.getContext("2d");
      c.clearRect(0, 0, this.foto.width, this.foto.height);
      c.fillStyle = "#FFFFFF";
      c.beginPath();
      puntos.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
      c.fill();
      const xs = puntos.map(p => p.x);
      const ys = puntos.map(p => p.y);
      this.poligono = [];
      this.aplicar(capa, this.trazoLienzo, this.herramienta === "poligono-quitar" ? 0 : this.intensidad,
        [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2]);
      this.pintar();
    }
  }

  window.EditorMascaras = EditorMascaras;
})();
