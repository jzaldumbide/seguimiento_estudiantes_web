# Seguimiento de Proyectos Estudiantiles (`seguimiento_estudiantes_web`)

![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Render%20Ready-4169E1?logo=postgresql&logoColor=white)
![Render](https://img.shields.io/badge/Deploy-Render%20Blueprint-46E3B7)

Aplicación web lista para desplegar en **Render** que permite a un docente monitorear **commits, participación por integrante y ritmo de avance** de los repositorios de GitHub donde es colaborador (públicos y privados), mientras los estudiantes consultan un **dashboard comparativo** para ver cómo avanza su grupo frente al resto de la clase.

---

## Funcionalidades principales

### 1. Dashboard público comparativo (`/`)
- **KPIs generales de la clase**: total de grupos, commits acumulados, ritmo de los últimos 7 días y avance promedio hacia la meta.
- **Gráficas interactivas (Chart.js autoalojado)**:
  - Comparativa de commits totales vs. últimos 7 días por grupo.
  - Evolución semanal comparativa de los grupos (últimas 8 semanas).
- **Ranking comparativo de grupos**: ordena los equipos por índice comparativo (meta + volumen relativo + ritmo semanal + consistencia), con barra de progreso, estado (`Activo`, `Ritmo moderado`, `Inactivo`) y búsqueda/filtro por curso.
- **Detalle por grupo (Modal)**: al hacer clic en cualquier fila muestra descripción, lenguajes, ramas, Pull Requests, desglose de **participación por autor (%)** y los últimos 60 commits enlazados directamente a GitHub.

### 2. Módulo privado de administración docente (`/admin`)
- **Acceso exclusivo del profesor**: autenticado mediante correo y contraseña configurados por variables de entorno (`ADMIN_EMAIL` / `ADMIN_PASSWORD`), con cookie de sesión firmada `HttpOnly`, `SameSite=Lax` (prefijo `__Host-` en HTTPS producción) y protección CSRF por *Fetch Metadata*.
- **Tres formas de agregar repositorios**:
  1. **Por URL individual** (acepta `https://github.com/owner/repo`, `.git`, SSH o `owner/repo`) asignando nombre del grupo, curso, integrantes y meta de commits.
  2. **Carga masiva**: pega hasta 50 URLs (una por línea o `Nombre del Grupo | URL`).
  3. **Auto-descubrimiento de repos de colaborador**: consulta automáticamente los repositorios de GitHub donde eres colaborador para agregarlos con un clic.
- **Control total**: sincronización individual o masiva, sincronización automática periódica, edición de metas/visibilidad, alertas de grupos inactivos (`> 7 días`) y **exportación CSV** para calificación.

---

## Arquitectura y almacenamiento

- **En Render (Producción)**: cuando `DATABASE_URL` está configurada (provista automáticamente por `render.yaml`), usa **PostgreSQL** (`pg`) creando las tablas de forma automática al iniciar.
- **En local (Desarrollo)**: si `DATABASE_URL` está vacía, utiliza automáticamente almacenamiento local atómico en `data/db.json` sin necesidad de instalar PostgreSQL.

```text
seguimiento_estudiantes_web/
├── render.yaml                      # Blueprint de Render (Web Service + PostgreSQL)
├── package.json
├── .env.example
├── src/
│   ├── server.js                    # Express 5 + CSP con nonces + cabeceras de seguridad
│   ├── config.js                    # Configuración de variables de entorno
│   ├── db/
│   │   ├── store.js                 # Selector automático PostgreSQL / JSON local
│   │   ├── postgres_store.js        # Persistencia PostgreSQL para Render
│   │   └── json_store.js            # Persistencia local para desarrollo/pruebas
│   ├── services/
│   │   ├── auth_service.js          # Sesiones firmadas HMAC-SHA256 y cookies seguras
│   │   ├── github_service.js        # Cliente GitHub REST API v3 (commits, ramas, PRs, colaboradores)
│   │   └── analytics_service.js     # Índice comparativo, ranking, tendencias y CSV
│   └── routes/
│       ├── public_routes.js         # API pública del dashboard y detalle por grupo
│       └── admin_routes.js          # API protegida del módulo docente
├── public/
│   ├── index.html                   # Dashboard comparativo para estudiantes
│   ├── admin.html                   # Panel privado del docente
│   ├── css/styles.css               # Tema claro/oscuro adaptativo y tablas responsivas
│   └── js/                          # common.js, dashboard.js, admin.js (sin innerHTML inseguro)
└── test/
    └── app.test.js                  # Pruebas unitarias e integración E2E (node --test)
```

---

## Configurar el Token de GitHub (`GITHUB_TOKEN`) para repos de colaborador

Para consultar repositorios **privados** donde tus estudiantes te invitaron como colaborador y ampliar el límite de la API de GitHub de 60 a **5,000 peticiones/hora**:

1. Ve a **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)** (o *Fine-grained tokens*).
2. Crea un token con permiso de solo lectura sobre repositorios (`repo` en Classic, o `Contents: Read`, `Metadata: Read`, `Pull requests: Read` en Fine-grained).
3. Guarda ese valor en la variable de entorno **`GITHUB_TOKEN`** en Render (nunca lo subas al repositorio ni al código cliente).

---

## Despliegue en Render (1 clic con Blueprint `render.yaml`)

1. Sube este proyecto a un repositorio de GitHub.
2. En [Render Dashboard](https://dashboard.render.com/), haz clic en **New + → Blueprint** y conecta el repositorio `seguimiento_estudiantes_web`.
3. Render leerá automáticamente [render.yaml](render.yaml) y creará:
   - El **Web Service** (`seguimiento-estudiantes-web`)
   - La base de datos **PostgreSQL** (`seguimiento-estudiantes-db`) enlazada a `DATABASE_URL`
   - Un `SESSION_SECRET` aleatorio seguro
4. Completa las 2 variables marcadas con `sync: false` cuando Render te las solicite:
   - `ADMIN_PASSWORD`: tu contraseña secreta de docente para entrar a `/admin`
   - `GITHUB_TOKEN`: tu Personal Access Token de GitHub
   *(y ajusta `ADMIN_EMAIL` o `SITE_TITLE` si lo deseas).*
5. Una vez desplegado:
   - Comparte `https://tu-app.onrender.com/` con tus estudiantes.
   - Ingresa tú a `https://tu-app.onrender.com/admin` para cargar las URLs o descubrir tus repos de colaborador.

> **Nota sobre base de datos gratuita en Render**: el plan gratuito de PostgreSQL en Render tiene expiración temporal (30 días). Si deseas persistencia gratuita a largo plazo sin cambiar código, solo reemplaza `DATABASE_URL` en Render por una conexión PostgreSQL gratuita externa (por ejemplo **Neon** o **Supabase**).

---

## Ejecución local y pruebas

```bash
cd seguimiento_estudiantes_web
cp .env.example .env
# Edita .env con ADMIN_EMAIL, ADMIN_PASSWORD y opcionalmente GITHUB_TOKEN

npm install
npm run dev
```

Abre en tu navegador:
- Dashboard estudiantes: `http://localhost:3000/`
- Panel docente: `http://localhost:3000/admin` (credenciales por defecto en local si no editas `.env`: `profesor@universidad.edu` / `admin1234`)

### Ejecutar suite de pruebas

```bash
npm test
```
