# Pollo Awards

App web para la premiación en broma de fin de año. Tiene tres vistas que usan el mismo link:

| Vista | URL | Para qué |
|---|---|---|
| Jugador | `index.html` | Cada persona entra desde la compu o el teléfono, arma su perfil con avatar dibujado, vota, apuesta en la quiniela, dibuja, reacciona y garabatea sobre la pantalla. |
| Pantalla | `index.html?view=stage` | La pestaña que se comparte en Google Meet. Muestra nominados, votos en vivo, el sobre, el podio, confeti, garabatos y cursores de todos. |
| Host | `index.html?view=host` | Panel de control con PIN: guion completo, botón Siguiente, editor de categorías, Salón de la Fama, jugadores y ajustes. |

## Probarlo ya (modo demo)

Si `config.js` no tiene Firebase, la app corre en modo demo: los datos viven solo en ese navegador y se comparten entre pestañas. Sirve para ensayar o para armar las categorías, pero no para el evento.

1. Abrí una terminal en esta carpeta y corré `python -m http.server 8000`
2. Abrí `http://localhost:8000/index.html?view=host` (PIN `1234`)
3. Desde el panel abrí la pantalla y la vista de jugador en otras pestañas

## Montarlo para el evento real (unos 15 minutos)

### 1. Firebase

1. Entrá a https://console.firebase.google.com y creá un proyecto nuevo (por ejemplo `pollo-awards`). Analytics no hace falta.
2. **Build > Authentication > Get started > Sign-in method**: activá **Anonymous**.
3. **Build > Realtime Database > Create database**: cualquier ubicación, empezá en modo bloqueado (locked).
4. En la pestaña **Rules** de la base de datos pegá el contenido de `database.rules.json` y publicá.
5. **Project settings > General > Your apps**: agregá una app web (icono `</>`), copiá el objeto `firebaseConfig` y pegalo en `config.js`. Revisá que traiga `databaseURL`; si no aparece, copiala desde la página de Realtime Database.

El plan gratuito (Spark) alcanza de sobra para una llamada de 40 o 50 personas.

### 2. Publicarlo

Igual que el bingo: subí esta carpeta a un repo de GitHub (o a una subcarpeta de uno existente, por ejemplo `MusicalBingoManager/pollo/`) y activá **Settings > Pages**. Los links quedan así:

1. Jugadores: `https://TU_USUARIO.github.io/REPO/`
2. Pantalla: `https://TU_USUARIO.github.io/REPO/?view=stage`
3. Host: `https://TU_USUARIO.github.io/REPO/?view=host`

La primera vez que abrís el panel del host se cargan solas las categorías de ejemplo y el historial 2023 y 2024 en el Salón de la Fama.

## Antes del evento

1. En **Ajustes** cambiá el PIN, el nombre y el año.
2. En **Categorías** borrá los ejemplos y armá las de verdad. Las imágenes se suben con clic, arrastrando, o seleccionando el cuadro y pegando con Ctrl+V (imagen o link).
3. En **Salón de la Fama** marcá los ganadores de 2023 y 2024 (no venían guardados en las presentaciones). Así podés usar **Traer campeones del Salón de la Fama** para armar una categoría de revancha.
4. Hacé un ensayo con alguien y después tocá **Reiniciar show** (borra votos, dibujos y resultados, deja todo lo demás).
5. Si querés respaldo, **Exportar respaldo** baja todo en un JSON.

## Durante el evento

1. Abrí la pantalla en una pestaña aparte y tocá **Activar sonido** (redoble, fanfarria, música triste del In Memoriam).
2. En Meet compartí **esa pestaña** (no la ventana) con **Compartir también el audio de la pestaña** marcado.
3. Controlá todo desde el panel del host en otra ventana o en el teléfono. El panel tiene una copia en miniatura de lo que se ve.
4. Al inicio la pantalla muestra el QR y el link para entrar.

## Tipos de categoría

| Tipo | Flujo |
|---|---|
| Nominados y votación | Presentación, un nominado a la vez, resumen, votación con quiniela, sobre, 3er lugar, 2do lugar, ganador con confeti. |
| En vivo: todos dibujan | Todos dibujan el mismo tema con tiempo, galería anónima, votación con quiniela, podio. |
| En vivo: adiviná quién dibujó | Todos dibujan, cada uno adivina el autor de los demás, se revela dibujo por dibujo. Gana el "mejor camuflaje" (el menos adivinado) y suma puntos de detective. |
| En vivo: pizarra colaborativa | Un lienzo compartido con los cursores de todos en pantalla. |
| In Memoriam | Modo solemne en blanco y negro, con botón "Presentar respetos (F)" y contador. |
| Diapositiva libre | Para patrocinios falsos, anuncios o lo que sea. |

