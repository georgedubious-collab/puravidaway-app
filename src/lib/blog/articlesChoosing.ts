/**
 * Travel guides, second batch (docs/SEO.md §5, items 10 and 12).
 * Rules and tokens: ./types.ts. Every drive time and price comes from the catalog.
 */
import { RENTAL_FACTS, classesIntro, faq, includedBlock, l, list, note, p, shuttleMath } from "./shared";
import type { Article } from "./types";

/** Date this batch was written and checked. */
const SECOND_ISSUE = "2026-12-30";

// ───────────────────────── 12. La Fortuna to Monteverde ─────────────────────────
const FORTUNA_MONTEVERDE: Article = {
  slug: "la-fortuna-to-monteverde",
  published: SECOND_ISSUE,
  updated: SECOND_ISSUE,
  photo: "monteverde",
  title: l(
    "La Fortuna to Monteverde: the drive around the lake and the jeep-boat-jeep compared",
    "De La Fortuna a Monteverde: el recorrido alrededor del lago y el jeep-boat-jeep comparados",
  ),
  short: l("La Fortuna to Monteverde", "De La Fortuna a Monteverde"),
  metaDescription: l(
    "How to get from La Fortuna (Arenal) to Monteverde: private transfer around Lake Arenal, jeep-boat-jeep, shared shuttle, bus and rental car compared, with the real drive time and what the road is like.",
    "Cómo ir de La Fortuna (Arenal) a Monteverde: traslado privado alrededor del lago Arenal, jeep-boat-jeep, shuttle compartido, bus y vehículo de alquiler comparados, con el tiempo real de viaje y cómo es la carretera.",
  ),
  teaser: l("Close on the map, half a day on the road", "Cerca en el mapa, medio día en carretera"),
  answer: l(
    "Updated {asof}: La Fortuna and Monteverde are only {km:Arenal>Monteverde} km apart by road, but there is no direct road between them. The drive goes around Lake Arenal and takes about {time:Arenal>Monteverde} door to door. A private transfer costs from {price:Arenal>Monteverde} for the whole vehicle. The well-known alternative is the jeep-boat-jeep, which crosses the lake by boat with two vehicle changes.",
    "Actualizado en {asof}: La Fortuna y Monteverde están a solo {km:Arenal>Monteverde} km por carretera, pero no hay una carretera directa entre los dos. El recorrido bordea el lago Arenal y toma unas {time:Arenal>Monteverde} de puerta a puerta. Un traslado privado cuesta desde {price:Arenal>Monteverde} por el vehículo completo. La alternativa más conocida es el jeep-boat-jeep, que cruza el lago en lancha con dos cambios de vehículo.",
  ),
  sections: [
    {
      id: "at-a-glance",
      title: l("Five options at a glance", "Cinco opciones de un vistazo"),
      blocks: [
        p(
          "This is one of the most travelled legs in Costa Rica, because most visitors want both the volcano and the cloud forest. It is also the leg that surprises people most: the two towns look like neighbours on the map, and the trip still fills a morning. These are the ways to do it:",
          "Este es uno de los tramos más recorridos de Costa Rica, porque casi todos los visitantes quieren conocer el volcán y también el bosque nuboso. También es el tramo que más sorprende: los dos pueblos parecen vecinos en el mapa, y aun así el viaje ocupa una mañana. Estas son las formas de hacerlo:",
        ),
        {
          kind: "table",
          caption: l("Ways to travel from La Fortuna to Monteverde compared", "Formas de viajar de La Fortuna a Monteverde comparadas"),
          head: [l("Option", "Opción"), l("Vehicle changes", "Cambios de vehículo"), l("Time", "Tiempo"), l("Cost", "Costo"), l("Good to know", "Conviene saber")],
          rows: [
            [
              l("Private transfer", "Traslado privado"),
              l("None", "Ninguno"),
              l("About {time:Arenal>Monteverde}", "Unas {time:Arenal>Monteverde}"),
              l("From {price:Arenal>Monteverde} per vehicle", "Desde {price:Arenal>Monteverde} por vehículo"),
              l("Door to door, leaves when you want, stops at the lake", "De puerta a puerta, sale cuando usted quiere, paradas en el lago"),
            ],
            [
              l("Jeep-boat-jeep", "Jeep-boat-jeep"),
              l("Two", "Dos"),
              l("Often a little shorter; check current times", "Muchas veces un poco menos; confirme los horarios vigentes"),
              l("Per seat; check current fares", "Por asiento; confirme las tarifas vigentes"),
              l("You carry your bags onto a boat", "Usted sube sus maletas a una lancha"),
            ],
            [
              l("Shared shuttle by road", "Shuttle compartido por carretera"),
              l("None", "Ninguno"),
              l("Longer: several hotel pickups and drop-offs", "Más: recoge y deja viajeros en varios hoteles"),
              l("Per seat; check current fares", "Por asiento; confirme las tarifas vigentes"),
              l("Fixed departure times", "Horarios de salida fijos"),
            ],
            [
              l("Public bus", "Bus público"),
              l("At least one, in Tilarán", "Al menos uno, en Tilarán"),
              l("Most of a day", "Buena parte de un día"),
              l("The lowest", "El más bajo"),
              l("No direct bus", "No hay bus directo"),
            ],
            [
              l("Rental car", "Vehículo de alquiler"),
              l("None", "Ninguno"),
              l("Similar to private, if you know the road", "Parecido al privado, si conoce la carretera"),
              l("Daily rate + mandatory insurance + fuel", "Tarifa diaria + seguro obligatorio + combustible"),
              l("The last stretch has gravel", "El último tramo tiene lastre"),
            ],
          ],
        },
      ],
    },
    {
      id: "the-road",
      title: l("Why such a short distance takes so long", "Por qué una distancia tan corta toma tanto tiempo"),
      blocks: [
        p(
          "Lake Arenal sits between the two towns, and behind it rise the mountains of the Tilarán range. No road crosses either. The drive follows Route 142 around the north shore of the lake, past the dam, the village of Nuevo Arenal and the town of Tilarán, with views of the water and, on a clear day, the volcano behind you. The lake road is paved but winding, so average speeds are low.",
          "El lago Arenal está entre los dos pueblos, y detrás de él se levantan las montañas de la cordillera de Tilarán. Ninguna carretera cruza el lago ni la cordillera. El recorrido sigue la Ruta 142 por la orilla norte del lago, pasando por la represa, el pueblo de Nuevo Arenal y la ciudad de Tilarán, con vistas del agua y, en un día despejado, del volcán a sus espaldas. La carretera del lago está pavimentada, pero tiene muchas curvas, así que la velocidad promedio es baja.",
        ),
        p(
          "After Tilarán the road climbs into the mountains toward Santa Elena, the town next to the Monteverde reserves. Parts of this stretch are gravel and rough in places, which slows every vehicle. That is why we plan about {time:Arenal>Monteverde} for {km:Arenal>Monteverde} km, and why heavy rain or fog can add to it. The ride with prices by vehicle is on the [La Fortuna to Monteverde route page](/transfers/la-fortuna-to-monteverde).",
          "Después de Tilarán la carretera sube a las montañas hacia Santa Elena, el pueblo junto a las reservas de Monteverde. Algunos tramos son de lastre y están en mal estado en ciertos puntos, lo que frena a cualquier vehículo. Por eso calculamos unas {time:Arenal>Monteverde} para {km:Arenal>Monteverde} km, y por eso la lluvia fuerte o la neblina pueden sumar tiempo. El traslado, con precios por vehículo, está en la [página de la ruta La Fortuna – Monteverde](/transfers/la-fortuna-to-monteverde).",
        ),
        note(
          "The lake has lookout points and cafés along the way. On a private ride, tell your driver where you would like to pause.",
          "El lago tiene miradores y cafés por el camino. En un traslado privado, dígale a su conductor dónde le gustaría hacer una pausa.",
        ),
      ],
    },
    {
      id: "jeep-boat-jeep",
      title: l("The jeep-boat-jeep, explained", "El jeep-boat-jeep, explicado"),
      blocks: [
        p(
          "The jeep-boat-jeep, also sold as taxi-boat-taxi, is a shared service in three parts: a van from your hotel in La Fortuna to the lake, a boat across Lake Arenal, and another van from the far shore up to Monteverde. Despite the name, the vehicles are usually vans or minibuses, not jeeps. Several local companies run it at fixed times each day, and it must be booked ahead.",
          "El jeep-boat-jeep, que también se vende como taxi-boat-taxi, es un servicio compartido en tres partes: un microbús desde su hotel en La Fortuna hasta el lago, una lancha que cruza el lago Arenal y otro microbús desde la otra orilla hasta Monteverde. A pesar del nombre, los vehículos suelen ser microbuses, no jeeps. Varias empresas locales lo operan en horarios fijos cada día, y hay que reservarlo con anticipación.",
        ),
        list(
          [
            "What people like: the boat crossing breaks up the trip, the views of the volcano from the water are memorable on a clear day, and it can be a little quicker than the road.",
            "Lo que gusta: el cruce en lancha corta el viaje, las vistas del volcán desde el agua son memorables en un día despejado, y puede ser un poco más rápido que la carretera.",
          ],
          [
            "What to know: you change vehicles twice and carry your own bags down to the boat and back up on the other side. The landing is simple, without a proper dock in places, and the path can be muddy after rain.",
            "Lo que conviene saber: se cambia de vehículo dos veces y usted lleva sus maletas hasta la lancha y de nuevo arriba en la otra orilla. El embarque es sencillo, sin un muelle formal en algunos puntos, y el camino puede estar embarrado después de la lluvia.",
          ],
          [
            "The boat is open to the weather. Bring a rain jacket, and keep cameras and phones in a dry bag on windy or rainy days.",
            "La lancha va expuesta al clima. Lleve una chaqueta impermeable, y guarde cámaras y teléfonos en una bolsa seca en días de viento o lluvia.",
          ],
          [
            "Departure times and prices change by season and by company: check the current ones before you plan the rest of your day around them.",
            "Los horarios de salida y los precios cambian según la temporada y la empresa: confirme los vigentes antes de organizar el resto de su día alrededor de ellos.",
          ],
        ),
        p(
          "It suits travellers with light luggage who enjoy the crossing as part of the trip. It is harder with large suitcases, small children, limited mobility or anyone who gets seasick, and those are the travellers who tend to prefer one vehicle from door to door.",
          "Conviene a quienes viajan con poco equipaje y disfrutan el cruce como parte del viaje. Es más difícil con maletas grandes, niños pequeños, movilidad reducida o personas que se marean, y esos son los viajeros que suelen preferir un solo vehículo de puerta a puerta.",
        ),
      ],
    },
    {
      id: "private",
      title: l("A private transfer around the lake", "Un traslado privado alrededor del lago"),
      blocks: [
        classesIntro("Arenal", "Monteverde"),
        { kind: "classes", origin: "Arenal", destination: "Monteverde" },
        shuttleMath("Arenal", "Monteverde"),
        includedBlock(false),
      ],
    },
    {
      id: "driving",
      title: l("Driving it yourself", "Si maneja usted"),
      blocks: [
        p(
          "With a rental car the route is the same: around the lake to Tilarán, then up to Santa Elena. The lake road is paved; on the gravel stretches after Tilarán a vehicle with good clearance helps, most of all in the rainy months. Phone signal comes and goes in the mountains, so download the map before you leave La Fortuna.",
          "Con un vehículo de alquiler la ruta es la misma: bordear el lago hasta Tilarán y luego subir a Santa Elena. La carretera del lago está pavimentada; en los tramos de lastre después de Tilarán ayuda un vehículo alto, sobre todo en los meses de lluvia. La señal de teléfono va y viene en las montañas, así que descargue el mapa antes de salir de La Fortuna.",
        ),
        RENTAL_FACTS,
      ],
    },
    {
      id: "what-next",
      title: l("The other direction, and where to go next", "En sentido contrario, y a dónde seguir"),
      blocks: [
        p(
          "Monteverde to La Fortuna is the same trip in reverse, with the same options and the same price: see the [Monteverde to La Fortuna route page](/transfers/monteverde-to-la-fortuna). From Monteverde, most travellers continue to the Pacific beaches or back to an airport. These are the usual next legs:",
          "De Monteverde a La Fortuna es el mismo viaje al revés, con las mismas opciones y el mismo precio: vea la [página de la ruta Monteverde – La Fortuna](/transfers/monteverde-to-la-fortuna). Desde Monteverde, la mayoría de los viajeros sigue hacia las playas del Pacífico o regresa a un aeropuerto. Estos son los tramos siguientes más comunes:",
        ),
        {
          kind: "rides",
          caption: l("Rides from Monteverde: drive time and price", "Traslados desde Monteverde: tiempo y precio"),
          rows: [
            { origin: "Monteverde", destination: "ManuelAntonio" },
            { origin: "Monteverde", destination: "Tamarindo" },
            { origin: "Monteverde", destination: "SJO" },
            { origin: "Monteverde", destination: "LIR" },
          ],
        },
        p(
          "Our guides to [La Fortuna and Arenal](/destinations/la-fortuna) and to [Monteverde](/destinations/monteverde) cover what to do in each place, and the [drive-times table](/guides/costa-rica-drive-times) shows every leg between the main destinations.",
          "Nuestras guías de [La Fortuna y Arenal](/destinations/la-fortuna) y de [Monteverde](/destinations/monteverde) explican qué hacer en cada lugar, y la [tabla de tiempos de viaje](/guides/costa-rica-drive-times) muestra todos los tramos entre los destinos principales.",
        ),
      ],
    },
  ],
  faqs: [
    faq(
      "How long is the drive from La Fortuna to Monteverde?",
      "¿Cuánto dura el viaje de La Fortuna a Monteverde?",
      "About {time:Arenal>Monteverde} door to door by private car, for {km:Arenal>Monteverde} km around Lake Arenal. Rain, fog and roadworks can add to it.",
      "Unas {time:Arenal>Monteverde} de puerta a puerta en vehículo privado, para {km:Arenal>Monteverde} km bordeando el lago Arenal. La lluvia, la neblina y los trabajos en la vía pueden sumar tiempo.",
    ),
    faq(
      "Is there a direct road between La Fortuna and Monteverde?",
      "¿Hay una carretera directa entre La Fortuna y Monteverde?",
      "No. Lake Arenal and the Tilarán mountains are in between, so every road route goes around the lake through Tilarán.",
      "No. El lago Arenal y la cordillera de Tilarán quedan en medio, así que toda ruta por carretera bordea el lago y pasa por Tilarán.",
    ),
    faq(
      "Is the jeep-boat-jeep faster than driving?",
      "¿El jeep-boat-jeep es más rápido que ir por carretera?",
      "It can be a little faster, but you change vehicles twice and carry your bags onto a boat. A private ride is door to door, and your luggage stays in one vehicle.",
      "Puede ser un poco más rápido, pero se cambia de vehículo dos veces y hay que subir las maletas a una lancha. Un traslado privado es de puerta a puerta, y su equipaje va siempre en el mismo vehículo.",
    ),
    faq(
      "Is there a public bus from La Fortuna to Monteverde?",
      "¿Hay bus público de La Fortuna a Monteverde?",
      "Not a direct one. The trip by bus needs a change in Tilarán and takes most of a day, so check the current timetables before you count on it.",
      "No hay uno directo. El viaje en bus requiere un cambio en Tilarán y toma buena parte de un día, así que confirme los horarios vigentes antes de contar con él.",
    ),
    faq(
      "Do I need a 4x4 to drive to Monteverde?",
      "¿Necesito un 4x4 para manejar a Monteverde?",
      "The lake road is paved. On the gravel stretches between Tilarán and Santa Elena a vehicle with good clearance helps, most of all in the rainy months.",
      "La carretera del lago está pavimentada. En los tramos de lastre entre Tilarán y Santa Elena ayuda un vehículo alto, sobre todo en los meses de lluvia.",
    ),
    faq(
      "Can we stop on the way?",
      "¿Podemos parar en el camino?",
      "Yes, on a private ride in the classes that allow stops. There are lookout points and cafés along Lake Arenal; tell your driver where you would like to pause.",
      "Sí, en un traslado privado en las categorías que permiten paradas. Hay miradores y cafés a lo largo del lago Arenal; dígale a su conductor dónde le gustaría hacer una pausa.",
    ),
    faq(
      "Is the price per person?",
      "¿El precio es por persona?",
      "No. {price:Arenal>Monteverde} is the price of the whole vehicle in the cheapest class, for up to {pax:Arenal>Monteverde} travellers; larger vehicles cost more. The exact price for your date is shown before you book.",
      "No. {price:Arenal>Monteverde} es el precio del vehículo completo en la categoría más económica, para hasta {pax:Arenal>Monteverde} viajeros; los vehículos más grandes cuestan más. El precio exacto para su fecha aparece antes de reservar.",
    ),
  ],
  book: { origin: "Arenal", destination: "Monteverde" },
  about: { hubPairs: [["Arenal", "Monteverde"]], hubs: ["Arenal", "Monteverde"] },
  related: [
    "/transfers/la-fortuna-to-monteverde",
    "/transfers/monteverde-to-la-fortuna",
    "/destinations/la-fortuna",
    "/destinations/monteverde",
    "/guides/san-jose-to-monteverde",
  ],
};

