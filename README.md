# Espacio Coworking — Plataforma Web de Coworking 100% Gestionable

Aplicación web para alquiler de espacios de coworking (escritorios flexibles, puestos dedicados, oficinas privadas y salas por hora) desarrollada con **React + Vite** en el frontend y **Node.js + Express + SQLite (`node:sqlite`)** en el backend.

## Características principales

- **Estética editorial clara**: tonos piedra caliza, lino, grafito y terracota con tipografía `Newsreader` + `Plus Jakarta Sans` + `IBM Plex Mono`, con tres paletas claras intercambiables desde el panel.
- **100% gestionable desde `/#/admin`**:
  - Edición completa de identidad, dirección, horarios, moneda, portada (Hero), sección "El lugar", pie de página y visibilidad de cada sección.
  - CRUD completo de **espacios** (precios por hora/día/mes, capacidad, superficie, amenidades y carga real de fotografías desde el navegador).
  - CRUD de **planes y membresías**, **amenidades**, **testimonios** y **preguntas frecuentes**.
  - **Motor de reservas** con validación de conflictos horarios en backend, reservas manuales y bloqueo de fechas/franjas por mantenimiento.
  - Bandeja de **visitas guiadas y consultas** enviadas desde la web.

## Requisitos

- Node.js 22+

## Instalación y ejecución local

```bash
npm run install:all
npm run dev
```

- Web pública: `http://localhost:5173`
- Panel de administración: `http://localhost:5173/#/admin`
- API Node: `http://localhost:4000`

### Credenciales iniciales de administración

- **Email:** `admin@coworking.com`
- **Contraseña:** `Coworking2026!`

*(Recomendado cambiar la contraseña desde la pestaña **Cuenta y seguridad** del panel).*
