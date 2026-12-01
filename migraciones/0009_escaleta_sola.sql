-- La escaleta se aprueba sola: cada pieza que llega del community manager guarda cuándo se aprueba
-- si nadie dice nada (10 minutos después de llegar). NULL = no se aprueba sola (parada, editada o a mano).
ALTER TABLE piezas ADD COLUMN auto_en INTEGER;