## Extras

1. **Quiniela**: en cada votación, además del voto, cada uno apuesta quién va a ganar. Los aciertos se acumulan y al final se muestra **El Oráculo Pollo**.
2. **Garabatos**: desde la vista de jugador, "Garabatear" permite dibujar encima de la pantalla compartida. Los trazos se desvanecen solos. El host puede bloquearlos o borrarlos.
3. **Reacciones**: JAJAJA, NOOO, ROBO, BRAVO y QUÉ? flotan sobre la pantalla con el avatar de quien las mandó.
4. **Apelar resultado**: aparece al revelar resultados. Siempre se rechaza, y la pantalla lleva la cuenta.
5. **Salón de la Fama**: cada ganador de la noche se guarda solo en el año actual.

## Notas

1. La seguridad es de confianza: cualquiera con el link puede leer y escribir (con sesión anónima). El PIN solo evita que alguien entre al panel por accidente. Para una broma interna alcanza.
2. Archivos: `index.html`, `styles.css`, `app.js` (toda la lógica), `config.js` (Firebase), `seed.js` (historial y ejemplos), `database.rules.json`.

## Varios eventos

Agregá `?evento=nombre` al link para tener un evento completamente aparte: sus propias categorías, jugadores, monedas, tienda y Salón de la Fama. Sin el parámetro se usa el evento principal de siempre.

* Host del evento: `?evento=navidad&view=host`
* Pantalla: `?evento=navidad&view=stage`
* Jugadores: `?evento=navidad`

Desde Ajustes, en la sección Eventos, podés abrir o crear otro escribiendo su nombre. Cada evento nuevo arranca con PIN 1234 y con categorías de ejemplo. En Firebase cada evento queda guardado en su propio nodo `ev-nombre`, al lado del principal.

## Batalla de Kaijus

Los dos jugadores con más monedas pelean con kaijus gigantes durante 2 minutos. Cada golpe les saca monedas (hasta el 70% de lo que tenían), y los demás las recogen tocándolas en la arena desde su teléfono. Mientras menos monedas tenga alguien, más grande es su radio para agarrarlas. Al final viene un choque de rayos de 10 segundos: todos machacan el botón de su favorito y gana el que junte más toques. El ganador recupera sus monedas que quedaron en el suelo más un 20% de las del perdedor, el resto se reparte entre los demás con más peso para los más pobres, y los fans del ganador reciben +50% de lo que recogieron.

Se activa con el paso "Batalla de Kaijus" del flujo, con el botón del host o con la colecta de la tienda (se llena con lo que tenga el cuarto lugar). Solo una pestaña de pantalla calcula la pelea; si hay otra abierta, solo la muestra.

## Minijuegos

Se arrancan con su paso en el flujo o con los botones del host. Solo puede haber uno a la vez (y no durante una Batalla de Kaijus).

* **Piñata del Millonario**: el que más monedas tiene es la piñata y la mueve de lado a lado desde su teléfono para esquivar. Adentro va un 15% de las monedas de los tres más ricos. Los demás le pegan tocándola, con 1.2 segundos de espera entre golpes. Si revienta, llueven todas las monedas y se recogen tocándolas; si aguanta el minuto, la piñata se queda con la mitad de lo que no se rompió y la otra mitad llueve igual.
* **Raid contra el Kaiju**: el host maneja al monstruo desde su panel (moverse, pisotón, rugido, embestida). Todos los demás se mueven por la arena y lo atacan de cerca. Al monstruo le saltan monedas con los golpes y se recogen caminando por encima. Si no lo matan en 2 minutos, hay un golpe final de 10 segundos machacando. Al final hay un bono para todos según el daño hecho (más chico si el monstruo sobrevive).
* **Carrera de pollos**: 30 segundos de apuestas y después la carrera. Cada pollo tiene un talento secreto distinto en cada carrera (veloz, remate al final, saltador, arrancada, impredecible), balanceados para que cada uno gane entre 16 y 23% de las veces. Durante la carrera se pagan 2 monedas por impulso a cualquier pollo; los impulsos van al pozo. El pozo, más un 10% de la casa, se reparte entre los que le atinaron; si nadie le atinó, se reparte entre todos con más peso para los que menos tienen.
