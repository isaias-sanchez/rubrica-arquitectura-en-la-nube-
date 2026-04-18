---
version: "3.1.0"
feature: "RBAC + Azure Blob Storage + UI 3D + Recuperación de contraseña"
fecha: 2026-04-18
app: isaias-chat-salon-cuc.azurewebsites.net
---

# Runbook de despliegue · v3.1 "Nube Nocturna + Recuperación"

## Qué cambia respecto a v3.0

| Área | Cambio |
|---|---|
| **Nuevo flujo** | Recuperación de contraseña vía pregunta de seguridad. 2 pasos: pide username → devuelve pregunta → valida respuesta y actualiza contraseña. |
| **Modelo Usuario** | Se agregan `preguntaSeguridad: String` y `respuestaSeguridadHash: String` (bcrypt, normalizada a lowercase/trim). |
| **Endpoints nuevos** | `GET /recuperar/:username` (devuelve pregunta) y `POST /recuperar` (valida y actualiza). |
| **Registro** | Checkbox opcional "Configurar pregunta de seguridad" → 5 preguntas preset + respuesta. |
| **Login** | Link "¿Olvidaste tu contraseña?" abre modal de 2 pasos. |
| **Backend** | Bump a v3.1.0. `/health` ahora reporta también `blobContainer`. |

Total v3.1: **18 endpoints, 4 modelos**.

---

## Variables de entorno (Web App)

Portal → Web App `isaias-chat-salon-cuc` → Configuración → Variables de entorno:

| Nombre | Valor |
|---|---|
| `MONGO_URI` | (ya existente) |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` |
| `WEBSITE_NODE_DEFAULT_VERSION` | `~22` |
| `AZURE_STORAGE_CONNECTION_STRING` | `DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net` |
| `CODIGO_PROFESOR` | `CUC2026PROF` |
| `BLOB_CONTAINER` | `cchat-nube` *(ajustado al nombre real del contenedor creado)* |

> Importante: si el contenedor en el Storage Account se llama `cchat-nube` y no `uploads`, **debe** estar la variable `BLOB_CONTAINER=cchat-nube` o las subidas de imagen fallarán con *"The specified container does not exist"*.

---

## Comando de despliegue

Desde Azure Cloud Shell (subir `chat-nube-v3.1.zip` con el icono de upload):

```bash
az webapp deploy \
  --resource-group rg-chat-nube \
  --name isaias-chat-salon-cuc \
  --src-path chat-nube-v3.1.zip \
  --type zip
```

Tiempo esperado: 2–5 minutos.

---

## Verificación post-deploy

### Health check
```bash
curl https://isaias-chat-salon-cuc.azurewebsites.net/health
```

Respuesta esperada:
```json
{
  "status": "ok",
  "version": "3.1.0",
  "mongo": "conectado",
  "blobStorage": "conectado",
  "blobContainer": "cchat-nube",
  "modelos": ["Usuario", "Mensaje", "Tarea", "Ticket"],
  "features": [
    "RBAC profesor/estudiante",
    "Upload de imágenes a Azure Blob",
    "UI 3D (Three.js + GSAP)",
    "Recuperación de contraseña"
  ],
  "uptime": <bajo porque acaba de reiniciar>
}
```

### Pruebas funcionales nuevas (v3.1)

1. **Registro con pregunta de seguridad**:
   - Marcar el checkbox "Configurar pregunta de seguridad"
   - Elegir una pregunta del desplegable
   - Escribir la respuesta (se guarda en minúsculas y con trim, hasheada con bcrypt)
2. **Recuperar contraseña**:
   - Click en "¿Olvidaste tu contraseña?" debajo de los botones del login
   - Paso 1: ingresar el username → el backend responde con la pregunta configurada
   - Paso 2: responder la pregunta + escribir nueva contraseña + confirmación
   - Al enviar, login inmediato con la nueva contraseña
3. **Caso sin pregunta configurada**: el endpoint `GET /recuperar/:username` responde `404 "No hay pregunta de seguridad configurada"` (no revela si el usuario existe o no).

---

## Troubleshooting

| Síntoma | Causa probable | Fix |
|---|---|---|
| `POST /recuperar` devuelve 401 | Respuesta incorrecta (o mayúsculas/tildes distintas) | Intentar la respuesta normalizada. La respuesta guardada es `.trim().toLowerCase()`. |
| `GET /recuperar/:username` devuelve 404 | Usuario no existe o no configuró pregunta | Registrar de nuevo marcando "Configurar pregunta de seguridad" |
| Error "The specified container does not exist" al subir imagen | Variable `BLOB_CONTAINER` no coincide con el nombre real | Establecer `BLOB_CONTAINER=cchat-nube` en las env vars del Web App → Aplicar |
| Health reporta `blobStorage: "no configurado"` | Falta `AZURE_STORAGE_CONNECTION_STRING` o está mal formada | Pegar connection string completa desde Storage Account → Claves de acceso |
| `/tarea` responde 403 | Usuario no es profesor | Registrarse con código `CUC2026PROF` o actualizar el rol en Mongo |

---

## Rollback

```bash
az webapp deploy \
  --resource-group rg-chat-nube \
  --name isaias-chat-salon-cuc \
  --src-path chat-nube-v3.zip \
  --type zip
```

---

## Estructura del ZIP v3.1

```
chat-nube-v3.1.zip (20 KB, 4 archivos)
├── server.js          21 KB  (backend v3.1 con recuperación)
├── package.json       581 B
└── public/
    └── index.html     69 KB  (frontend con modal recuperar)
```

---

## Referencias

- [[ADR-004 - Arquitectura v3 (roles, imagenes, UI 3D)]]
- [[Despliegue v3 - Runbook (roles, imagenes, UI 3D)]] (v3.0)
- [[Modelo - Tarea]]
- [[Modelo - Ticket]]
