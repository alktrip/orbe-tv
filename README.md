# Orbe en la tele

Pantalla de Orbe para Chromecast: un *Cast Web Receiver* que reproduce la emisora (igual que el
receptor estándar de Google) y muestra la canción, su portada, la emisora, su ciudad y hora local,
y el globo con el día y la noche.

- `index.html`, `style.css`, `app.js`: la pantalla y la comunicación con el teléfono.
- `city.js`: la foto, el nombre y el clima de la ciudad de la emisora (pruebas: `node --test`).
- `logo.js`: el logo que el usuario eligió en el teléfono, que llega como imagen en un mensaje.
- `backdrop.js`: la foto que el usuario puso de fondo a una emisora, que llega en partes y va antes que la de la ciudad.
- `cancel.js`: Pausa o Detener mientras la emisora aún conecta: la tele suelta la conexión al momento.
- `globe.js`: el globo, con los contornos de `earth/` (Natural Earth, dominio público; los mismos
  que usa la app).
- Para ver el diseño en un navegador: `python3 -m http.server` en esta carpeta y abrir
  `index.html?demo` (también `?demo=photo`, `?demo=nophoto`, `?demo=country`, `?demo=day`, `?demo=long`, `?demo=buffering`, `?demo=paused`, `?demo=idle`).

La página no guarda nada ni usa cookies. Solo muestra lo que el teléfono le manda.
Los únicos recursos externos que carga son el marco de Cast de Google y los logos, portadas y
fotos de la ciudad (de Wikimedia Commons) que manda el teléfono.
