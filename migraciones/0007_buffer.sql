-- Publicación en redes a través de Buffer (1 dic 2026).
-- Cuando una pieza aprobada de Bluesky o X se programa en Buffer, aquí se guarda el id del post en Buffer:
-- así se puede cambiar o anular si alguien la edita o la descarta, y saber cuándo ha salido.
ALTER TABLE piezas ADD COLUMN buffer_id TEXT NOT NULL DEFAULT '';
