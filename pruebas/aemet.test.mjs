import test from 'node:test';
import assert from 'node:assert/strict';
import { resumirAemet, cieloMet, masCercano, compactar, instante, decodificar } from '../servidor/aemet.js';

// Predicción horaria con la forma real de AEMET (recortada): Santander, 10 de diciembre
const horas = [18, 19, 20, 21, 22, 23];
const santander = [{
  nombre: 'Santander', provincia: 'Cantabria', id: '39075', elaborado: '2026-12-10T17:40:00',
  prediccion: { dia: [{
    fecha: '2026-12-10T00:00:00',
    estadoCielo: horas.map((h, i) => ({ value: i < 3 ? '14n' : '46n', periodo: String(h), descripcion: '' })),
    temperatura: horas.map((h, i) => ({ value: String(12 - i), periodo: String(h) })),
    precipitacion: horas.map((h, i) => ({ value: i < 3 ? '0' : (i === 3 ? 'Ip' : '0.6'), periodo: String(h) })),
    nieve: horas.map((h) => ({ value: '0', periodo: String(h) })),
    vientoAndRachaMax: horas.flatMap((h) => [{ direccion: ['NO'], velocidad: ['22'], periodo: String(h) }, { value: '40', periodo: String(h) }])
  }] }
}];

test('AEMET: horas de Madrid bien convertidas (invierno, UTC+1)', () => {
  assert.equal(new Date(instante('2026-12-10T00:00:00', 20, 'Europe/Madrid')).toISOString(), '2026-12-10T19:00:00.000Z');
  assert.equal(new Date(instante('2026-07-10', 20, 'Europe/Madrid')).toISOString(), '2026-07-10T18:00:00.000Z');
  assert.equal(new Date(instante('2026-12-10', 20, 'Atlantic/Canary')).toISOString(), '2026-12-10T20:00:00.000Z');
});

test('AEMET: el resumen tiene la forma que usa la portada', () => {
  const ahora = Date.parse('2026-12-10T17:10:00Z');          // 18:10 en Madrid
  const r = resumirAemet(santander, ahora, '39075');
  assert.equal(r.fuente, 'AEMET');
  assert.equal(r.ahora.temp, 12);
  assert.equal(r.max, 12); assert.equal(r.min, 7);
  assert.equal(r.cielo, 'cloudy');
  assert.equal(r.viento, 22);
  assert.equal(r.lluvia.desde, '21:00');                     // la de las 22 cae de 21 a 22
  assert.equal(r.lluvia.mm, 1.3);
  assert.equal(r.nieve, false);
  assert.equal(r.municipio, 'Santander');
});

test('AEMET: códigos de cielo traducidos', () => {
  assert.equal(cieloMet('11n'), 'clearsky_night');
  assert.equal(cieloMet('12'), 'fair_day');
  assert.equal(cieloMet('26'), 'rain');
  assert.equal(cieloMet('45'), 'lightrain');
  assert.equal(cieloMet('62'), 'rainandthunder');
  assert.equal(cieloMet('36'), 'snow');
  assert.equal(cieloMet('81'), 'fog');
});

test('AEMET: municipio más cercano, y nada fuera de España', () => {
  const lista = compactar([
    { id: 'id39075', latitud_dec: '43.4623', longitud_dec: '-3.8099', nombre: 'Santander' },
    { id: 'id39060', latitud_dec: '43.3505', longitud_dec: '-4.0496', nombre: 'Reocín' },
    { id: 'malo', latitud_dec: 'x', longitud_dec: '1', nombre: 'roto' }
  ]);
  assert.equal(lista.length, 2);
  assert.equal(masCercano(lista, 43.4, -4.1).nombre, 'Reocín');
  assert.equal(masCercano(lista, 43.46, -3.81).nombre, 'Santander');
  assert.equal(masCercano(lista, 48.85, 2.35), null);        // París
});

test('AEMET: lee el texto en Latin-1 y en UTF-8', () => {
  assert.equal(decodificar(Uint8Array.from([0x52, 0x65, 0x6f, 0x63, 0xed, 0x6e]).buffer), 'Reocín');
  assert.equal(decodificar(new TextEncoder().encode('Reocín').buffer), 'Reocín');
});
