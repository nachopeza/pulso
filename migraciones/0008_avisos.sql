-- Avisos push para lectores (1 dic 2026). Ver docs/superpowers/specs/2026-12-01-avisos-push-design.md

-- Cada móvil u ordenador que ha activado los avisos. El endpoint es la dirección técnica
-- que da el navegador: no identifica a la persona. Si el servicio responde 404/410, se borra.
CREATE TABLE avisos_suscripciones (
  endpoint    TEXT PRIMARY KEY,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  nivel       TEXT NOT NULL DEFAULT 'importante' CHECK (nivel IN ('importante', 'ultimahora')),
  creada      INTEGER NOT NULL,
  actualizada INTEGER NOT NULL,
  ultimo_ok   INTEGER,
  fallos      INTEGER NOT NULL DEFAULT 0
);

-- Cada aviso mandado. La clave ("noticia:<id>", "ultimahora:<desde>", "manana:<dia>"…) impide repetirlo.
-- Si hay más suscripciones de las que caben en una vuelta, "pendientes" y "cursor" dicen por dónde seguir.
CREATE TABLE avisos_enviados (
  clave      TEXT PRIMARY KEY,
  tipo       TEXT NOT NULL CHECK (tipo IN ('importante', 'ultimahora', 'manana', 'manual')),
  titulo     TEXT NOT NULL,
  cuerpo     TEXT NOT NULL DEFAULT '',
  url        TEXT NOT NULL DEFAULT '/',
  dia        TEXT NOT NULL,
  creado     INTEGER NOT NULL,
  enviados   INTEGER NOT NULL DEFAULT 0,
  fallidos   INTEGER NOT NULL DEFAULT 0,
  pendientes INTEGER NOT NULL DEFAULT 0,
  cursor     TEXT NOT NULL DEFAULT '',
  autor      TEXT NOT NULL DEFAULT 'sistema'
);
CREATE INDEX avisos_enviados_dia ON avisos_enviados (dia, tipo);
