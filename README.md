# focoforestal-datos

Lee cada 15 minutos información pública de SENAPRED y CONAF sobre incendios forestales y la guarda en `datos/estado.json` para la app FocoForestal, de Taller Atma.

No es un servicio oficial. Puede tener atrasos u omisiones. Ante una emergencia, revisa [senapred.cl](https://senapred.cl/alertas/) y llama al 130 o al 132.

- `datos/estado.json`: última lectura. Si una fuente falla, conserva el último dato bueno con su hora.
- `datos/registro.csv`: resultado de cada lectura, para medir qué tan estable es cada fuente.
- `nucleo.mjs` y `comunas.json` son copias de los archivos de la app.
