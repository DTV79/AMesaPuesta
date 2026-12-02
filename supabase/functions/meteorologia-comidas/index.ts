import { createClient } from "npm:@supabase/supabase-js@2.95.0";

// Meteorología de comidas celebradas: datos reconstruidos por Open-Meteo,
// consultados una sola vez por comida y guardados en la base de datos.
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey, x-cofrade-token, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers });

const url = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !serviceKey) throw new Error("Falta configuración del servidor");
const db = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Comida = {
  id: string;
  codigo_origen: string;
  fecha: string;
  restaurantes: { latitud: number | string | null; longitud: number | string | null } | null;
};
type Registro = {
  comida_id: string; fecha: string; latitud: number | string; longitud: number | string;
  codigo_tiempo: number; temperatura_max: number | string; lluvia_mm: number | string | null;
};
const finite = (n: unknown) => Number.isFinite(Number(n));
const comparables = (m: Comida, r: Registro) =>
  r.fecha === m.fecha &&
  Math.abs(Number(r.latitud) - Number(m.restaurantes?.latitud)) < 0.00001 &&
  Math.abs(Number(r.longitud) - Number(m.restaurantes?.longitud)) < 0.00001;

async function recuperarClima(comida: Comida): Promise<Registro | null> {
  const lat = Number(comida.restaurantes?.latitud);
  const lon = Number(comida.restaurantes?.longitud);
  const q = new URLSearchParams({
    latitude: String(lat), longitude: String(lon),
    start_date: comida.fecha, end_date: comida.fecha,
    daily: "weather_code,temperature_2m_max,precipitation_sum",
    timezone: "auto",
  });
  const respuesta = await fetch("https://archive-api.open-meteo.com/v1/archive?" + q, {
    signal: AbortSignal.timeout(8500),
    headers: { Accept: "application/json" },
  });
  if (!respuesta.ok) throw new Error("Open-Meteo: " + respuesta.status);
  const json = await respuesta.json();
  const d = json?.daily;
  if (d?.time?.[0] !== comida.fecha ||
      !Number.isInteger(d?.weather_code?.[0]) ||
      !finite(d?.temperature_2m_max?.[0]) ||
      d?.temperature_2m_max?.[0] === null) return null;
  return {
    comida_id: comida.id,
    fecha: comida.fecha,
    latitud: lat,
    longitud: lon,
    codigo_tiempo: d.weather_code[0],
    temperatura_max: Math.round(Number(d.temperature_2m_max[0]) * 10) / 10,
    lluvia_mm: finite(d?.precipitation_sum?.[0]) && d?.precipitation_sum?.[0] !== null
      ? Math.round(Number(d.precipitation_sum[0]) * 10) / 10 : null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "Método no permitido" }, 405);
  const token = req.headers.get("x-cofrade-token") || "";
  if (!/^[a-f0-9]{64}$/.test(token)) return reply({ error: "Inicia sesión como cofrade" }, 401);
  try {
    const { data: sesion, error: loginError } =
      await db.rpc("validar_sesion_cofrade_servidor", { p_token: token });
    if (loginError || !sesion?.cofrade_id)
      return reply({ error: "Sesión caducada o no válida" }, 401);

    const limite = new Date();
    limite.setUTCDate(limite.getUTCDate() - 7);
    const fechaLimite = limite.toISOString().slice(0, 10);
    const { data: comidas, error: errorComidas } = await db
      .from("comidas")
      .select("id,codigo_origen,fecha,restaurantes:restaurantes!comidas_restaurante_id_fkey(latitud,longitud)")
      .eq("publicada", true)
      .eq("estado", "celebrada")
      .lte("fecha", fechaLimite)
      .order("fecha", { ascending: false })
      .limit(250);
    if (errorComidas) throw errorComidas;
    const validas = ((comidas || []) as unknown as Comida[]).filter((c) =>
      c.id && c.codigo_origen && c.fecha &&
      c.restaurantes && c.restaurantes.latitud !== null &&
      c.restaurantes.longitud !== null &&
      finite(c.restaurantes.latitud) && finite(c.restaurantes.longitud) &&
      Math.abs(Number(c.restaurantes.latitud)) <= 90 &&
      Math.abs(Number(c.restaurantes.longitud)) <= 180
    );
    if (!validas.length) return reply([]);

    const { data: existentes, error: errorCache } = await db
      .from("meteorologia_comidas")
      .select("comida_id,fecha,latitud,longitud,codigo_tiempo,temperatura_max,lluvia_mm")
      .in("comida_id", validas.map((c) => c.id));
    if (errorCache) throw errorCache;
    const mapa = new Map<string, Registro>();
    for (const r of (existentes || []) as Registro[]) mapa.set(r.comida_id, r);
    const pendientes = validas.filter((c) => !mapa.has(c.id) || !comparables(c, mapa.get(c.id)!)).slice(0, 30);

    // Lotes pequeños para no sobrecargar el proveedor de datos históricos.
    const nuevos: Registro[] = [];
    for (let i = 0; i < pendientes.length; i += 4) {
      const lote = await Promise.all(pendientes.slice(i, i + 4).map(async (c) => {
        try { return await recuperarClima(c); }
        catch (error) {
          console.warn("No disponible clima histórico:", c.codigo_origen, String(error).slice(0, 120));
          return null;
        }
      }));
      for (const r of lote) if (r) nuevos.push(r);
    }
    if (nuevos.length) {
      const { error: errorGuardar } = await db
        .from("meteorologia_comidas").upsert(nuevos, { onConflict: "comida_id" });
      if (errorGuardar) console.error("No se pudo guardar clima:", errorGuardar.code);
      else for (const r of nuevos) mapa.set(r.comida_id, r);
    }
    return reply(validas.flatMap((c) => {
      const r = mapa.get(c.id);
      if (!r || !comparables(c, r)) return [];
      return [{
        codigo: c.codigo_origen,
        fecha: c.fecha,
        codigo_tiempo: Number(r.codigo_tiempo),
        temperatura_max: Number(r.temperatura_max),
        lluvia_mm: r.lluvia_mm === null ? null : Number(r.lluvia_mm),
      }];
    }));
  } catch (error) {
    console.error("Meteorología: consulta fallida", error);
    return reply({ error: "No se pudo consultar la meteorología" }, 500);
  }
});
