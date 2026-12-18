// =============================================================================
// Fishin't — Microcápsulas de la Cyber-Academy (intervención en el momento crítico)
// =============================================================================
// Implementa el paso 6 del flujo principal (§5.1) y el enlace operativo entre
// detección y formación que describe §2.4.1.a: cuando el analizador marca un
// enlace, se ofrece la microcápsula que desarrolla EL INDICADOR QUE SE ACABA DE
// DETECTAR, no contenido genérico.
//
// Formato deliberadamente ligero (texto + evidencia del propio enlace + una
// pregunta), no video: la evidencia sobre entrenamiento incrustado que cita
// §5.2 (Kumaraguru et al., 2007) validó intervenciones breves y estáticas, y el
// público objetivo opera en móvil con competencias digitales básicas.
//
// Cada microcápsula cierra con un ejercicio de clasificación que alimenta el
// componente C del CRD (§3.2.1) a través de src/lib/ejercicios.ts.
//
// Las 13 cápsulas tienen DOS puntos de entrada y el contenido es el mismo:
//   1. El analizador (/analizar), con el enlace real que la persona acaba de
//      pegar: la intervención en el momento crítico.
//   2. La Cyber-Academy (/academia), que las recorre de forma ordenada en tres
//      niveles usando el `ejemplo` de cada cápsula. Los niveles viven en
//      src/lib/data/academia.ts y el progreso en src/lib/academia.ts.
//
// NOTA: los textos deben ser revisados por el equipo antes de la entrega: son
// afirmaciones sobre instituciones chilenas dirigidas a usuarios vulnerables.
// =============================================================================

import type { AnalysisResult } from "@/lib/analysis";
import type { NivelEjercicio } from "@/lib/ejercicios";

export type IndicadorId =
  | "comunidad"
  | "noExiste"
  | "typosquat"
  | "homoglifo"
  | "ip"
  | "certificado"
  | "marca"
  | "dominioNuevo"
  | "acortador"
  | "tld"
  | "subdominios"
  | "aleatorio"
  | "sinHttps";

export interface Evidencia {
  etiqueta: string;
  valor: string;
  /** true = resaltar en rojo (lo sospechoso); false = en verde (lo legítimo) */
  peligroso?: boolean;
}

export interface Pregunta {
  enunciado: string;
  opciones: string[];
  correcta: number;
  explicacion: string;
  nivel: NivelEjercicio;
}

/**
 * Caso de demostración para recorrer la cápsula en la Cyber-Academy, donde no
 * hay un enlace recién analizado del cual sacar la evidencia.
 *
 * El enlace se pasa por el MISMO motor determinista (`analyzeLocally`), así que
 * lo que ve el usuario es evidencia real y no un texto escrito a mano.
 * `servidor` rellena solo los campos que en el pipeline completo aportan
 * RDAP/WHOIS, el handshake TLS, el DNS y la base comunitaria, y que el motor
 * offline no puede conocer por sí mismo.
 */
export interface EjemploCapsula {
  url: string;
  /** Cómo le llegó el enlace a la persona: una línea, en su lenguaje. */
  contexto: string;
  servidor?: {
    domainAgeDays?: number | null;
    certChainValid?: boolean | null;
    domainResolves?: boolean | null;
    lookalikeOf?: string | null;
    expandedUrl?: string | null;
    reportCount?: number;
  };
  /** Evidencia que no se deriva del enlace (p. ej. cómo se veía en pantalla). */
  evidenciaExtra?: Evidencia[];
}

export interface Microcapsula {
  id: IndicadorId;
  titulo: string;
  explicacion: string;
  queHacer: string;
  pregunta: Pregunta;
  /** Evidencia tomada del enlace que el usuario acaba de analizar. */
  evidencia: (r: AnalysisResult) => Evidencia[];
  /** Caso con el que se recorre esta cápsula en la Cyber-Academy. */
  ejemplo: EjemploCapsula;
}

// -----------------------------------------------------------------------------

// Sufijos de dos niveles que hay que conservar enteros: en "sii.gob.cl" el
// dominio que manda es "sii.gob.cl", no "gob.cl".
const SUFIJOS_COMPUESTOS = [
  "gob.cl", "co.cl", "com.co", "co.uk", "com.ar", "com.br", "com.mx", "com.pe",
];