// ───────────────────────── 10. Shared shuttle or private transfer ─────────────────────────
const SHARED_OR_PRIVATE: Article = {
  slug: "shared-shuttle-vs-private-transfer",
  published: SECOND_ISSUE,
  updated: SECOND_ISSUE,
  photo: "route-27-highway",
  title: l(
    "Shared shuttle or private transfer in Costa Rica: how to compare the price for your group",
    "Shuttle compartido o traslado privado en Costa Rica: cómo comparar el precio para su grupo",
  ),
  short: l("Shared shuttle or private transfer?", "¿Shuttle compartido o traslado privado?"),
  metaDescription: l(
    "Shared shuttles charge per seat and private transfers per vehicle. How to compare them fairly in Costa Rica: the group size where private matches the price, the time each one takes, and who each option suits.",
    "Los shuttles compartidos cobran por asiento y los traslados privados por vehículo. Cómo compararlos de forma justa en Costa Rica: el tamaño de grupo en que el privado iguala el precio, el tiempo que toma cada uno y a quién le conviene cada opción.",
  ),
  teaser: l("Per seat or per vehicle: do the sum for your group", "Por asiento o por vehículo: haga la cuenta para su grupo"),
  answer: l(
    "Updated {asof}: a shared shuttle charges per seat and a private transfer charges per vehicle, so the answer depends on your group. One or two travellers usually pay less on a shared shuttle. From three travellers the totals get close, and a private ride leaves when you want and goes straight to your door. From San José airport to La Fortuna, a private vehicle costs from {price:SJO>Arenal}, or {pp:SJO>Arenal} per traveller when {ppPax:SJO>Arenal} share the {ppClass:SJO>Arenal}.",
    "Actualizado en {asof}: un shuttle compartido cobra por asiento y un traslado privado cobra por vehículo, así que la respuesta depende de su grupo. Una o dos personas suelen pagar menos en un shuttle compartido. A partir de tres viajeros los totales se acercan, y un traslado privado sale cuando usted quiere y va directo a su puerta. Del aeropuerto de San José a La Fortuna, un vehículo privado cuesta desde {price:SJO>Arenal}, o {pp:SJO>Arenal} por viajero cuando {ppPax:SJO>Arenal} personas comparten la categoría {ppClass:SJO>Arenal}.",
  ),
  sections: [
    {
      id: "the-difference",
      title: l("What each one is", "Qué es cada uno"),
      blocks: [
        p(
          "A shared shuttle is an air-conditioned van that runs a fixed route at fixed times, usually once or twice a day. You buy a seat, the van collects travellers from several hotels, and it drops them at several hotels at the other end. A private transfer is a car or van reserved for your group alone: it leaves at the time you choose, from your door or the airport arrivals hall, and goes straight to your address.",
          "Un shuttle compartido es un microbús con aire acondicionado que hace una ruta fija en horarios fijos, normalmente una o dos veces al día. Usted compra un asiento, el microbús recoge viajeros en varios hoteles y los deja en varios hoteles al otro extremo. Un traslado privado es un automóvil o una van reservados solo para su grupo: sale a la hora que usted elige, desde su puerta o desde la sala de llegadas del aeropuerto, y va directo a su dirección.",
        ),
        {
          kind: "table",
          caption: l("Shared shuttle and private transfer compared", "Shuttle compartido y traslado privado comparados"),
          head: [l("Feature", "Característica"), l("Shared shuttle", "Shuttle compartido"), l("Private transfer", "Traslado privado")],
          rows: [
            [l("You pay", "Usted paga"), l("Per seat", "Por asiento"), l("Per vehicle", "Por vehículo")],
            [l("Departure", "Salida"), l("Fixed times", "Horarios fijos"), l("The time you choose", "La hora que usted elige")],
            [l("Pickup and drop-off", "Recogida y llegada"), l("Hotels on the shuttle's list", "Hoteles de la lista del shuttle"), l("Any address, hotel or rental", "Cualquier dirección, hotel o casa de alquiler")],
            [l("Trip time", "Tiempo de viaje"), l("Longer: other pickups and drop-offs", "Más: otras recogidas y llegadas"), l("The direct drive", "El recorrido directo")],
            [l("Stops on the way", "Paradas en el camino"), l("One scheduled break", "Una pausa programada"), l("Where you ask, in the classes that allow stops", "Donde usted pida, en las categorías que permiten paradas")],
            [l("Flight delays", "Atrasos del vuelo"), l("The shuttle leaves on time", "El shuttle sale a su hora"), l("The driver follows your flight", "El conductor da seguimiento a su vuelo")],
            [l("Luggage", "Equipaje"), l("A set allowance per seat", "Una cantidad fija por asiento"), l("What fits the vehicle you book", "Lo que cabe en el vehículo que reserva")],
          ],
        },
      ],
    },
    {
      id: "the-math",
      title: l("The sum for your group", "La cuenta para su grupo"),
      blocks: [
        shuttleMath("SJO", "Arenal"),
        p(
          "The table below shows the same ride in each of our vehicle classes, with the price for the whole vehicle and what it comes to per traveller when the vehicle is full. Put a shuttle's current seat price next to the last column and you have a fair comparison.",
          "La tabla de abajo muestra el mismo traslado en cada una de nuestras categorías de vehículo, con el precio del vehículo completo y lo que sale por viajero cuando el vehículo va lleno. Ponga al lado de la última columna el precio vigente del asiento en un shuttle y tendrá una comparación justa.",
        ),
        { kind: "classes", origin: "SJO", destination: "Arenal" },
        p(
          "The pattern holds on the other popular rides. These are the private prices to compare on five of them:",
          "El patrón se repite en los demás traslados populares. Estos son los precios privados para comparar en cinco de ellos:",
        ),
        {
          kind: "rides",
          caption: l("Private transfers on popular shuttle routes: drive time and price per vehicle", "Traslados privados en rutas populares de shuttle: tiempo y precio por vehículo"),
          rows: [
            { origin: "SJO", destination: "ManuelAntonio" },
            { origin: "SJO", destination: "Monteverde" },
            { origin: "LIR", destination: "Tamarindo" },
            { origin: "Arenal", destination: "Monteverde" },
            { origin: "Monteverde", destination: "ManuelAntonio" },
          ],
        },
        note(
          "Shuttle fares change by season and company, so we don't print them here. Check the current seat price, and whether it includes taxes, before you compare.",
          "Las tarifas de los shuttles cambian según la temporada y la empresa, así que no las publicamos aquí. Confirme el precio vigente del asiento, y si incluye impuestos, antes de comparar.",
        ),
      ],
    },
    {
      id: "beyond-price",
      title: l("What the price doesn't show", "Lo que el precio no muestra"),
      blocks: [
        list(
          [
            "Time. A shuttle's day includes the other travellers' hotels at both ends. On a long ride that can add an hour or more to the drive itself.",
            "Tiempo. El día de un shuttle incluye los hoteles de los demás viajeros en los dos extremos. En un recorrido largo eso puede sumar una hora o más al trayecto en sí.",
          ],
          [
            "Your flight. If you land after the last shuttle of the day, or your flight is late, you wait for the next departure, which can mean the next morning and a hotel night you didn't plan.",
            "Su vuelo. Si aterriza después del último shuttle del día, o su vuelo se atrasa, espera la siguiente salida, que puede ser a la mañana siguiente, con una noche de hotel que no tenía prevista.",
          ],
          [
            "Where you sleep. Shuttles serve the hotels on their list. A rental house, a lodge outside town or a hotel up a side road may need a taxi from the drop-off point.",
            "Dónde se hospeda. Los shuttles atienden los hoteles de su lista. Una casa de alquiler, un albergue fuera del pueblo o un hotel por un camino secundario pueden requerir un taxi desde el punto donde lo dejan.",
          ],
          [
            "Children. Costa Rican law requires suitable child restraints. Ask a shuttle company whether it provides them; on our private rides child seats and boosters are free on request.",
            "Niños. La ley de Costa Rica exige sistemas de retención adecuados para niños. Pregunte a la empresa de shuttle si los ofrece; en nuestros traslados privados las sillas y los boosters son gratis a solicitud.",
          ],
          [
            "Big luggage. Surfboards, bicycles and extra bags may not fit a shuttle's allowance, or may cost extra. Ask before you book either option.",
            "Equipaje grande. Las tablas de surf, las bicicletas y las maletas adicionales pueden no caber en lo que permite un shuttle, o costar extra. Pregunte antes de reservar cualquiera de las dos opciones.",
          ],
        ),
      ],
    },
    {
      id: "who-should-choose",
      title: l("Who should choose which", "A quién le conviene cada uno"),
      blocks: [
        p(
          "**Choose a shared shuttle** if you travel alone or as a couple, your budget matters more than your schedule, your hotel is on the shuttle's list, and the departure time fits your day. On the main tourist routes it is a comfortable, fair-priced way to travel, and you may meet other travellers on the way.",
          "**Elija un shuttle compartido** si viaja solo o en pareja, su presupuesto pesa más que su horario, su hotel está en la lista del shuttle y la hora de salida calza con su día. En las rutas turísticas principales es una forma cómoda y de precio justo para viajar, y puede conocer a otros viajeros en el camino.",
        ),
        p(
          "**Choose a private transfer** if you are three or more, you travel with children or older relatives, you land in the evening, you stay somewhere off the shuttle routes, or you want to stop on the way for a view, a meal or a short visit. It is also the simpler choice on a tight day, such as a ride to the airport before a flight.",
          "**Elija un traslado privado** si son tres o más, viaja con niños o con familiares mayores, aterriza al final de la tarde, se hospeda fuera de las rutas de los shuttles o quiere parar en el camino por una vista, una comida o una visita corta. También es la opción más sencilla en un día ajustado, como un traslado al aeropuerto antes de un vuelo.",
        ),
        includedBlock(true),
        p(
          "You can price any ride for your own dates and group in the [trip builder](/?tab=transfers), or start from the [list of routes](/transfers). The answer for the two busiest arrivals is in our guides from [San José to La Fortuna](/guides/san-jose-to-la-fortuna) and from [Liberia airport to Tamarindo](/guides/liberia-airport-to-tamarindo).",
          "Puede cotizar cualquier traslado para sus fechas y su grupo en el [planificador de viajes](/?tab=transfers), o empezar por la [lista de rutas](/transfers). La respuesta para las dos llegadas más frecuentes está en nuestras guías de [San José a La Fortuna](/guides/san-jose-to-la-fortuna) y del [aeropuerto de Liberia a Tamarindo](/guides/liberia-airport-to-tamarindo).",
        ),
      ],
    },
  ],
  faqs: [
    faq(
      "Is a private transfer more expensive than a shared shuttle?",
      "¿Un traslado privado es más caro que un shuttle compartido?",
      "For one or two travellers, usually yes. From three travellers the totals get close, because the shuttle charges each seat and the private price covers the whole vehicle.",
      "Para una o dos personas, normalmente sí. A partir de tres viajeros los totales se acercan, porque el shuttle cobra cada asiento y el precio privado cubre el vehículo completo.",
    ),
    faq(
      "How do I compare the two prices?",
      "¿Cómo comparo los dos precios?",
      "Multiply the shuttle's seat price by the people in your group, add any taxi to or from the drop-off point, and compare the total with the private price for the whole vehicle.",
      "Multiplique el precio del asiento del shuttle por las personas de su grupo, sume cualquier taxi hasta el punto de salida o desde el de llegada, y compare el total con el precio privado del vehículo completo.",
    ),
    faq(
      "Is the private price per person?",
      "¿El precio privado es por persona?",
      "No. It is for the whole vehicle. On the ride from San José airport to La Fortuna it starts at {price:SJO>Arenal} for up to {pax:SJO>Arenal} travellers; larger vehicles cost more.",
      "No. Es por el vehículo completo. En el traslado del aeropuerto de San José a La Fortuna empieza en {price:SJO>Arenal} para hasta {pax:SJO>Arenal} viajeros; los vehículos más grandes cuestan más.",
    ),
    faq(
      "What happens if my flight is late?",
      "¿Qué pasa si mi vuelo se atrasa?",
      "A shared shuttle leaves at its fixed time, so ask the company about its policy. On our airport pickups we follow your flight, and your driver waits up to 60 minutes free after it actually lands.",
      "Un shuttle compartido sale a su hora fija, así que pregunte a la empresa por su política. En nuestras recogidas en aeropuerto damos seguimiento a su vuelo, y su conductor espera hasta 60 minutos gratis después del aterrizaje real.",
    ),
    faq(
      "Do shared shuttles pick up at every hotel?",
      "¿Los shuttles compartidos recogen en todos los hoteles?",
      "No. Each company has a list of hotels and meeting points. If yours isn't on it, you get to the nearest one on your own.",
      "No. Cada empresa tiene una lista de hoteles y puntos de encuentro. Si el suyo no está, usted llega por su cuenta al más cercano.",
    ),
    faq(
      "Can a private transfer stop on the way?",
      "¿Un traslado privado puede parar en el camino?",
      "Yes, in the classes that allow stops. You can add sightseeing stops when you book, and ask your driver for a short break for food or a photo.",
      "Sí, en las categorías que permiten paradas. Puede agregar paradas turísticas al reservar, y pedirle a su conductor una pausa corta para comer o tomar una foto.",
    ),
  ],
  book: { origin: "SJO", destination: "Arenal" },
  about: { hubPairs: [], hubs: ["SJO", "LIR"] },
  related: ["/transfers", "/guides/san-jose-to-la-fortuna", "/guides/sjo-or-liberia-which-airport", "/guides/costa-rica-drive-times", "/airports/sjo", "/airports/lir"],
};

export const ARTICLES_CHOOSING: Article[] = [FORTUNA_MONTEVERDE, SHARED_OR_PRIVATE];
