// server.js — Chat del salón v3 (proyecto final Arquitectura en la Nube)
// Autor: Isaias · Cumple rúbrica + mejoras:
//   - 4 modelos Mongoose (Usuario, Mensaje, Tarea, Ticket)
//   - RBAC: solo profesores crean tareas (código secreto en registro)
//   - Carga de imágenes a Azure Blob Storage (chat, tareas, tickets, avatar)
//   - 16 endpoints REST
// Servicios Azure usados: App Service (Linux, Node 22) + Storage Account (Blob)
// Base de datos: MongoDB Atlas (M0 free)

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const { BlobServiceClient } = require("@azure/storage-blob");

const app = express();

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ───────────────────────── Config y secretos ─────────────────────────
const MONGO_URI = process.env.MONGO_URI;
const AZURE_STORAGE_CONNECTION_STRING = process.env.AZURE_STORAGE_CONNECTION_STRING || "";
const CODIGO_PROFESOR = process.env.CODIGO_PROFESOR || "CUC2026PROF";
const BLOB_CONTAINER = process.env.BLOB_CONTAINER || "uploads";

if (!MONGO_URI) {
    console.error("❌ Falta MONGO_URI en las variables de entorno.");
    process.exit(1);
}

mongoose.connect(MONGO_URI)
    .then(() => console.log("✅ Conectado a MongoDB"))
    .catch(err => console.error("❌ Error conectando a MongoDB:", err.message));

// ───────────────────────── Azure Blob Storage ─────────────────────────
let blobContainerClient = null;
if (AZURE_STORAGE_CONNECTION_STRING) {
    try {
        const blobServiceClient = BlobServiceClient.fromConnectionString(AZURE_STORAGE_CONNECTION_STRING);
        blobContainerClient = blobServiceClient.getContainerClient(BLOB_CONTAINER);
        console.log(`✅ Conectado a Blob Storage: container "${BLOB_CONTAINER}"`);
    } catch (err) {
        console.error("⚠️ Error configurando Blob Storage:", err.message);
    }
} else {
    console.warn("⚠️ AZURE_STORAGE_CONNECTION_STRING no definida — /upload deshabilitado");
}

// multer: guardar archivos en memoria (hasta 5MB) antes de subirlos a Blob
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

// ───────────────────────── Modelos ─────────────────────────
const UsuarioSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true, trim: true },
    passwordHash: { type: String, required: true },
    rol: { type: String, enum: ["estudiante", "profesor"], default: "estudiante" },
    avatarUrl: { type: String, default: "" },
    preguntaSeguridad: { type: String, default: "" },
    respuestaSeguridadHash: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now }
});
const Usuario = mongoose.model("Usuario", UsuarioSchema);

const MensajeSchema = new mongoose.Schema({
    de: { type: String, required: true },
    para: { type: String, default: null }, // null = chat grupal del salón
    mensaje: { type: String, default: "", maxlength: 500 },
    imagenUrl: { type: String, default: "" },
    fecha: { type: Date, default: Date.now }
});
const Mensaje = mongoose.model("Mensaje", MensajeSchema);

const TareaSchema = new mongoose.Schema({
    titulo: { type: String, required: true, maxlength: 100, trim: true },
    descripcion: { type: String, maxlength: 500, default: "" },
    asignadoA: { type: String, required: true }, // username
    creadoPor: { type: String, required: true }, // username (debe ser profesor)
    estado: { type: String, enum: ["pendiente", "en_progreso", "completada"], default: "pendiente" },
    prioridad: { type: String, enum: ["baja", "media", "alta"], default: "media" },
    fechaLimite: { type: Date, default: null },
    imagenUrl: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now }
});
const Tarea = mongoose.model("Tarea", TareaSchema);

const TicketSchema = new mongoose.Schema({
    titulo: { type: String, required: true, maxlength: 100, trim: true },
    descripcion: { type: String, required: true, maxlength: 1000 },
    creadoPor: { type: String, required: true }, // username
    categoria: { type: String, enum: ["academico", "tecnico", "otro"], default: "otro" },
    prioridad: { type: String, enum: ["baja", "media", "alta"], default: "media" },
    estado: { type: String, enum: ["abierto", "en_revision", "resuelto", "cerrado"], default: "abierto" },
    respuesta: { type: String, default: "" },
    imagenUrl: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});
const Ticket = mongoose.model("Ticket", TicketSchema);

// ───────────────────────── Helpers ─────────────────────────
async function esProfesor(username) {
    if (!username) return false;
    const u = await Usuario.findOne({ username }, "rol");
    return !!u && u.rol === "profesor";
}

function slugFilename(original) {
    const ts = Date.now();
    const rand = Math.random().toString(36).slice(2, 8);
    const safe = String(original || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-40);
    return `${ts}-${rand}-${safe}`;
}

