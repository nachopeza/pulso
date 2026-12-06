-- «A fondo»: artículos de interés (600 a 900 palabras). En producción la tabla se crea sola
-- (servidor/articulos.js, CREATE TABLE IF NOT EXISTS); este archivo es para el entorno local.
CREATE TABLE IF NOT EXISTS articulos (
  id TEXT PRIMARY KEY,
  titulo TEXT NOT NULL,
  tema TEXT NOT NULL,
  datos TEXT NOT NULL,
  publicado INTEGER NOT NULL,
  actualizado INTEGER NOT NULL,
  retirado INTEGER
);