/**
 * Dominio registrable del host: el único que decide a qué servidor llegas.
 * En "bancochile.cl.seguridad-cuenta.info" manda "seguridad-cuenta.info", y
 * todo lo que está a su izquierda lo controla libremente quien lo registró.
 */
function dominioQueManda(host: string): string {
  const partes = host.split(".");
  if (partes.length <= 2) return host;
  const dosUltimas = partes.slice(-2).join(".");
  if (SUFIJOS_COMPUESTOS.includes(dosUltimas)) return partes.slice(-3).join(".");
  return dosUltimas;
}

// -----------------------------------------------------------------------------

export const MICROCAPSULAS: Record<IndicadorId, Microcapsula> = {
  comunidad: {
    id: "comunidad",
    ejemplo: {
      url: "https://bancoestado-verificacion.cl/actualizar",
      contexto:
        "Un correo con el asunto «Aviso de seguridad: su cuenta será bloqueada en 24 horas».",
      servidor: { reportCount: 37 },
    },
    titulo: "Otras personas ya reportaron este enlace",
    explicacion:
      "Este enlace coincide con uno que la comunidad de Fishin't ya denunció. Las campañas de estafa se envían de forma masiva: si otra persona recibió el mismo enlace, es muy probable que se trate del mismo fraude.",
    queHacer:
      "No lo abras y elimina el mensaje. Si te lo envió un contacto conocido, avísale: puede que le hayan robado la cuenta y la estén usando para reenviar la estafa.",
    evidencia: (r) => [
      // Una confirmación del equipo vale aunque los votos ya hayan vencido.
      ...(r.community?.efecto === "confirmado"
        ? [{ etiqueta: "Revisión del equipo", valor: "Confirmado como estafa", peligroso: true }]
        : []),
      ...(r.community?.efecto !== "confirmado" || r.community.reportCount > 0
        ? [
            {
              // Los votos pueden ser de otra página del mismo sitio.
              etiqueta: r.community?.matchType === "similar" ? "Reportes sobre este sitio" : "Cuentas que lo reportaron",
              valor: String(r.community?.reportCount ?? 1),
              peligroso: true,
            },
          ]
        : []),
    ],
    pregunta: {
      enunciado: "Si un enlace ya fue reportado por otras personas, ¿qué conviene hacer?",
      opciones: ["Abrirlo con cuidado para comprobarlo", "No abrirlo y eliminar el mensaje"],
      correcta: 1,
      explicacion:
        "No hay forma segura de «comprobar» una estafa abriéndola. Con solo cargar la página ya entregas información, y si ingresas datos el daño es inmediato.",
      nivel: "basico",
    },
  },

  noExiste: {
    id: "noExiste",
    ejemplo: {
      url: "http://correoschile-retencion.ml/pagar",
      contexto:
        "Un SMS que avisa que tu encomienda está retenida y que hay que pagar la aduana.",
      servidor: { domainResolves: false },
    },
    titulo: "Este sitio no existe",
    explicacion:
      "El dominio no apunta a ningún servidor, así que no hay página que visitar. Suele pasar por tres motivos: la campaña de estafa ya fue dada de baja (duran días), el dominio está registrado pero sin uso, o hay un error de tipeo en el enlace. En ningún caso significa que el enlace sea confiable.",
    queHacer:
      "Si te lo enviaron como si fuera un banco o un servicio, trata el mensaje como fraude: el remitente es el problema, no el sitio. Si esperabas llegar a una página real, escribe tú la dirección en el navegador.",
    evidencia: (r) => [{ etiqueta: "Dominio que no responde", valor: r.anatomy.host, peligroso: true }],
    pregunta: {
      enunciado: "Un enlace lleva a un sitio que no existe. ¿Qué conviene concluir?",
      opciones: ["Que es inofensivo, porque no hay nada", "Que no se puede verificar y el mensaje sigue siendo sospechoso"],
      correcta: 1,
      explicacion:
        "Que no cargue no lo vuelve confiable. Muchas páginas de estafa se dan de baja a los pocos días; que hoy no exista no cambia que alguien te la envió.",
      nivel: "intermedio",
    },
  },

  typosquat: {
    id: "typosquat",
    ejemplo: {
      url: "https://bancoestaco.cl/login",
      contexto:
        "Un WhatsApp de un supuesto ejecutivo del banco con el enlace para «reactivar» tu cuenta.",
    },
    titulo: "Este dominio imita a uno real",
    explicacion:
      "Los estafadores registran dominios que cambian, agregan o quitan una sola letra respecto del original. En la pantalla de un celular la diferencia es casi imposible de notar, y por eso funciona tan bien. No pasa solo con los bancos: también con hospitales, municipalidades y servicios públicos.",
    queHacer:
      "Nunca entres desde el enlace. Escribe tú mismo la dirección oficial en el navegador, o usa la app de la institución.",
    evidencia: (r) => [
      { etiqueta: "El que recibiste", valor: r.anatomy.host, peligroso: true },
      {
        etiqueta: "El real",
        valor: r.anatomy.typosquatOf ?? r.anatomy.lookalikeOf ?? "—",
        peligroso: false,
      },
    ],
    pregunta: {
      enunciado: "¿Cuál de estas dos direcciones es la verdadera?",
      opciones: ["falabela.cl", "falabella.cl"],
      correcta: 1,
      explicacion:
        "La real es falabella.cl, con doble «l». La otra quita una letra para pasar desapercibida.",
      nivel: "intermedio",
    },
  },

  homoglifo: {
    id: "homoglifo",
    ejemplo: {
      url: "https://xn--bancoestad-nvi.cl/ingreso",
      contexto: "Un correo en el que el enlace se veía escrito igual que el del banco.",
      // La «о» de este valor es cirílica a propósito: es el engaño que enseña la
      // cápsula, y es exactamente lo que produce el host xn-- de arriba.
      evidenciaExtra: [
        { etiqueta: "Lo que se veía en pantalla", valor: "bancoestadо.cl", peligroso: true },
      ],
    },
    titulo: "El dominio usa letras de otro alfabeto",
    explicacion:
      "Existen caracteres de alfabetos como el cirílico que se ven idénticos a los nuestros. Una «о» cirílica es visualmente igual a una «o» latina, pero para el navegador es un dominio completamente distinto. Es uno de los engaños más difíciles de detectar a simple vista.",
    queHacer:
      "Desconfía: este truco se usa casi exclusivamente para suplantar. Escribe la dirección oficial a mano en vez de usar el enlace.",
    evidencia: (r) => [
      { etiqueta: "Dominio real al que apunta", valor: r.anatomy.host, peligroso: true },
    ],
    pregunta: {
      enunciado:
        "Dos direcciones se ven exactamente iguales en pantalla. ¿Pueden llevar a sitios distintos?",
      opciones: ["No, si se ven iguales son el mismo sitio", "Sí, pueden usar letras de otro alfabeto"],
      correcta: 1,
      explicacion:
        "Sí. Dos direcciones pueden verse idénticas y apuntar a servidores totalmente distintos si una usa caracteres de otro alfabeto.",
      nivel: "avanzado",
    },
  },

  ip: {
    id: "ip",
    ejemplo: {
      url: "http://45.33.32.156/bancoestado/ingreso",
      contexto: "Un SMS que pide «validar» tu cuenta por un bloqueo de seguridad.",
    },
    titulo: "El enlace apunta a una dirección IP",
    explicacion:
      "En vez de un nombre de dominio, este enlace lleva a una dirección numérica. Los bancos, los organismos del Estado y las empresas establecidas siempre publican sus servicios bajo su propio nombre de dominio.",
    queHacer:
      "No ingreses ningún dato. Una dirección numérica en un enlace que te llegó por mensaje es una de las señales de alarma más fuertes que existen.",
    evidencia: (r) => [{ etiqueta: "Destino", valor: r.anatomy.host, peligroso: true }],
    pregunta: {
      enunciado: "¿Tu banco te enviaría un enlace como http://45.33.32.156/login?",
      opciones: ["Sí, es uno de sus servidores", "No, siempre usan su dominio oficial"],
      correcta: 1,
      explicacion:
        "Nunca. Una institución seria publica sus servicios bajo su dominio, no bajo una dirección numérica.",
      nivel: "basico",
    },
  },

  certificado: {
    id: "certificado",
    ejemplo: {
      url: "https://mi-cuenta-segura.cl/validar",
      contexto: "Un enlace de pago que envió un vendedor desconocido por redes sociales.",
      servidor: { certChainValid: false },
    },
    titulo: "El certificado de seguridad tiene problemas",
    explicacion:
      "El candado de HTTPS solo sirve si el certificado detrás es válido. Este sitio presenta un certificado vencido, autofirmado o emitido para otro dominio, lo que significa que nadie confiable respalda que el sitio sea quien dice ser.",
    queHacer:
      "No continúes ni ingreses datos. Un certificado con problemas no prueba por sí solo una estafa (hay sitios legítimos descuidados), pero sumado a las otras señales de este enlace es motivo suficiente para no seguir.",
    evidencia: (r) => [{ etiqueta: "Dominio", valor: r.anatomy.host, peligroso: true }],
    pregunta: {
      enunciado: "¿Qué garantiza realmente el candado de HTTPS?",
      opciones: ["Que el sitio es confiable", "Que la conexión va cifrada"],
      correcta: 1,
      explicacion:
        "Solo que la conexión va cifrada. Quién está al otro lado lo respalda el certificado, y por eso importa que sea válido y esté emitido para ese dominio.",
      nivel: "avanzado",
    },
  },

  marca: {
    id: "marca",
    ejemplo: {
      url: "https://bancoestado-clientes.online/acceso",
      contexto: "Un correo que copia el diseño del banco y lleva a «actualizar tus datos».",
    },
    titulo: "Usa el nombre de una institución sin ser su sitio oficial",
    explicacion:
      "Que el nombre de una institución conocida aparezca dentro de la dirección no garantiza nada: cualquiera puede registrar un dominio que lo incluya. Lo que importa es el dominio principal, no las palabras que lo acompañan.",
    queHacer:
      "Verifica por un canal oficial: la app de la institución o su número de contacto publicado. Recuerda que los bancos no piden claves ni códigos por mensaje o correo.",
    evidencia: (r) => [
      { etiqueta: "Marca que aparenta", valor: r.anatomy.brandImpersonated ?? "—" },
      { etiqueta: "Dominio real", valor: r.anatomy.host, peligroso: true },
    ],
    pregunta: {
      enunciado: "En «bancoestado-clientes.online», ¿cuál es el dominio real?",
      opciones: ["bancoestado.cl", "bancoestado-clientes.online"],
      correcta: 1,
      explicacion:
        "El dominio real es bancoestado-clientes.online, que no tiene ninguna relación con BancoEstado. El nombre de la marca está puesto solo para generar confianza.",
      nivel: "intermedio",
    },
  },

  dominioNuevo: {
    id: "dominioNuevo",
    ejemplo: {
      url: "https://portalclientes-cl.com/acceso",
      contexto:
        "Un correo que ofrece una devolución de impuestos y pide tus datos para depositarla.",
      servidor: { domainAgeDays: 11 },
    },
    titulo: "El dominio se creó hace muy poco",
    explicacion:
      "Los sitios de estafa duran días: se crean, se usan en una campaña y se abandonan antes de que alcancen a bloquearlos. Por eso la antigüedad es una señal útil. Pero ojo con el otro lado: un emprendimiento o una empresa nueva también estrena su dominio, así que esto por sí solo no prueba que sea fraude. Lo que sí es raro es que una institución con décadas de existencia te escriba desde un dominio recién creado.",
    queHacer:
      "Fíjate en quién dice ser. Si se presenta como tu banco, el SII o una empresa conocida, un dominio nuevo es contradictorio y debes desconfiar. Si es un negocio pequeño que podría ser nuevo de verdad, verifícalo por otro canal antes de entregar datos o pagar.",
    evidencia: (r) => {
      const dias = r.anatomy.domainAgeDays;
      return [
        { etiqueta: "Dominio", valor: r.anatomy.host, peligroso: true },
        {
          etiqueta: "Antigüedad del registro",
          valor: dias === null || dias === undefined ? "—" : `${dias} días`,
          peligroso: true,
        },
      ];
    },
    pregunta: {
      enunciado:
        "El sitio de un banco con décadas de existencia, ¿qué antigüedad de dominio esperarías?",
      opciones: ["Pocas semanas", "Varios años"],
      correcta: 1,
      explicacion:
        "Años. Un dominio recién creado que dice representar a una institución antigua es una contradicción, y una de las señales más confiables de fraude.",
      nivel: "avanzado",
    },
  },

  acortador: {
    id: "acortador",
    ejemplo: {
      url: "https://n9.cl/sii2026",
      contexto: "Un SMS del «SII» avisando de una multa que hay que pagar hoy mismo.",
      servidor: { expandedUrl: "https://sii-multa.buzz/pagar" },
    },
    titulo: "Es un enlace acortado: oculta su destino",
    explicacion:
      "Los acortadores esconden a dónde te lleva realmente el enlace. Son muy usados en estafas por mensaje de texto, justamente porque impiden que revises la dirección antes de tocarla.",
    queHacer:
      "No lo abras si no tienes certeza de quién te lo envió y por qué. Las instituciones serias rara vez usan acortadores en comunicaciones oficiales.",
    evidencia: (r) => {
      const ev: Evidencia[] = [
        { etiqueta: "Servicio acortador", valor: r.anatomy.shortenerService ?? "—", peligroso: true },
      ];
      if (r.expandedUrl) ev.push({ etiqueta: "Destino real", valor: r.expandedUrl, peligroso: true });
      return ev;
    },
    pregunta: {
      enunciado: "¿Cuál es el principal problema de un enlace acortado?",
      opciones: ["Que carga más lento", "Que no puedes ver a dónde te lleva"],
      correcta: 1,
      explicacion:
        "El riesgo es que oculta el destino: no puedes revisar el dominio antes de abrirlo, que es justamente la defensa más simple que tienes.",
      nivel: "basico",
    },
  },

  tld: {
    id: "tld",
    ejemplo: {
      url: "https://bancochile-seguridad.monster/bloqueo",
      contexto: "Un SMS que avisa de una transferencia que no reconoces.",
    },
    titulo: "La terminación del dominio es poco habitual",
    explicacion:
      "Terminaciones como .tk, .xyz o .top son gratuitas o muy baratas, por lo que concentran buena parte de las campañas de fraude. Las instituciones chilenas usan .cl, y las empresas establecidas, .com.",
    queHacer:
      "Desconfía si una institución chilena te contacta desde una terminación así. Por sí sola no prueba que sea estafa, pero combinada con urgencia o pedido de datos es señal clara.",
    evidencia: (r) => [
      { etiqueta: "Terminación", valor: r.anatomy.tld, peligroso: true },
      { etiqueta: "Dominio", valor: r.anatomy.host, peligroso: true },
    ],
    pregunta: {
      enunciado: "¿Desde qué terminación esperarías el sitio oficial del SII?",
      opciones: [".cl", ".top"],
      correcta: 0,
      explicacion:
        "Los organismos del Estado chileno usan .cl (y habitualmente .gob.cl). Una terminación como .top no corresponde a una institución pública.",
      nivel: "basico",
    },
  },

  subdominios: {
    id: "subdominios",
    ejemplo: {
      url: "http://bancochile.cl.seguridad-cuenta.info/acceso",
      contexto: "Un correo cuyo enlace empieza, efectivamente, con el dominio del banco.",
    },
    titulo: "El dominio real está escondido entre subdominios",
    explicacion:
      "En una dirección web lo que manda es la parte final, justo antes de la terminación. Un enlace puede empezar con el nombre de tu banco y aun así llevar a otro sitio: «bancoestado.cl.verificar.xyz» NO es bancoestado.cl, es verificar.xyz.",
    queHacer:
      "Lee la dirección de derecha a izquierda: el dominio verdadero es el que está inmediatamente antes de la terminación.",
    evidencia: (r) => [
      { etiqueta: "El enlace que recibiste", valor: r.anatomy.host, peligroso: true },
      {
        etiqueta: "El dominio que manda",
        valor: dominioQueManda(r.anatomy.host),
        peligroso: true,
      },
    ],
    pregunta: {
      enunciado: "¿A qué sitio lleva realmente «bancoestado.cl.verificar.xyz»?",
      opciones: ["A bancoestado.cl", "A verificar.xyz"],
      correcta: 1,
      explicacion:
        "Lleva a verificar.xyz. Todo lo que está a la izquierda es decoración que el estafador controla libremente.",
      nivel: "avanzado",
    },
  },

  aleatorio: {
    id: "aleatorio",
    ejemplo: {
      url: "https://pagos-cl.com/a7f3b91c2e/validar",
      contexto: "Un SMS masivo en el que cada destinatario recibe un enlace distinto.",
    },
    titulo: "La dirección incluye códigos al azar",
    explicacion:
      "Las campañas masivas generan una dirección distinta para cada víctima, con códigos aleatorios que le permiten al estafador saber quién hizo clic. Por eso la ruta o los parámetros parecen una secuencia sin sentido.",
    queHacer:
      "Trata el mensaje como sospechoso, sobre todo si te apura, te amenaza con un bloqueo o te promete un beneficio.",
    evidencia: (r) => [{ etiqueta: "Enlace analizado", valor: r.anatomy.normalizedUrl, peligroso: true }],
    pregunta: {
      enunciado: "Una dirección con códigos al azar, ¿qué suele indicar?",
      opciones: ["Que es un sitio moderno", "Que es parte de una campaña masiva"],
      correcta: 1,
      explicacion:
        "Ese código suele identificarte individualmente dentro de un envío masivo, y le confirma al estafador que su mensaje funcionó contigo.",
      nivel: "intermedio",
    },
  },

  sinHttps: {
    id: "sinHttps",
    ejemplo: {
      url: "http://pagoenlinea-cl.com/ingreso",
      contexto: "Un formulario de pago al que llegaste desde un anuncio en redes sociales.",
    },
    titulo: "La conexión no está cifrada",
    explicacion:
      "Este sitio usa http:// en vez de https://, así que lo que escribas puede viajar sin protección. Ojo con lo contrario: que un sitio tenga candado NO lo hace confiable, porque los sitios de estafa también lo consiguen fácilmente. El candado habla del canal, no de quién está al otro lado.",
    queHacer: "No ingreses datos personales ni claves en un sitio sin cifrado.",
    evidencia: (r) => [{ etiqueta: "Enlace analizado", valor: r.anatomy.normalizedUrl, peligroso: true }],
    pregunta: {
      enunciado: "¿Un sitio con candado (https) es siempre seguro?",
      opciones: ["Sí, el candado garantiza que es legítimo", "No, solo indica que la conexión va cifrada"],
      correcta: 1,
      explicacion:
        "El candado solo significa que la comunicación va cifrada. Un sitio de estafa puede tenerlo igual: no dice nada sobre la honestidad de quien lo administra.",
      nivel: "intermedio",
    },
  },
};