// ───────────────────────── Rutas: Autenticación ─────────────────────────

// POST /registro — acepta { username, password, codigoProfesor?, preguntaSeguridad?, respuestaSeguridad? }
app.post("/registro", async (req, res) => {
    try {
        const { username, password, codigoProfesor, preguntaSeguridad, respuestaSeguridad } = req.body;
        if (!username || !password) return res.status(400).json({ error: "username y password son obligatorios" });
        if (password.length < 4) return res.status(400).json({ error: "La contraseña debe tener al menos 4 caracteres" });

        // Determinar rol
        let rol = "estudiante";
        if (codigoProfesor && codigoProfesor.trim() !== "") {
            if (codigoProfesor === CODIGO_PROFESOR) {
                rol = "profesor";
            } else {
                return res.status(403).json({ error: "Código de profesor inválido" });
            }
        }

        const passwordHash = await bcrypt.hash(password, 10);

        // Pregunta de seguridad (opcional pero recomendada)
        const campos = { username, passwordHash, rol };
        if (preguntaSeguridad && respuestaSeguridad) {
            if (String(respuestaSeguridad).trim().length < 2) {
                return res.status(400).json({ error: "La respuesta de seguridad debe tener al menos 2 caracteres" });
            }
            // Normalizamos la respuesta a lowercase/trim antes de hashear para UX más tolerante
            const respNorm = String(respuestaSeguridad).trim().toLowerCase();
            campos.preguntaSeguridad = String(preguntaSeguridad).trim().slice(0, 200);
            campos.respuestaSeguridadHash = await bcrypt.hash(respNorm, 10);
        }

        const nuevo = new Usuario(campos);
        await nuevo.save();
        res.status(201).json({
            ok: true,
            username: nuevo.username,
            rol: nuevo.rol,
            tienePreguntaSeguridad: !!nuevo.preguntaSeguridad
        });
    } catch (err) {
        if (err.code === 11000) return res.status(409).json({ error: "El usuario ya existe" });
        res.status(500).json({ error: "Error al registrar usuario" });
    }
});

// GET /recuperar/:username — devuelve la pregunta de seguridad (no expone si existe el usuario)
app.get("/recuperar/:username", async (req, res) => {
    try {
        const user = await Usuario.findOne({ username: req.params.username }, "preguntaSeguridad");
        if (!user || !user.preguntaSeguridad) {
            // Respuesta ambigua para no revelar si el usuario existe
            return res.status(404).json({ error: "No hay pregunta de seguridad configurada para este usuario" });
        }
        res.json({ pregunta: user.preguntaSeguridad });
    } catch (err) {
        res.status(500).json({ error: "Error al consultar pregunta de seguridad" });
    }
});

// POST /recuperar — { username, respuestaSeguridad, nuevaPassword } → resetea password
app.post("/recuperar", async (req, res) => {
    try {
        const { username, respuestaSeguridad, nuevaPassword } = req.body;
        if (!username || !respuestaSeguridad || !nuevaPassword) {
            return res.status(400).json({ error: "username, respuestaSeguridad y nuevaPassword son obligatorios" });
        }
        if (nuevaPassword.length < 4) {
            return res.status(400).json({ error: "La nueva contraseña debe tener al menos 4 caracteres" });
        }

        const user = await Usuario.findOne({ username });
        if (!user || !user.respuestaSeguridadHash) {
            return res.status(404).json({ error: "No se puede recuperar la contraseña para este usuario" });
        }

        const respNorm = String(respuestaSeguridad).trim().toLowerCase();
        const ok = await bcrypt.compare(respNorm, user.respuestaSeguridadHash);
        if (!ok) return res.status(401).json({ error: "Respuesta de seguridad incorrecta" });

        user.passwordHash = await bcrypt.hash(nuevaPassword, 10);
        await user.save();
        res.json({ ok: true, username: user.username, mensaje: "Contraseña actualizada correctamente" });
    } catch (err) {
        res.status(500).json({ error: "Error al recuperar contraseña" });
    }
});

// POST /login
app.post("/login", async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await Usuario.findOne({ username });
        if (!user) return res.status(401).json({ error: "Credenciales incorrectas" });

        const match = await bcrypt.compare(password, user.passwordHash);
        if (!match) return res.status(401).json({ error: "Credenciales incorrectas" });

        res.json({ ok: true, username: user.username, rol: user.rol, avatarUrl: user.avatarUrl || "" });
    } catch (err) {
        res.status(500).json({ error: "Error al iniciar sesión" });
    }
});

// GET /usuarios
app.get("/usuarios", async (req, res) => {
    try {
        const usuarios = await Usuario.find({}, "username rol avatarUrl");
        res.json(usuarios);
    } catch (err) {
        res.status(500).json({ error: "Error al obtener usuarios" });
    }
});

