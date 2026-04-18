# Chat del Salón

> Aplicación web colaborativa para la asignatura **Arquitectura en la Nube** — Universidad de la Costa (CUC).

![Node](https://img.shields.io/badge/node-22_LTS-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/express-4.x-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?logo=mongodb&logoColor=white)
![Azure](https://img.shields.io/badge/Azure-App_Service-0078D4?logo=microsoftazure&logoColor=white)
![Blob](https://img.shields.io/badge/Azure-Blob_Storage-0078D4?logo=microsoftazure&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

Aplicación monolítica con backend Node/Express, frontend SPA con Three.js + GSAP, persistencia en MongoDB Atlas y almacenamiento de imágenes en Azure Blob Storage. Desplegada en Azure App Service (F1 Linux).

URL productiva: **https://isaias-chat-salon-cuc.azurewebsites.net**

---

## Stack

- **Node 22 LTS** + **Express 4** + **Mongoose**
- **bcryptjs** (passwords + respuesta de seguridad)
- **multer** + **@azure/storage-blob** (subida de imágenes)
- **Tailwind CSS** (CDN) + **Three.js r128** + **GSAP 3** (UI 3D)
- **MongoDB Atlas** M0 Free · **Azure Blob Storage** Standard LRS · **Azure App Service** F1

## Funcionalidades

- Registro e inicio de sesión (estudiante / profesor).
- RBAC: solo profesores crean tareas (código compartido `CODIGO_PROFESOR`).
- Chat grupal con imágenes.
- Tickets de soporte entre estudiantes con hilo de respuestas.
- Foto de perfil (avatar).
- Recuperación de contraseña con pregunta de seguridad.
- Interfaz con animaciones 3D (partículas, icosaedros, parallax).

## Arquitectura

![Arquitectura Chat del Salón](docs/arquitectura.png)

Tres capas desacopladas: cliente SPA → API REST en App Service → MongoDB Atlas + Azure Blob Storage. El navegador lee imágenes directamente del blob público para reducir carga en el App Service.

Ver detalle completo en [`docs/Chat-del-Salon_Informe_v3.1.docx`](docs/Chat-del-Salon_Informe_v3.1.docx) y runbook en [`docs/Runbook-v3.1.md`](docs/Runbook-v3.1.md).

## Estructura del repositorio

```
.
├── server.js              # API Express v3.1 (18 endpoints)
├── package.json           # Dependencias (Node 22)
├── public/
│   └── index.html         # SPA con Three.js + GSAP
├── docs/
│   ├── arquitectura.png   # Diagrama
│   ├── Runbook-v3.1.md    # Guía operativa
│   └── Chat-del-Salon_Informe_v3.1.docx
├── .env.example           # Plantilla de variables
├── .gitignore
└── README.md
```

## Variables de entorno

Copia `.env.example` a `.env` (local) o configúralas en el App Service:

| Nombre | Descripción |
|---|---|
| `MONGO_URI` | Cadena de conexión de MongoDB Atlas. |
| `AZURE_STORAGE_CONNECTION_STRING` | Connection string del Storage Account. |
| `BLOB_CONTAINER` | Nombre del contenedor (p.ej. `cchat-nube`). |
| `CODIGO_PROFESOR` | Código compartido para registro como profesor. |
| `PORT` | Puerto de escucha (default 3000 local, 8080 en Azure). |

## Desarrollo local

```bash
git clone https://github.com/isaias-sanchez/rubrica-arquitectura-en-la-nube-.git
cd rubrica-arquitectura-en-la-nube-
npm install
cp .env.example .env      # y completa los valores
npm start
# http://localhost:3000
```

## Despliegue en Azure

```bash
# desde la raíz del repo, empaqueta y sube
zip -r chat-nube-v3.1.zip server.js package.json public/
az webapp deploy \
  --resource-group rg-chat-nube \
  --name isaias-chat-salon-cuc \
  --src-path chat-nube-v3.1.zip \
  --type zip
```

Verificar: `curl https://isaias-chat-salon-cuc.azurewebsites.net/health`

## API REST (resumen)

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/register` | Registro (acepta código de profesor y pregunta de seguridad). |
| POST | `/login` | Login con bcrypt. |
| GET  | `/recuperar/:username` | Devuelve pregunta de seguridad. |
| POST | `/recuperar` | Reinicia contraseña con la respuesta. |
| PATCH | `/usuario/avatar` | Actualiza avatar. |
| GET / POST / DELETE | `/mensajes[/:id]` | CRUD chat. |
| GET / POST / PATCH / DELETE | `/tareas`, `/tarea/...` | Tareas (RBAC profesor). |
| GET / POST / PATCH | `/tickets`, `/ticket/...` | Tickets y respuestas. |
| POST | `/upload` | Sube imagen a Azure Blob (5 MB máx). |
| GET  | `/health` | Healthcheck + versión. |

Detalle completo en el informe.

## Licencia

MIT © Isaías García García — 2026