// -----------------------------------------------------------------------------
// Selección del indicador dominante
// -----------------------------------------------------------------------------
// El documento pide desarrollar "el indicador que se acaba de detectar"
// (singular): se elige el de mayor valor formativo entre los que se activaron.

export function seleccionarMicrocapsula(r: AnalysisResult): Microcapsula | null {
  if (r.riskLevel === "safe") return null;
  const a = r.anatomy;

  // Solo cuando la comunidad decidió el resultado (3 buzones o más sobre un
  // enlace que el analizador ya marcó, o la confirmación del equipo). Un voto
  // suelto no es el indicador dominante.
  if (r.community?.efecto === "agrava" || r.community?.efecto === "confirmado") return MICROCAPSULAS.comunidad;
  if (a.domainResolves === false) return MICROCAPSULAS.noExiste;
  if (a.typosquatOf || a.lookalikeOf) return MICROCAPSULAS.typosquat;
  if (a.isPunycode) return MICROCAPSULAS.homoglifo;
  if (a.isIpLiteral) return MICROCAPSULAS.ip;
  if (a.certChainValid === false) return MICROCAPSULAS.certificado;
  if (a.brandImpersonated) return MICROCAPSULAS.marca;
  if (typeof a.domainAgeDays === "number" && a.domainAgeDays <= 90)
    return MICROCAPSULAS.dominioNuevo;
  if (a.isShortener) return MICROCAPSULAS.acortador;
  if (a.hasDangerousTld) return MICROCAPSULAS.tld;
  if (a.subdomainCount > 2) return MICROCAPSULAS.subdominios;
  if (a.pathPattern === "aleatorio" || a.hasRandomQuery) return MICROCAPSULAS.aleatorio;
  if (!a.hasHttps) return MICROCAPSULAS.sinHttps;
  return null;
}