// PATCH /usuario/avatar — actualiza avatar del usuario
app.patch("/usuario/avatar", async (req, res) => {
    try {
        const { username, avatarUrl } = req.body;
        if (!username) return res.status(400).json({ error: "username es obligatorio" });
        const u = await Usuario.findOneAndUpdate(
            { username },
            { avatarUrl: avatarUrl || "" },
            { new: true }
        );
        if (!u) return res.status(404).json({ error: "Usuario no encontrado" });
        res.json({ ok: true, username: u.username, avatarUrl: u.avatarUrl });
    } catch (err) {
        res.status(500).json({ error: "Error al actualizar avatar" });
    }
});

// ───────────────────────── Rutas: Upload de imágenes ─────────────────────────

// POST /upload — recibe archivo (multipart) y lo sube a Azure Blob. Devuelve URL pública.
app.post("/upload", upload.single("imagen"), async (req, res) => {
    try {
        if (!blobContainerClient) {
            return res.status(503).json({ error: "Blob Storage no configurado" });
        }
        if (!req.file) {
            return res.status(400).json({ error: "No se recibió archivo (campo: imagen)" });
        }

        const mimetype = req.file.mimetype || "application/octet-stream";
        if (!mimetype.startsWith("image/")) {
            return res.status(400).json({ error: "Solo se permiten imágenes" });
        }

        const blobName = slugFilename(req.file.originalname);
        const blockBlobClient = blobContainerClient.getBlockBlobClient(blobName);
        await blockBlobClient.uploadData(req.file.buffer, {
            blobHTTPHeaders: { blobContentType: mimetype }
        });

        res.status(201).json({
            ok: true,
            url: blockBlobClient.url,
            nombre: blobName,
            tamano: req.file.size,
            tipo: mimetype
        });
    } catch (err) {
        console.error("Error /upload:", err.message);
        res.status(500).json({ error: "Error al subir imagen: " + err.message });
    }
});

// ───────────────────────── Rutas: Mensajes ─────────────────────────

// GET /mensajes/:usuario — global + privados del usuario
app.get("/mensajes/:usuario", async (req, res) => {
    try {
        const { usuario } = req.params;
        const mensajes = await Mensaje.find({
            $or: [{ para: null }, { para: usuario }, { de: usuario }]
        }).sort({ fecha: 1 });
        res.json(mensajes);
    } catch (err) {
        res.status(500).json({ error: "Error al obtener mensajes" });
    }
});

// POST /mensaje — ahora acepta imagenUrl opcional
app.post("/mensaje", async (req, res) => {
    try {
        const { de, para, mensaje, imagenUrl } = req.body;
        if (!de) return res.status(400).json({ error: "de es obligatorio" });
        if (!mensaje && !imagenUrl) {
            return res.status(400).json({ error: "debe enviar mensaje o imagenUrl" });
        }

        const nuevo = new Mensaje({
            de,
            para: para || null,
            mensaje: mensaje || "",
            imagenUrl: imagenUrl || ""
        });
        await nuevo.save();
        res.status(201).json(nuevo);
    } catch (err) {
        res.status(500).json({ error: "Error al guardar mensaje" });
    }
});

// ───────────────────────── Rutas: Tareas ─────────────────────────

// GET /tareas — todas las tareas (ordenadas por fecha)
app.get("/tareas", async (req, res) => {
    try {
        const tareas = await Tarea.find({}).sort({ createdAt: -1 });
        res.json(tareas);
    } catch (err) {
        res.status(500).json({ error: "Error al obtener tareas" });
    }
});

// GET /tareas/:usuario — solo las asignadas al usuario
app.get("/tareas/:usuario", async (req, res) => {
    try {
        const { usuario } = req.params;
        const tareas = await Tarea.find({ asignadoA: usuario }).sort({ createdAt: -1 });
        res.json(tareas);
    } catch (err) {
        res.status(500).json({ error: "Error al obtener tareas del usuario" });
    }
});

// POST /tarea — SOLO PROFESORES
app.post("/tarea", async (req, res) => {
    try {
        const { titulo, descripcion, asignadoA, creadoPor, prioridad, fechaLimite, imagenUrl } = req.body;
        if (!titulo || !asignadoA || !creadoPor) {
            return res.status(400).json({ error: "titulo, asignadoA y creadoPor son obligatorios" });
        }

        // RBAC: solo profesores pueden crear tareas
        const autorizado = await esProfesor(creadoPor);
        if (!autorizado) {
            return res.status(403).json({
                error: "Solo los profesores pueden crear tareas. Regístrate con el código de profesor."
            });
        }

        // Validar que el usuario asignado exista
        const existe = await Usuario.findOne({ username: asignadoA });
        if (!existe) return res.status(404).json({ error: `Usuario ${asignadoA} no existe` });

        const nueva = new Tarea({
            titulo,
            descripcion: descripcion || "",
            asignadoA,
            creadoPor,
            prioridad: prioridad || "media",
            fechaLimite: fechaLimite || null,
            imagenUrl: imagenUrl || ""
        });
        await nueva.save();
        res.status(201).json(nueva);
    } catch (err) {
        res.status(500).json({ error: "Error al crear tarea" });
    }
});

