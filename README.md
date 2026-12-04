# CyberDungeon · Juego

Juego de tablero cyberpunk por turnos para 1 a 3 jugadores. Explora el complejo, vence a los monstruos de cada sala, junta los créditos de tu operativo y sal por el Main Hall antes que nadie.

Es la versión rehecha de [dungeon-test](https://github.com/sergio15396/dungeon-test). Mantiene sus reglas, su tablero y sus cartas, y cambia por dentro: las reglas se ejecutan en un servidor que hace de árbitro y el tablero se ve en 3D, igual que en la [web oficial](https://sergio15396.github.io/cd-web/).

## Cómo se juega

- **Partida local:** de 1 a 3 jugadores por turnos en el mismo dispositivo.
- **Partida en línea:** el anfitrión crea una sala y comparte el código de 6 caracteres. Cada jugador elige un operativo distinto y la partida empieza cuando hay al menos dos.
- **Movimiento:** en tu turno se iluminan las casillas a las que puedes llegar. Pasillos y Main Hall van casilla a casilla; cada sala (de nivel o común) cuenta como una única casilla grande: entrar cuesta un paso y se sale por cualquiera de sus entradas. Una sala sin limpiar se puede pisar (empieza el combate) pero no atravesar. Puedes terminar el turno sin gastar todo el movimiento.
- **Combate:** tiras dos dados y les sumas tus bonificadores. Si igualas o superas la cifra que la carta pide a tu operativo, te llevas el tesoro de la sala y los créditos que otros perdieron en ella.
  - Si pierdes, tiras el dado de penalización: con 1–3 es herida grave y pierdes el 10 % de tus créditos; con 4–5 es herida leve y pierdes el 5 %; con 6 no pierdes nada.
  - Los créditos perdidos se quedan en la sala y tú vuelves a la casilla desde la que entraste.
- **Emboscadas:** si terminas en la misma casilla de pasillo o del Main Hall que otro jugador, puedes atacarle. Cada uno tira dos dados: quien gana se lleva el 25 % de los créditos del otro, y el que pierde se queda un turno sin jugar. A la misma víctima no se la puede volver a emboscar hasta pasados tres turnos propios; el panel de jugadores muestra cuánto falta.
- **Botín:** cuando alguien junta los créditos de su objetivo, se avisa a todos, la música pasa a un tema de tensión y aparece la salida dorada en el Main Hall.
- **Victoria:** gana quien vuelve a esa casilla del Main Hall con los créditos de su objetivo: Runner 40.000, Hacker 32.000 y Ex-Op 24.000. El Runner gana +1 permanente al combate al llegar a 10.000; el Hacker lo tiene más fácil contra los monstruos de nivel 4 en adelante. `tools/balance.mjs` simula partidas de 3 jugadores para medir el equilibrio.
- **Chat y stickers:** pulsa Enter para escribir, o T para abrir la rueda de stickers (apunta y suelta la tecla; también hay un botón junto a «Chat»). Lo que envías aparece en el chat y como bocadillo sobre tu ficha. En partida local habla quien tiene el turno.

## Estructura

```
index.html, css/, js/     cliente: pantallas, tablero 3D (Three.js), combates y música
shared/                   reglas puras compartidas por cliente y servidor
  board.js                tablero 48 × 27, salas y conexiones (generado desde el original)
  data.js                 operativos, 24 monstruos y mazos de tesoro
  rules.js                createGame, applyAction, viewFor, reachable
server/worker.js          Worker de Cloudflare y Durable Object por sala
test/                     pruebas de reglas y de partida en línea
```

**Las reglas son funciones puras.** A partir de un estado y una acción devuelven el estado nuevo y lo que ha pasado. Los dados salen de un generador con semilla que vive dentro del estado del servidor. Cada jugador recibe una vista sin los monstruos ni los tesoros que aún no se han revelado, así que nadie puede trucar tiradas ni mirar cartas ocultas.

**El servidor guarda cada sala en un Durable Object.** Usa WebSockets que se quedan en pausa mientras nadie actúa.
- Si cierras la pestaña o pierdes la conexión, vuelves a la partida al recargar.
- Si el jugador al que le toca se desconecta, su turno pasa a los 20 segundos.
- En la sala de espera, se le guarda el sitio durante un minuto.
- Las salas sin actividad se borran al día.

## Desarrollo

```bash
npm install
npm test                 # reglas: 7 pruebas, incluidas 60 partidas simuladas
npm run dev              # juego y servidor en http://127.0.0.1:8787
node test/online.test.mjs   # con el servidor en marcha: tres clientes juegan 400 acciones
```

## Publicar en Cloudflare (gratis)

El mismo Worker sirve el juego y el servidor, así que hay una sola dirección.

1. Crea una cuenta gratuita en [Cloudflare](https://dash.cloudflare.com/sign-up).
2. Elige cómo publicar:
   - **Desde tu ordenador:** ejecuta `npx wrangler login` y después `npm run deploy`.
   - **Automáticamente en cada push:** añade en GitHub, en Settings → Secrets and variables → Actions, los secretos `CLOUDFLARE_API_TOKEN` (un token con la plantilla «Edit Cloudflare Workers») y `CLOUDFLARE_ACCOUNT_ID`. El flujo `.github/workflows/deploy.yml` se encarga del resto.
3. El juego queda en `https://cd-game-server.sergio15396.workers.dev`.

Si además quieres el juego en GitHub Pages, pon esa dirección en `DEPLOYED`, dentro de `js/config.js`.

## Créditos

Proyecto Intermodular DAW de Juan Martín y Sergio Reyes. La música (tema principal, tema de tensión y finales de victoria y derrota) y los efectos de sonido son originales, generados por síntesis y sin derechos de terceros; los generadores están en `tools/`.
