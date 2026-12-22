/** Página de creación y edición de productos (cinco etapas). */
(() => {
  "use strict";

  const TONOS_CAPA = ["#FC4C94", "#2D7FF9", "#FF9500", "#00A878", "#8E44EC", "#D9480F", "#0B7285", "#C2A500"];
  const TONO_PROTEGIDA = "#667085";
  const FORMATOS = ["image/jpeg", "image/png", "image/webp"];
  const MAX_COMBINACIONES = 60;
  // Los colores que falten se crean al aplicar la paleta y luego se pueden quitar.
  const PALETAS = {
    "Colección Bodyloveu": [["Negro", "#000000"], ["Vinotinto", "#650404"], ["Rojo", "#B90F0F"], ["Blanco", "#FFFFFF"],
      ["Verde militar", "#03341C"], ["Azul rey", "#1700AC"], ["Marrón", "#371515"], ["Beige", "#B5826A"]],
    Neutros: [["Negro", "#000000"], ["Blanco", "#FFFFFF"], ["Gris perla", "#B8B5B2"], ["Grafito", "#3F4045"], ["Beige", "#B5826A"]],
    Pasteles: [["Rosa pastel", "#F4B6C8"], ["Lavanda", "#C3B1E1"], ["Celeste", "#A9CDE8"], ["Menta", "#A8DCC5"], ["Mantequilla", "#F5E3A1"]],
    Noche: [["Negro", "#000000"], ["Azul medianoche", "#14213D"], ["Esmeralda", "#046A4E"], ["Vinotinto", "#650404"], ["Ciruela", "#4A1942"]],
  };
  const ESTADO_PRODUCTO = {
    publicada: ["Publicado", "status-confirmed"], borrador: ["Borrador", "status-pending"], retirada: ["Retirado", "status-warning"],
  };
  const ESTADO_VARIANTE = {
    pendiente: ["En cola", "status-pending"], procesando: ["Generando", "status-pending"], lista: ["Por revisar", "status-warning"],
    aprobada: ["Aprobada", "status-confirmed"], rechazada: ["Rechazada", "status-warning"], error: ["Con error", "status-warning"],
  };

  const $ = id => document.getElementById(id);
  const api = (metodo, ruta, opciones) => window.apiClient.admin(metodo, ruta, opciones);
  const rutaProducto = (resto = "") => `/productos/${encodeURIComponent(producto.codigo)}${resto}`;
  const esperar = ms => new Promise(resolve => { setTimeout(resolve, ms); });
  const insignia = ([texto, clase]) => `<span class="status-badge ${clase}">${texto}</span>`;

  let producto = null;
  let colores = [];
  let capacidades = { disponible: false, segmentacion: { asistida: [], automatica: [] } };
  let etapa = 1;
  let editor = null;
  let fotoActiva = null;
  let fotoAbierta = null;
  let varianteActiva = null;
  let vistaMascaras = false;
  let corte = 50;
  let vigilando = false;
  let guardado = Promise.resolve();
  const fotosEnMemoria = new Map();

  // ---------- Utilidades ----------

  let relojAviso;
  function avisar(texto, mal = false) {
    const aviso = $("aviso");
    aviso.textContent = texto;
    aviso.classList.toggle("mal", mal);
    aviso.hidden = false;
    clearTimeout(relojAviso);
    relojAviso = setTimeout(() => { aviso.hidden = true; }, mal ? 8000 : 4000);
  }

  /** Ejecuta una acción mostrando el error a la administradora. */
  async function intentar(funcion, boton) {
    if (boton) boton.disabled = true;
    try {
      return await funcion();
    } catch (error) {
      console.error(error);
      avisar(error.message || "No se pudo completar la acción.", true);
      return undefined;
    } finally {
      if (boton?.isConnected) boton.disabled = false;
    }
  }

  /** Reemplaza el contenido sin perder el foco del teclado. */
  function pintarEn(contenedor, html) {
    const foco = contenedor.contains(document.activeElement) ? document.activeElement.id : "";
    contenedor.innerHTML = html;
    if (foco) $(foco)?.focus({ preventScroll: true });
  }

  /** Foto base privada, descargada una sola vez con la sesión. */
  function fotoBase(id) {
    if (!fotosEnMemoria.has(id)) {
      const carga = api("GET", rutaProducto(`/fotos/${id}`), { asBlob: true })
        .then(async blob => ({ imagen: await createImageBitmap(blob), url: URL.createObjectURL(blob) }));
      carga.catch(() => fotosEnMemoria.delete(id));
      fotosEnMemoria.set(id, carga);
    }
    return fotosEnMemoria.get(id);
  }

  async function mascaraDe(capa, foto) {
    if (!capa.mascaras[foto]) return null;
    return createImageBitmap(await api("GET", rutaProducto(`/capas/${capa.id}/mascaras/${foto}`), { asBlob: true }));
  }

  const tonoCapa = (capa, indice) => (capa.protegida ? TONO_PROTEGIDA : TONOS_CAPA[indice % TONOS_CAPA.length]);
  const colorDe = id => colores.find(c => c.id === id);
  const coloreables = () => producto.capas.filter(c => c.personalizable && c.visible && !c.protegida);
  const enCola = v => ["pendiente", "procesando"].includes(v.estado);

  function actualizar(nuevo) {
    producto = nuevo;
    pintar();
    vigilarVariantes();
  }

  // ---------- Navegación ----------

  function pintar() {
    const oculto = producto?.estado === "publicada" && !producto.variantes.some(v => v.activa && v.estado === "aprobada");
    const [texto, clase] = oculto ? ["Publicado, sin variantes a la venta", "status-warning"] : ESTADO_PRODUCTO[producto?.estado || "borrador"];
    $("titulo").textContent = producto?.nombre || "Nuevo producto";
    $("estado").textContent = texto;
    $("estado").className = `status-badge ${clase}`;
    document.querySelectorAll("[data-etapa]").forEach(boton => {
      const numero = Number(boton.dataset.etapa);
      boton.disabled = !producto && numero > 1;
      if (numero === etapa) boton.setAttribute("aria-current", "step");
      else boton.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-panel]").forEach(panel => { panel.hidden = Number(panel.dataset.panel) !== etapa; });
    if (producto) [null, null, pintarFotos, pintarColores, pintarRevision, pintarPublicacion][etapa]?.();
  }

  async function irA(numero) {
    if (etapa === 2 && numero !== 2 && !(await intentar(guardarMascaras))) return;
    etapa = numero;
    pintar();
    window.scrollTo({ top: 0 });
    if (etapa === 2) await intentar(abrirFoto);
  }

  // ---------- 1. Información ----------

  function llenarInformacion() {
    const f = $("form-info").elements;
    for (const campo of ["nombre", "descripcion", "categoria", "precio_detal", "precio_mayor"]) f[campo].value = producto[campo] ?? "";
    f.tallas.value = producto.tallas.map(nombreTalla).join(", ");
    f.permite_encargo.checked = producto.permite_encargo;
  }

  async function guardarInformacion(evento) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    if (!formulario.reportValidity()) return;
    const f = formulario.elements;
    const body = {
      nombre: f.nombre.value,
      descripcion: f.descripcion.value,
      categoria: f.categoria.value,
      precio_detal: f.precio_detal.value || 0,
      precio_mayor: f.precio_mayor.value || null,
      permite_encargo: f.permite_encargo.checked,
      // El servidor guarda las tallas sin acentos ("Única" → UNICA).
      tallas: f.tallas.value.normalize("NFD").replace(/\p{M}/gu, "").split(",").map(t => t.trim()).filter(Boolean),
    };
    await intentar(async () => {
      if (producto) producto = await api("PATCH", rutaProducto(), { body });
      else {
        producto = await api("POST", "/productos", { body });
        window.history.replaceState(null, "", `?codigo=${encodeURIComponent(producto.codigo)}`);
      }
      llenarInformacion();
      avisar("Información guardada.");
      await irA(2);
    }, evento.submitter);
  }

  // ---------- 2. Fotos ----------

  function pintarFotos() {
    if (!producto.fotos.some(f => f.id === fotoActiva)) fotoActiva = producto.fotos[0]?.id || null;
    pintarEn($("tira"), producto.fotos.map((foto, i) => `
      <div class="foto">
        <button type="button" id="foto-${foto.id}" data-accion="abrir-foto" data-id="${foto.id}" aria-pressed="${foto.id === fotoActiva}" aria-label="Editar la foto ${i + 1}">
          <img src="${escaparHtml(window.resolverImagen(foto.miniatura))}" alt=""></button>
        ${i ? `<button class="enlace" type="button" data-accion="principal" data-id="${foto.id}">Hacer principal</button>` : "<span>Principal</span>"}
        <button class="enlace" type="button" data-accion="borrar-foto" data-id="${foto.id}" aria-label="Eliminar la foto ${i + 1}">Eliminar</button>
      </div>`).join(""));
    $("taller").hidden = !producto.fotos.length;
    $("detectar-todo").disabled = !capacidades.segmentacion.automatica.length;
    $("detectar-todo").title = capacidades.segmentacion.automatica.length ? "Separa tela, piel y cabello"
      : "La detección automática no está instalada en este servidor. Usa la selección asistida.";
    pintarCapas();
  }

  async function subirFotos(archivos) {
    const lista = $("subidas");
    lista.innerHTML = "";
    for (const archivo of archivos) {
      const fila = document.createElement("li");
      fila.textContent = `Subiendo y preparando ${archivo.name}…`;
      lista.append(fila);
      try {
        if (!FORMATOS.includes(archivo.type)) throw new Error("usa una imagen JPG, PNG o WebP.");
        producto = await api("POST", rutaProducto("/fotos"), { file: archivo });
        fila.textContent = `${archivo.name}: lista.`;
      } catch (error) {
        console.error(error);
        fila.className = "mal";
        fila.textContent = `${archivo.name}: ${error.message}`;
      }
      pintar();
    }
    await intentar(abrirFoto);
  }

  /** Carga en el editor la foto activa con las máscaras de cada capa. */
  async function abrirFoto() {
    if (!fotoActiva || fotoAbierta === fotoActiva) return;
    const id = fotoActiva;
    const [{ imagen }, mascaras] = await Promise.all([
      fotoBase(id), Promise.all(producto.capas.map(c => mascaraDe(c, id)))]);
    if (id !== fotoActiva) return;
    const activa = editor.capaActiva;
    editor.abrir(imagen, producto.capas.map((c, i) => ({ id: c.id, color: tonoCapa(c, i), mascara: mascaras[i],
      visible: !c.protegida }))); // Las protegidas taparían la foto.
    editor.capaActiva = producto.capas.some(c => c.id === activa) ? activa : producto.capas[0]?.id;
    editor.tamano = Math.round(imagen.width / 18);
    fotoAbierta = id;
    pintarCapas();
    reflejarEditor();
  }

  async function reabrirFoto() {
    fotoAbierta = null;
    await abrirFoto();
  }

  async function cambiarFoto(id) {
    if (!(await intentar(guardarMascaras))) return;
    fotoActiva = id;
    pintar();
    await intentar(abrirFoto);
  }

  // ---------- 2. Capas ----------

  function pintarCapas() {
    pintarEn($("lista-capas"), producto.capas.map((capa, i) => {
      const enEditor = editor.capas.get(capa.id);
      const activa = capa.id === editor.capaActiva;
      const mascara = capa.mascaras[fotoActiva];
      const detalle = enEditor?.sucia ? "Cambios sin guardar"
        : mascara ? `Cubre el ${(mascara.cobertura * 100).toFixed(1).replace(".", ",")} % de la foto` : "Sin marcar en esta foto";
      return `<div class="capa ${activa ? "activa" : ""}">
        <div class="capa-titulo">
          <button type="button" id="capa-${capa.id}" data-accion="elegir-capa" data-id="${capa.id}" aria-pressed="${activa}">
            <i style="background:${tonoCapa(capa, i)}"></i>${escaparHtml(capa.nombre)}</button>
          <button class="enlace" type="button" data-accion="ver-capa" data-id="${capa.id}" aria-label="${enEditor?.visible === false ? "Mostrar" : "Ocultar"} ${escaparHtml(capa.nombre)} en el editor">${enEditor?.visible === false ? "Mostrar" : "Ocultar"}</button>
        </div>
        <p>${detalle}${capa.validacion === "validada" ? " · Validada" : ""}</p>
        ${activa ? `<div class="capa-opciones">
          <label>Nombre <input id="nombre-capa" data-cambio="nombre" data-id="${capa.id}" value="${escaparHtml(capa.nombre)}" maxlength="60"></label>
          <label class="casilla"><input type="checkbox" id="protegida" data-cambio="protegida" data-id="${capa.id}" ${capa.protegida ? "checked" : ""}> Proteger: nunca se colorea</label>
          <label class="casilla"><input type="checkbox" id="personalizable" data-cambio="personalizable" data-id="${capa.id}" ${capa.personalizable ? "checked" : ""} ${capa.protegida ? "disabled" : ""}> Se puede cambiar de color</label>
          <label class="casilla"><input type="checkbox" id="visible" data-cambio="visible" data-id="${capa.id}" ${capa.visible ? "checked" : ""}> Usar esta capa en el diseño</label>
          <label class="casilla"><input type="checkbox" id="validada" data-cambio="validacion" data-id="${capa.id}" ${capa.validacion === "validada" ? "checked" : ""}> Máscara revisada</label>
          <div class="botones">
            <button type="button" id="subir-capa" data-accion="mover-capa" data-id="${capa.id}" data-paso="1" ${i === producto.capas.length - 1 ? "disabled" : ""}>Traer adelante</button>
            <button type="button" id="bajar-capa" data-accion="mover-capa" data-id="${capa.id}" data-paso="-1" ${i ? "" : "disabled"}>Enviar atrás</button>
            <button type="button" data-accion="vaciar-capa">Vaciar</button>
            <button type="button" data-accion="versiones" data-id="${capa.id}" ${mascara ? "" : "disabled"}>Versiones</button>
            <button type="button" data-accion="borrar-capa" data-id="${capa.id}">Eliminar</button>
          </div>
          <div id="versiones"></div>
        </div>` : ""}
      </div>`;
    }).join(""));
    $("guardar-mascaras").disabled = !editor.sucias.length;
  }

  /** Sube las máscaras modificadas. Devuelve true cuando no queda nada pendiente. */
  function guardarMascaras() {
    guardado = guardado.catch(() => {}).then(async () => {
      const sucias = editor.sucias;
      for (const capa of sucias) {
        const foto = fotoAbierta;
        capa.sucia = false;
        try {
          const archivo = await editor.exportar(capa.id);
          producto = await api("PUT", rutaProducto(`/capas/${capa.id}/mascaras/${foto}?origen=${capa.origen}`), { file: archivo });
          if (!capa.sucia) capa.origen = "manual";
        } catch (error) {
          capa.sucia = true;
          throw error;
        }
      }
      if (sucias.length) {
        pintar();
        avisar("Máscaras guardadas.");
      }
      return true;
    });
    return guardado;
  }

  async function editarCapa(id, campo, valor) {
    if (campo === "validacion") await guardarMascaras();
    actualizar(await api("PATCH", rutaProducto(`/capas/${id}`), { body: { [campo]: valor } }));
    producto.capas.forEach((capa, i) => {
      const e = editor.capas.get(capa.id);
      if (e && e.color !== tonoCapa(capa, i)) {
        e.color = tonoCapa(capa, i);
        editor.refrescarTinte(e);
      }
    });
    editor.pintar();
  }

  async function agregarCapa(evento) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    await intentar(async () => {
      const previas = new Set(producto.capas.map(c => c.id));
      producto = await api("POST", rutaProducto("/capas"), { body: { nombre: formulario.elements.nombre.value } });
      const indice = producto.capas.findIndex(c => !previas.has(c.id));
      editor.agregarCapa({ id: producto.capas[indice].id, color: tonoCapa(producto.capas[indice], indice) });
      editor.capaActiva = producto.capas[indice].id;
      formulario.reset();
      pintar();
    }, evento.submitter);
  }

  async function verVersiones(id) {
    const versiones = await api("GET", rutaProducto(`/capas/${id}/mascaras/${fotoActiva}/versiones`));
    $("versiones").innerHTML = versiones.map(v => `<p>Versión ${v.version} · ${escaparHtml(v.origen)} · ${new Date(v.creadoEn).toLocaleString("es-VE", { dateStyle: "short", timeStyle: "short" })}
      ${v.vigente ? "<strong>(en uso)</strong>" : `<button class="enlace" type="button" data-accion="restaurar" data-id="${id}" data-version="${v.version}">Restaurar</button>`}</p>`).join("");
  }

  // ---------- 2. Selección asistida y automática ----------

  async function esperarTrabajo(trabajo, mensaje) {
    const cartel = $("procesando");
    const inicio = Date.now();
    cartel.hidden = false;
    try {
      let actual = trabajo;
      while (["pendiente", "procesando"].includes(actual.estado)) {
        const segundos = Math.round((Date.now() - inicio) / 1000);
        if (segundos > 180) throw new Error("La detección tardó demasiado. Inténtalo de nuevo o marca la zona a mano.");
        cartel.textContent = `${mensaje} ${segundos ? `${segundos} s` : ""}`;
        await esperar(350);
        actual = await api("GET", `/trabajos/${trabajo.id}`);
      }
      if (actual.estado === "error") throw new Error(actual.error || "No se pudo detectar la zona.");
      return actual;
    } finally {
      cartel.hidden = true;
    }
  }

  async function detectarSeleccion() {
    const foto = fotoAbierta;
    const { puntos, caja } = editor.seleccion();
    const trabajo = await api("POST", rutaProducto(`/fotos/${foto}/segmentar`), { body: { modo: "asistida", puntos, caja } });
    await esperarTrabajo(trabajo, "Buscando el borde de la zona…");
    const propuesta = await createImageBitmap(await api("GET", `/trabajos/${trabajo.id}/mascara`, { asBlob: true }));
    if (fotoAbierta === foto) editor.proponer(propuesta);
  }

  async function detectarTodo() {
    await guardarMascaras();
    const trabajo = await api("POST", rutaProducto(`/fotos/${fotoAbierta}/segmentar`), { body: { modo: "automatica" } });
    await esperarTrabajo(trabajo, "Separando tela, piel y cabello…");
    producto = await api("POST", `/trabajos/${trabajo.id}/aplicar`);
    await reabrirFoto();
    pintar();
    avisar("Capas detectadas. Revisa los bordes y corrige lo que haga falta.");
  }

  /** Refleja en los controles el estado del editor. */
  function reflejarEditor(mensaje) {
    if (typeof mensaje === "string") avisar(mensaje, true);
    document.querySelectorAll("[data-herramienta]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.herramienta === editor.herramienta)));
    $("deshacer").disabled = !editor.hechos.length && !editor.poligono.length;
    $("rehacer").disabled = !editor.deshechos.length;
    $("zoom").textContent = `${Math.round(editor.vista.escala * 100)} %`;
    $("tamano").value = editor.tamano;
    $("tamano-valor").textContent = `${editor.tamano} px`;
    $("propuesta").hidden = !editor.propuesta;
    $("cerrar-poligono").disabled = editor.poligono.length < 3;
    $("detectar-seleccion").disabled = !(editor.caja || editor.puntos.some(p => p.incluir));
    if (producto && $("guardar-mascaras").disabled === Boolean(editor.sucias.length)) pintarCapas();
  }

  // ---------- 3. Colores ----------

  function pintarColores() {
    const capas = coloreables();
    pintarEn($("paletas-capa"), capas.map(capa => `
      <div class="paleta">
        <h3>${escaparHtml(capa.nombre)}</h3>
        <label class="ayuda">Aplicar una paleta <select id="predefinida-${capa.id}" data-paleta="${capa.id}">
          <option value="">Elegir…</option>${Object.keys(PALETAS).map(n => `<option>${n}</option>`).join("")}</select></label>
        <div class="muestras">${colores.map(c => `
          <button class="muestra" type="button" id="color-${capa.id}-${c.id}" data-accion="alternar-color" data-id="${capa.id}" data-color="${c.id}" aria-pressed="${capa.colores.includes(c.id)}">
            <i style="background:${c.hex}"></i><span>${escaparHtml(c.nombre)}<small>${c.hex}</small></span></button>`).join("")}</div>
      </div>`).join("") || '<p class="ayuda">No hay capas que puedan cambiar de color. Vuelve a la etapa 2 y marca la tela.</p>');
    pintarCombinaciones();
  }

  const combinacionesPosibles = capas => capas.reduce((n, c) => n * Math.max(1, c.colores.length), 1);

  function pintarCombinaciones() {
    const capas = coloreables().filter(c => c.colores.length);
    if (!capas.length) {
      pintarEn($("combinaciones"), '<p class="ayuda">Elige los colores de al menos una capa para generar las variantes.</p>');
      return;
    }
    const total = combinacionesPosibles(capas);
    const excede = total > MAX_COMBINACIONES;
    pintarEn($("combinaciones"), `
      <h3>Variantes a la venta</h3>
      <p class="ayuda">Una variante es una combinación que se vende y tiene existencias propias. ${capas.length > 1 ? "Puedes generar todas las combinaciones o solo las que vayas a confeccionar." : ""}</p>
      <div class="acciones"><button class="button button-primary" type="button" data-accion="generar-todas" ${excede ? "disabled" : ""}>
        ${total === 1 ? "Generar 1 variante" : `Generar ${total} variantes`}</button></div>
      ${excede ? `<p class="ayuda">Son más de ${MAX_COMBINACIONES}: genera solo las que vayas a vender.</p>` : ""}
      ${capas.length > 1 ? `<form class="mezcla" id="mezcla">${capas.map(c => `
        <label>${escaparHtml(c.nombre)}<select name="${c.id}"><option value="">Original</option>${c.colores.map(id => `<option value="${id}">${escaparHtml(colorDe(id)?.nombre || "")}</option>`).join("")}</select></label>`).join("")}
        <button class="button button-outline" type="submit">Generar esta combinación</button></form>` : ""}`);
  }

  async function guardarColoresCapa(id, lista) {
    actualizar(await api("PATCH", rutaProducto(`/capas/${id}`), { body: { colores: lista } }));
  }

  async function aplicarPaleta(idCapa, nombre) {
    const ids = [];
    for (const [nombreColor, hex] of PALETAS[nombre]) {
      let color = colores.find(c => c.hex.toUpperCase() === hex) || colores.find(c => c.nombre.toLowerCase() === nombreColor.toLowerCase());
      if (!color) {
        color = await api("POST", "/colores", { body: { nombre: nombreColor, hex } });
        colores.push(color);
      }
      ids.push(color.id);
    }
    const capa = producto.capas.find(c => c.id === idCapa);
    await guardarColoresCapa(idCapa, [...new Set([...capa.colores, ...ids])]);
  }

  async function crearColor(evento) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    await intentar(async () => {
      const color = await api("POST", "/colores", { body: { nombre: formulario.elements.nombre.value, hex: formulario.elements.hex.value } });
      colores.push(color);
      colores.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      formulario.elements.nombre.value = "";
      const capas = coloreables();
      if (capas.length === 1) await guardarColoresCapa(capas[0].id, [...capas[0].colores, color.id]);
      else pintar();
      avisar(`Color ${color.nombre} creado.`);
    }, evento.submitter);
  }

  async function generar(variantes) {
    actualizar(await api("POST", rutaProducto("/variantes"), { body: { variantes } }));
    await irA(4);
  }

  function todasLasCombinaciones() {
    return coloreables().filter(c => c.colores.length).reduce(
      (lista, capa) => lista.flatMap(previa => capa.colores.map(color => ({ ...previa, [capa.id]: color }))), [{}],
    ).map(capas => ({ capas }));
  }

  // ---------- 4. Previsualización ----------

  /** Mientras haya imágenes en cola, consulta su avance. */
  async function vigilarVariantes() {
    if (vigilando) return;
    vigilando = true;
    let fallos = 0;
    while (producto?.variantes.some(enCola) && fallos < 10) {
      await esperar(1200);
      try {
        producto = await api("GET", rutaProducto());
        fallos = 0;
        const escribiendo = etapa === 5 && document.activeElement?.matches("#publicacion input");
        if (etapa >= 4 && !escribiendo) pintar();
      } catch (error) {
        console.error(error);
        fallos += 1;
      }
    }
    vigilando = false;
  }

  function pintarRevision() {
    const { variantes } = producto;
    const zona = $("revision");
    if (!variantes.length) {
      zona.innerHTML = '<p class="ayuda">Todavía no hay variantes. Elige los colores en la etapa 3 y genéralas.</p><div class="acciones"><button class="button button-primary" type="button" data-ir="3">Ir a colores</button></div>';
      return;
    }
    const actual = variantes.find(v => v.id === varianteActiva) || variantes.find(v => v.imagen) || variantes[0];
    varianteActiva = actual.id;
    const hechas = variantes.filter(v => !enCola(v)).length;
    const porAprobar = variantes.filter(v => v.estado === "lista" && !v.desactualizada).length;
    const porRehacer = variantes.filter(v => (v.desactualizada && v.estado !== "rechazada") || v.estado === "error").length;
    const foto = producto.fotos.find(f => f.id === fotoActiva) || producto.fotos[0];
    const imagen = actual.imagenes.find(i => i.foto === foto?.id)?.imagen || actual.imagen;

    pintarEn(zona, `
      ${hechas < variantes.length ? `<p class="ayuda" role="status">Generando imágenes: ${hechas} de ${variantes.length}</p><div class="barra"><i style="width:${(hechas / variantes.length) * 100}%"></i></div>` : ""}
      <div class="comparador">
        <div>
          <div class="marco" id="marco">
            <img id="imagen-original" alt="Foto original">
            ${imagen ? `<img id="imagen-variante" src="${escaparHtml(window.resolverImagen(imagen))}" alt="${escaparHtml(producto.nombre)} en ${escaparHtml(actual.nombre)}">` : ""}
            <canvas id="capa-mascaras" hidden></canvas>
            ${foto && imagen ? `<div class="corte" id="corte"></div><span style="left:10px">Original</span><span style="right:10px">${escaparHtml(actual.nombre)}</span>
              <input type="range" id="comparar" min="0" max="100" value="${corte}" aria-label="Comparar la foto original con la variante">` : ""}
          </div>
          <div class="vistas">
            <span>Desliza sobre la foto para comparar.</span>
            ${foto ? `<label class="casilla"><input type="checkbox" id="ver-mascaras" ${vistaMascaras ? "checked" : ""}> Ver máscaras</label>` : ""}
            ${producto.fotos.length > 1 ? `<label>Foto <select id="foto-revision">${producto.fotos.map((f, i) => `<option value="${f.id}" ${f.id === foto.id ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>` : ""}
          </div>
          <div class="acciones">
            <button class="button button-primary" type="button" id="aprobar" data-accion="variante" data-hacer="aprobar" ${["lista", "rechazada"].includes(actual.estado) && !actual.desactualizada && actual.imagen ? "" : "disabled"}>Aprobar</button>
            <button class="button button-outline" type="button" id="rechazar" data-accion="variante" data-hacer="rechazar" ${["lista", "aprobada"].includes(actual.estado) ? "" : "disabled"}>Rechazar</button>
            <button class="button button-outline" type="button" id="regenerar" data-accion="variante" data-hacer="regenerar" ${enCola(actual) || !Object.keys(actual.capas).length ? "disabled" : ""}>Regenerar</button>
            <button class="button button-outline" type="button" data-accion="borrar-variante">Eliminar</button>
          </div>
        </div>
        <div>
          <div class="variantes">${variantes.map(v => `
            <div class="variante ${v.id === actual.id ? "activa" : ""}">
              <button type="button" id="var-${v.id}" data-accion="elegir-variante" data-id="${v.id}" aria-pressed="${v.id === actual.id}">
                ${v.miniatura ? `<img src="${escaparHtml(window.resolverImagen(v.miniatura))}" alt="">` : `<span class="vacia">${v.estado === "error" ? "Sin imagen" : "Generando…"}</span>`}
                ${escaparHtml(v.nombre)}</button>
              <div>${insignia(ESTADO_VARIANTE[v.estado])}${v.desactualizada && !enCola(v) ? "<p>Cambiaron las máscaras: regenérala.</p>" : ""}${v.error ? `<p>${escaparHtml(v.error)}</p>` : ""}</div>
            </div>`).join("")}</div>
          ${producto.estado === "publicada" && porRehacer ? '<p class="ayuda">Al regenerar, cada variante sale de la tienda hasta que la apruebes de nuevo.</p>' : ""}
          <div class="acciones">
            <button class="button button-outline" type="button" data-accion="todas" data-hacer="aprobar" ${porAprobar ? "" : "disabled"}>Aprobar todas (${porAprobar})</button>
            <button class="button button-outline" type="button" data-accion="todas" data-hacer="regenerar" ${porRehacer ? "" : "disabled"}>Regenerar las pendientes (${porRehacer})</button>
            <button class="button button-primary" type="button" data-ir="5">Continuar a publicación</button>
          </div>
        </div>
      </div>`);
    aplicarCorte();
    if (foto) {
      fotoBase(foto.id).then(({ url }) => { if ($("imagen-original")) $("imagen-original").src = url; })
        .catch(error => avisar(error.message, true));
      if (vistaMascaras) intentar(() => pintarMascaras(foto.id));
    }
  }

  function aplicarCorte() {
    // A la izquierda del corte queda la foto original.
    if ($("imagen-variante") && $("corte")) $("imagen-variante").style.clipPath = `inset(0 0 0 ${corte}%)`;
    if ($("corte")) $("corte").style.left = `${corte}%`;
  }

  async function pintarMascaras(idFoto) {
    const [{ imagen }, mascaras] = await Promise.all([
      fotoBase(idFoto), Promise.all(producto.capas.map(c => mascaraDe(c, idFoto)))]);
    const destino = $("capa-mascaras");
    if (!destino) return;
    destino.width = imagen.width;
    destino.height = imagen.height;
    const c = destino.getContext("2d");
    c.globalAlpha = 0.6;
    const temporal = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    temporal.canvas.width = imagen.width;
    temporal.canvas.height = imagen.height;
    mascaras.forEach((mascara, i) => {
      if (!mascara) return;
      temporal.drawImage(mascara, 0, 0, imagen.width, imagen.height);
      const datos = temporal.getImageData(0, 0, imagen.width, imagen.height);
      const tono = Number.parseInt(tonoCapa(producto.capas[i], i).slice(1), 16);
      for (let p = 0; p < datos.data.length; p += 4) {
        datos.data[p + 3] = datos.data[p];
        datos.data[p] = tono >> 16;
        datos.data[p + 1] = (tono >> 8) & 255;
        datos.data[p + 2] = tono & 255;
      }
      temporal.putImageData(datos, 0, 0);
      c.drawImage(temporal.canvas, 0, 0);
    });
    destino.hidden = !vistaMascaras;
  }

  // ---------- 5. Publicación ----------

  function pintarPublicacion() {
    const { variantes, tallas, pendientes, avisos, estado } = producto;
    const publicada = estado === "publicada";
    pintarEn($("publicacion"), `
      ${variantes.length ? `<div class="tabla"><table>
        <thead><tr><th>Variante</th><th>Estado</th>${tallas.map(t => `<th>Talla ${escaparHtml(nombreTalla(t))}</th>`).join("")}<th>Disponible</th><th>Principal</th></tr></thead>
        <tbody>${variantes.map((v, n) => `<tr>
          <td>${v.miniatura ? `<img src="${escaparHtml(window.resolverImagen(v.miniatura))}" alt="">` : ""}<strong>${escaparHtml(v.nombre)}</strong></td>
          <td>${insignia(ESTADO_VARIANTE[v.estado])}</td>
          ${tallas.map((t, i) => `<td><input type="number" min="0" step="1" inputmode="numeric" id="stock-${v.id}-${i}" data-stock="${v.id}" data-talla="${escaparHtml(t)}" value="${v.existencias[t] ?? 0}" aria-label="Existencias de ${escaparHtml(v.nombre)}, talla ${escaparHtml(nombreTalla(t))}"></td>`).join("")}
          <td><input type="checkbox" id="activa-${v.id}" data-activa="${v.id}" ${v.activa ? "checked" : ""} aria-label="${escaparHtml(v.nombre)} disponible en la tienda"></td>
          <td><input type="radio" name="predeterminada" id="pred-${v.id}" data-predeterminada="${v.id}" ${v.predeterminada ? "checked" : ""} aria-label="Mostrar primero ${escaparHtml(v.nombre)}"></td>
        </tr>`).join("")}</tbody></table></div>` : ""}
      <div class="lista-pendientes ${pendientes.length ? "" : "completa"}">
        ${pendientes.length ? `<strong>${publicada ? "Por resolver en la tienda" : "Antes de publicar"}</strong><ul>${pendientes.map(p => `<li>${escaparHtml(p)}</li>`).join("")}</ul>`
          : `<strong>${publicada ? "El producto está en la tienda." : "Todo listo para publicar."}</strong>`}
      </div>
      ${avisos.length ? `<div class="lista-pendientes"><strong>Conviene revisar</strong><ul>${avisos.map(a => `<li>${escaparHtml(a)}</li>`).join("")}</ul></div>` : ""}
      ${publicada ? `<label class="casilla"><input type="checkbox" id="destacar" ${producto.destacada ? "checked disabled" : ""}> Mostrar en la portada de la tienda</label>` : ""}
      <div class="acciones">
        ${publicada
          ? `<a class="button button-primary" href="producto.html?codigo=${encodeURIComponent(producto.codigo)}">Ver en la tienda</a>
             <button class="button button-outline" type="button" id="retirar" data-accion="retirar">Retirar de la tienda</button>`
          : `<button class="button button-primary" type="button" id="publicar" data-accion="publicar" ${pendientes.length ? "disabled" : ""}>Publicar en la tienda</button>
             <a class="button button-outline" href="administradora.html">Dejar como ${estado === "retirada" ? "retirado" : "borrador"}</a>`}
        ${estado === "borrador" ? '<button class="button button-outline" type="button" data-accion="borrar-producto">Eliminar borrador</button>' : ""}
      </div>`);
  }

  // ---------- Acciones ----------

  const ACCIONES = {
    "abrir-foto": d => cambiarFoto(d.id),
    principal: async d => actualizar(await api("POST", rutaProducto(`/fotos/${d.id}/principal`))),
    "borrar-foto": async d => {
      if (!window.confirm("¿Eliminar esta foto y sus máscaras?")) return;
      const nuevo = await api("DELETE", rutaProducto(`/fotos/${d.id}`));
      if (fotoAbierta === d.id) {
        editor.cerrar();
        fotoAbierta = null;
      }
      actualizar(nuevo);
      await abrirFoto();
    },
    "elegir-capa": d => {
      editor.capaActiva = d.id;
      editor.capas.get(d.id).visible = true;
      editor.pintar();
      pintarCapas();
    },
    "ver-capa": d => {
      const capa = editor.capas.get(d.id);
      capa.visible = !capa.visible;
      editor.pintar();
      pintarCapas();
    },
    "vaciar-capa": () => editor.vaciar(),
    "mover-capa": async d => {
      const ids = producto.capas.map(c => c.id);
      const i = ids.indexOf(d.id);
      ids.splice(i + Number(d.paso), 0, ids.splice(i, 1)[0]);
      await guardarMascaras();
      producto = await api("PUT", rutaProducto("/capas"), { body: { capas: ids } });
      await reabrirFoto();
      pintar();
    },
    "borrar-capa": async d => {
      if (!window.confirm("¿Eliminar esta capa y sus máscaras?")) return;
      const nuevo = await api("DELETE", rutaProducto(`/capas/${d.id}`));
      editor.quitarCapa(d.id);
      editor.capaActiva = nuevo.capas[0]?.id || null;
      actualizar(nuevo);
    },
    versiones: d => verVersiones(d.id),
    restaurar: async d => {
      await guardarMascaras();
      producto = await api("POST", rutaProducto(`/capas/${d.id}/mascaras/${fotoActiva}/restaurar`), { body: { version: Number(d.version) } });
      await reabrirFoto();
      pintar();
      avisar(`Versión ${d.version} restaurada.`);
    },
    "guardar-mascaras": () => guardarMascaras(),
    "detectar-seleccion": detectarSeleccion,
    "detectar-todo": detectarTodo,
    deshacer: () => editor.deshacer(),
    rehacer: () => editor.rehacer(),
    acercar: () => editor.zoom(1.3),
    alejar: () => editor.zoom(1 / 1.3),
    ajustar: () => editor.ajustar(),
    "cerrar-poligono": () => editor.cerrarPoligono(),
    "propuesta-sumar": () => editor.resolverPropuesta("sumar"),
    "propuesta-restar": () => editor.resolverPropuesta("restar"),
    "propuesta-reemplazar": () => editor.resolverPropuesta("reemplazar"),
    "propuesta-descartar": () => editor.resolverPropuesta(null),
    "alternar-color": d => {
      const { colores: actuales } = producto.capas.find(c => c.id === d.id);
      return guardarColoresCapa(d.id, actuales.includes(d.color) ? actuales.filter(c => c !== d.color) : [...actuales, d.color]);
    },
    "generar-todas": () => generar(todasLasCombinaciones()),
    "elegir-variante": d => { varianteActiva = d.id; pintar(); },
    variante: async d => actualizar(await api("POST", rutaProducto(`/variantes/${varianteActiva}/${d.hacer}`))),
    todas: async d => actualizar(await api("POST", rutaProducto(`/variantes/${d.hacer}`))),
    "borrar-variante": async () => {
      if (window.confirm("¿Eliminar esta variante?")) actualizar(await api("DELETE", rutaProducto(`/variantes/${varianteActiva}`)));
    },
    publicar: async () => {
      actualizar(await api("POST", rutaProducto("/publicar")));
      avisar("Producto publicado. Ya se ve en la tienda.");
    },
    retirar: async () => {
      if (window.confirm("¿Retirar este producto de la tienda? Podrás publicarlo otra vez.")) actualizar(await api("POST", rutaProducto("/retirar")));
    },
    "borrar-producto": async () => {
      if (!window.confirm("¿Eliminar este borrador con sus fotos? No se puede deshacer.")) return;
      await api("DELETE", rutaProducto());
      editor.cerrar();
      window.location.href = "administradora.html";
    },
  };

  async function alCambiarCampo({ target: t }) {
    const variante = (id, body) => intentar(async () => {
      try {
        actualizar(await api("PATCH", rutaProducto(`/variantes/${id}`), { body }));
      } catch (error) {
        pintar(); // El control vuelve al valor guardado.
        throw error;
      }
    });
    if (t.dataset.cambio) {
      const { cambio, id } = t.dataset;
      const valor = cambio === "nombre" ? t.value : cambio === "validacion" ? (t.checked ? "validada" : "pendiente") : t.checked;
      const bien = await intentar(async () => { await editarCapa(id, cambio, valor); return true; });
      if (!bien) pintar();
    } else if (t.dataset.paleta && t.value) await intentar(() => aplicarPaleta(t.dataset.paleta, t.value));
    else if (t.dataset.stock) await variante(t.dataset.stock, { existencias: { [t.dataset.talla]: t.value === "" ? 0 : Number(t.value) } });
    else if (t.dataset.activa) await variante(t.dataset.activa, { activa: t.checked });
    else if (t.dataset.predeterminada) await variante(t.dataset.predeterminada, { predeterminada: true });
    else if (t.id === "destacar") await intentar(async () => actualizar(await api("PATCH", rutaProducto(), { body: { destacada: true } })));
    else if (t.id === "foto-revision") { fotoActiva = t.value; pintar(); }
    else if (t.id === "ver-mascaras") {
      vistaMascaras = t.checked;
      if (vistaMascaras) await intentar(() => pintarMascaras(fotoActiva || producto.fotos[0].id));
      else $("capa-mascaras").hidden = true;
    } else if (t.id === "limites") { editor.limites = t.checked; editor.pintar(); }
  }

  function alDeslizar({ target: t }) {
    if (t.id === "comparar") { corte = Number(t.value); aplicarCorte(); }
    if (t.id === "tamano") { editor.tamano = Number(t.value); reflejarEditor(); }
    if (t.id === "intensidad") { editor.intensidad = t.value / 100; $("intensidad-valor").textContent = `${t.value} %`; }
    if (t.id === "opacidad") { editor.opacidad = t.value / 100; editor.pintar(); }
    const color = $("nuevo-color").elements;
    if (t === color.selector) color.hex.value = t.value.toUpperCase();
    if (t === color.hex && /^#[0-9a-f]{6}$/i.test(t.value)) color.selector.value = t.value;
  }

  function conectar() {
    const pagina = $("producto-admin");
    pagina.addEventListener("click", evento => {
      const boton = evento.target.closest("button");
      if (!boton) return;
      const { accion, herramienta, etapa: destino, ir } = boton.dataset;
      if (destino || ir) irA(Number(destino || ir));
      else if (herramienta) {
        if (!herramienta.startsWith("poligono")) editor.poligono = [];
        editor.herramienta = herramienta;
        editor.pintar();
        reflejarEditor();
      } else if (ACCIONES[accion]) {
        intentar(() => ACCIONES[accion](boton.dataset), boton).then(() => { if (etapa === 2) reflejarEditor(); });
      }
    });
    pagina.addEventListener("change", alCambiarCampo);
    pagina.addEventListener("input", alDeslizar);
    pagina.addEventListener("submit", evento => {
      if (evento.target.id !== "mezcla") return;
      evento.preventDefault();
      const capas = Object.fromEntries([...new FormData(evento.target)].filter(([, color]) => color));
      intentar(() => generar([{ capas }]), evento.submitter);
    });
    $("form-info").addEventListener("submit", guardarInformacion);
    $("nueva-capa").addEventListener("submit", agregarCapa);
    $("nuevo-color").addEventListener("submit", crearColor);

    const zona = $("soltar");
    $("archivos").addEventListener("change", evento => {
      const archivos = [...evento.target.files];
      evento.target.value = "";
      subirFotos(archivos);
    });
    for (const tipo of ["dragenter", "dragover", "dragleave", "drop"]) {
      zona.addEventListener(tipo, evento => {
        evento.preventDefault();
        zona.classList.toggle("encima", ["dragenter", "dragover"].includes(tipo));
        if (tipo === "drop") subirFotos([...evento.dataTransfer.files]);
      });
    }
    window.addEventListener("beforeunload", evento => { if (editor.sucias.length) evento.preventDefault(); });
  }

  async function iniciar() {
    if (!localStorage.getItem(window.API_SESSION_KEY)) {
      window.location.replace("login.html");
      return;
    }
    editor = new window.EditorMascaras($("editor"), { alCambiar: reflejarEditor });
    conectar();
    pintar();
    const codigo = new URLSearchParams(window.location.search).get("codigo");
    await intentar(async () => {
      [colores, capacidades] = await Promise.all([api("GET", "/colores"), api("GET", "/capacidades")]);
      if (!capacidades.disponible) avisar("El procesador de imágenes está apagado: no se podrán subir fotos ni generar colores.", true);
      if (!codigo) return;
      producto = await api("GET", `/productos/${encodeURIComponent(codigo)}`);
      llenarInformacion();
      if (producto.fotos.length) await irA(producto.variantes.length ? 4 : 2);
      else pintar();
      vigilarVariantes();
    });
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