// PATCH /tarea/:id — actualizar estado/campos
app.patch("/tarea/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const actualizaciones = {};
        ["titulo", "descripcion", "estado", "prioridad", "fechaLimite", "asignadoA", "imagenUrl"].forEach(k => {
            if (req.body[k] !== undefined) actualizaciones[k] = req.body[k];
        });

        const tarea = await Tarea.findByIdAndUpdate(id, actualizaciones, { new: true, runValidators: true });
        if (!tarea) return res.status(404).json({ error: "Tarea no encontrada" });
        res.json(tarea);
    } catch (err) {
        res.status(500).json({ error: "Error al actualizar tarea" });
    }
});

// DELETE /tarea/:id
app.delete("/tarea/:id", async (req, res) => {
    try {
        const tarea = await Tarea.findByIdAndDelete(req.params.id);
        if (!tarea) return res.status(404).json({ error: "Tarea no encontrada" });
        res.json({ ok: true, eliminada: tarea._id });
    } catch (err) {
        res.status(500).json({ error: "Error al eliminar tarea" });
    }
});

// ───────────────────────── Rutas: Tickets ─────────────────────────

// GET /tickets
app.get("/tickets", async (req, res) => {
    try {
        const tickets = await Ticket.find({}).sort({ createdAt: -1 });
        res.json(tickets);
    } catch (err) {
        res.status(500).json({ error: "Error al obtener tickets" });
    }
});

// POST /ticket
app.post("/ticket", async (req, res) => {
    try {
        const { titulo, descripcion, creadoPor, categoria, prioridad, imagenUrl } = req.body;
        if (!titulo || !descripcion || !creadoPor) {
            return res.status(400).json({ error: "titulo, descripcion y creadoPor son obligatorios" });
        }

        const nuevo = new Ticket({
            titulo,
            descripcion,
            creadoPor,
            categoria: categoria || "otro",
            prioridad: prioridad || "media",
            imagenUrl: imagenUrl || ""
        });
        await nuevo.save();
        res.status(201).json(nuevo);
    } catch (err) {
        res.status(500).json({ error: "Error al crear ticket" });
    }
});

// PATCH /ticket/:id
app.patch("/ticket/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const actualizaciones = { updatedAt: Date.now() };
        ["titulo", "descripcion", "categoria", "prioridad", "estado", "respuesta", "imagenUrl"].forEach(k => {
            if (req.body[k] !== undefined) actualizaciones[k] = req.body[k];
        });

        const ticket = await Ticket.findByIdAndUpdate(id, actualizaciones, { new: true, runValidators: true });
        if (!ticket) return res.status(404).json({ error: "Ticket no encontrado" });
        res.json(ticket);
    } catch (err) {
        res.status(500).json({ error: "Error al actualizar ticket" });
    }
});

// DELETE /ticket/:id
app.delete("/ticket/:id", async (req, res) => {
    try {
        const ticket = await Ticket.findByIdAndDelete(req.params.id);
        if (!ticket) return res.status(404).json({ error: "Ticket no encontrado" });
        res.json({ ok: true, eliminado: ticket._id });
    } catch (err) {
        res.status(500).json({ error: "Error al eliminar ticket" });
    }
});

// ───────────────────────── Healthcheck ─────────────────────────
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        version: "3.1.0",
        mongo: mongoose.connection.readyState === 1 ? "conectado" : "desconectado",
        blobStorage: blobContainerClient ? "conectado" : "no configurado",
        blobContainer: BLOB_CONTAINER,
        modelos: ["Usuario", "Mensaje", "Tarea", "Ticket"],
        features: ["RBAC profesor/estudiante", "Upload de imágenes", "UI 3D", "Recuperación de contraseña"],
        uptime: process.uptime()
    });
});

// ───────────────────────── Arranque ─────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 Servidor v3.1 corriendo en puerto ${PORT}`);
    console.log(`📦 Modelos: Usuario, Mensaje, Tarea, Ticket`);
    console.log(`🔐 RBAC activo · código de profesor: ${CODIGO_PROFESOR.slice(0, 3)}***`);
    console.log(`🖼️  Blob Storage: ${blobContainerClient ? `activo (container: ${BLOB_CONTAINER})` : "deshabilitado"}`);
    console.log(`🔑 Recuperación de contraseña: habilitada (vía pregunta de seguridad)`);
});
