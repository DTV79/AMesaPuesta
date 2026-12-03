import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { buildPushPayload } from "npm:@block65/webcrypto-web-push@2.0.0";

// Web Push de la organización: el servidor decide quién recibe cada aviso.
// Las claves privadas se recuperan de Supabase Vault y NUNCA llegan al navegador.
const API = Deno.env.get("SUPABASE_URL");
const SECRET = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!API || !SECRET) throw new Error("Configuración de Supabase incompleta");
const db = createClient(API, SECRET, { auth: { persistSession:false, autoRefreshToken:false } });
const cabeceras = {
  "Content-Type":"application/json; charset=utf-8",
  "Cache-Control":"no-store",
  "Access-Control-Allow-Origin":"https://dtv79.github.io",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"content-type, apikey, x-cofrade-token, authorization, x-client-info",
};
const responder=(dato:unknown,status=200)=>new Response(JSON.stringify(dato),{status,headers:cabeceras});
type Config={public:string;private:string;hook:string};
type Suscripcion={id:string;cofrade_id:string;endpoint:string;p256dh:string;auth:string};
type Evento={id:number;tipo:"comentario"|"tarea";autor_id:string;preparacion_id:string;intentos:number};
let cachedConfig:Promise<Config>|null=null;
async function config():Promise<Config>{
  if(!cachedConfig)cachedConfig=(async()=>{
    const {data,error}=await db.rpc("configuracion_push_servidor");
    if(error||!data?.public||!data?.private||!data?.hook)throw new Error("Configuración Push no disponible");
    return data as Config;
  })().catch(error=>{cachedConfig=null;throw error;});
  return cachedConfig;
}
function proveedorValido(endpoint:unknown):endpoint is string{
  if(typeof endpoint!=="string"||endpoint.length<25||endpoint.length>2048)return false;
  try{
    const url=new URL(endpoint);
    if(url.protocol!=="https:"||url.username||url.password||url.port)return false;
    const host=url.hostname.toLowerCase();
    return host==="fcm.googleapis.com"
      ||host==="updates.push.services.mozilla.com"
      ||host==="web.push.apple.com"
      ||host.endsWith(".push.apple.com")
      ||host.endsWith(".notify.windows.com")
      ||host.endsWith(".push.services.mozilla.com");
  }catch{return false;}
}
const claveValida=(v:unknown,min:number,max:number)=>
  typeof v==="string"&&v.length>=min&&v.length<=max&&/^[A-Za-z0-9_-]+$/.test(v);
async function cofrade(token:string){
  if(!/^[a-f0-9]{64}$/.test(token))return null;
  const {data:sesion,error}=await db.rpc("validar_sesion_cofrade_servidor",{p_token:token});
  if(error||!sesion?.cofrade_id)return null;
  const {data:miembro,error:fallo}=await db.from("cofrades").select("id")
    .eq("id",sesion.cofrade_id).is("fecha_baja",null).maybeSingle();
  if(fallo||!miembro)return null;
  return {id:String(miembro.id)};
}
async function envioPermitido(id:string,evento:number|null=null){
  const {data,error}=await db.rpc("push_envio_permitido_servidor",{p_cofrade_id:id,p_evento:evento});
  if(error)throw error;
  return data===true;
}
async function registro(req:Request,body:Record<string,unknown>){
  const actor=await cofrade(req.headers.get("x-cofrade-token")||"");
  if(!actor)return responder({error:"Solo los cofrades activos pueden configurar estos avisos"},403);
  const accion=String(body.action||"");
  if(accion==="public-key"){
    const cfg=await config();
    return responder({publicKey:cfg.public});
  }
  const endpoint=body.endpoint;
  if(!proveedorValido(endpoint))return responder({error:"Suscripción no admitida"},400);
  if(accion==="status"){
    const {data,error}=await db.from("push_suscripciones_organizacion")
      .select("id").eq("endpoint",endpoint).eq("cofrade_id",actor.id).eq("activo",true).maybeSingle();
    if(error)throw error;
    return responder({enabled:!!data,paused:!(await envioPermitido(actor.id))});
  }
  if(accion==="subscribe"){
    const keys=body.keys as Record<string,unknown>|null;
    if(!keys||!claveValida(keys.p256dh,80,120)||!claveValida(keys.auth,18,40))
      return responder({error:"Claves de suscripción no válidas"},400);
    const {error}=await db.from("push_suscripciones_organizacion").upsert({
      cofrade_id:actor.id,endpoint,p256dh:keys.p256dh,auth:keys.auth,
      activo:true,actualizado_en:new Date().toISOString()
    },{onConflict:"endpoint"});
    if(error)throw error;
    // Evita acumulación sin límites, manteniendo las altas más recientes.
    const {data:todos}=await db.from("push_suscripciones_organizacion")
      .select("id").eq("cofrade_id",actor.id)
      .order("actualizado_en",{ascending:false}).limit(30);
    if(todos&&todos.length>8){
      const ids=todos.slice(8).map(x=>x.id);
      if(ids.length)await db.from("push_suscripciones_organizacion").delete().in("id",ids);
    }
    return responder({enabled:true,paused:!(await envioPermitido(actor.id))});
  }
  if(accion==="unsubscribe"){
    const {error}=await db.from("push_suscripciones_organizacion")
      .delete().eq("endpoint",endpoint).eq("cofrade_id",actor.id);
    if(error)throw error;
    return responder({enabled:false});
  }
  return responder({error:"Acción desconocida"},400);
}
async function enviar(subscription:Suscripcion,event:Evento|{id:number;tipo:"prueba"},cfg:Config){
  if(!proveedorValido(subscription.endpoint))return {status:0,definitivo:true};
  try{
    const contenido={
      title:"Cofradía A Mesa Puesta",
      body:event.tipo==="prueba"
        ?"¡Las notificaciones de A Mesa Puesta funcionan! Este es un aviso de prueba enviado desde Administración."
        :event.tipo==="tarea"
        ?"Tienes una nueva tarea de organización. Entra en la Cofradía para verla."
        :"Tienes una nueva anotación de organización. Entra en la Cofradía para verla.",
      url:event.tipo==="prueba"?"https://dtv79.github.io/AMesaPuesta/v2/index.html":"https://dtv79.github.io/AMesaPuesta/v2/organizar-comida.html#anotaciones",
      tag:event.tipo==="prueba"?"amp-prueba":"amp-organizacion",
    };
    const request=await buildPushPayload(
      {data:JSON.stringify(contenido),options:{ttl:event.tipo==="prueba"?300:86400}},
      {endpoint:subscription.endpoint,expirationTime:null,
       keys:{p256dh:subscription.p256dh,auth:subscription.auth}},
      {subject:"https://dtv79.github.io/AMesaPuesta/",publicKey:cfg.public,privateKey:cfg.private}
    );
    const respuesta=await fetch(subscription.endpoint,{...request,signal:AbortSignal.timeout(8500)});
    return {status:respuesta.status,definitivo:[404,410].includes(respuesta.status)};
  }catch(error){
    console.warn("No se pudo enviar Push:",event.id,String(error).slice(0,120));
    return {status:0,definitivo:false};
  }
}
// Prueba individual: solo un administrador autenticado (incluye la exigencia MFA).
const pruebasRecientes=new Map<string,number>();
async function pruebaAdmin(req:Request,body:Record<string,unknown>){
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token||!token.includes("."))return responder({error:"Acceso no autorizado"},403);
  const usuario=createClient(API!, "sb_publishable_ij3sYbyMrLI2B34OOYt6JA_Aez1R2cJ", {
    auth:{persistSession:false,autoRefreshToken:false},
    global:{headers:{Authorization:"Bearer "+token}}
  });
  const {data:identidad,error:sesionError}=await usuario.auth.getUser(token);
  if(sesionError||!identidad?.user)return responder({error:"Acceso no autorizado"},403);
  const {data:admin,error:adminError}=await usuario.rpc("soy_admin_cofradia");
  if(adminError||admin!==true)return responder({error:"Acceso no autorizado"},403);
  const id=body.cofrade_id;
  if(typeof id!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))
    return responder({error:"Cofrade inválido"},400);
  const {data:miembro,error:fallo}=await db.from("cofrades").select("id")
    .eq("id",id).is("fecha_baja",null).maybeSingle();
  if(fallo)throw fallo;
  if(!miembro)return responder({error:"Cofrade no activo"},404);
  if(!await envioPermitido(id))return responder({error:"Los envíos están suspendidos por Administración."},409);
  const {data:suscripciones,error}=await db.from("push_suscripciones_organizacion")
    .select("id,cofrade_id,endpoint,p256dh,auth").eq("cofrade_id",id).eq("activo",true).limit(8);
  if(error)throw error;
  const lista=(suscripciones||[]) as Suscripcion[];
  if(!lista.length)return responder({error:"El cofrade debe activar primero los avisos desde su móvil."},409);
  const ahora=Date.now();
  for(const [k,v] of pruebasRecientes)if(ahora-v>30000)pruebasRecientes.delete(k);
  if(ahora-(pruebasRecientes.get(id)||0)<30000)return responder({error:"Ya se ha enviado una prueba recientemente."},429);
  pruebasRecientes.set(id,ahora);
  const cfg=await config();
  const resultados=await Promise.all(lista.map(s=>enviar(s,{id:0,tipo:"prueba"},cfg)));
  const invalidos=lista.filter((_,i)=>resultados[i].definitivo).map(s=>s.id);
  if(invalidos.length)await db.from("push_suscripciones_organizacion")
    .update({activo:false,actualizado_en:new Date().toISOString()}).in("id",invalidos);
  const enviados=resultados.filter(r=>r.status>=200&&r.status<300).length;
  return responder({ok:true,enviados,dispositivos:lista.length,invalidos:invalidos.length});
}
async function despachar(req:Request,body:Record<string,unknown>){
  const cfg=await config();
  const secreto=req.headers.get("x-amp-push-hook")||"";
  if(!secreto||secreto!==cfg.hook)return responder({error:"No autorizado"},403);
  const id=Number(body.id);
  if(!Number.isSafeInteger(id)||id<1)return responder({error:"Evento inválido"},400);
  const {data:evento,error}=await db.rpc("reclamar_push_evento_servidor",{p_id:id});
  if(error)throw error;
  if(!evento)return responder({ok:true,ignored:true});
  const e=evento as Evento;
  const {data:pareja,error:fallo}=await db.from("proximos_organizadores")
    .select("cofrade_ids,preparacion_id")
    .eq("clave",1).eq("publicado",true)
    .eq("preparacion_id",e.preparacion_id).maybeSingle();
  if(fallo)throw fallo;
  const ids=pareja?.cofrade_ids;
  const receptor=Array.isArray(ids)&&ids.length===2&&ids.includes(e.autor_id)
    ?ids.find((id:string)=>id!==e.autor_id):null;
  if(!receptor){
    await db.from("push_eventos_organizacion").update({
      finalizado_en:new Date().toISOString(),resultado:"organizacion ya no vigente"
    }).eq("id",id);
    return responder({ok:true,ignored:true});
  }
  if(!await envioPermitido(receptor,id)){
    const {error:falloPausa}=await db.from("push_eventos_organizacion").update({
      finalizado_en:new Date().toISOString(),resultado:"envio suspendido por administracion"
    }).eq("id",id);
    if(falloPausa)throw falloPausa;
    return responder({ok:true,ignored:true});
  }
  const {data:suscripciones,error:errorSuscripciones}=await db
    .from("push_suscripciones_organizacion")
    .select("id,cofrade_id,endpoint,p256dh,auth")
    .eq("cofrade_id",receptor).eq("activo",true).limit(10);
  if(errorSuscripciones)throw errorSuscripciones;
  const lista=(suscripciones||[]) as Suscripcion[];
  const resultados=await Promise.all(lista.map(s=>enviar(s,e,cfg)));
  const invalidos=lista.filter((_,i)=>resultados[i].definitivo).map(s=>s.id);
  if(invalidos.length)await db.from("push_suscripciones_organizacion")
    .update({activo:false,actualizado_en:new Date().toISOString()}).in("id",invalidos);
  const enviados=resultados.filter(r=>r.status>=200&&r.status<300).length;
  const temporales=resultados.filter(r=>!(r.status>=200&&r.status<300)&&!r.definitivo).length;
  const terminado=temporales===0||enviados>0;
  const {error:falloFinal}=await db.from("push_eventos_organizacion").update({
    ...(terminado?{finalizado_en:new Date().toISOString()}:{bloqueado_hasta:new Date(Date.now()+60_000).toISOString()}),
    resultado:"enviados="+enviados+",suscripciones="+lista.length+",temporales="+temporales
  }).eq("id",id);
  if(falloFinal)throw falloFinal;
  return responder({ok:true,enviados});
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cabeceras});
  if(req.method!=="POST")return responder({error:"Método no permitido"},405);
  try{
    const body=await req.json();
    if(!body||typeof body!=="object"||Array.isArray(body))
      return responder({error:"Solicitud inválida"},400);
    if(body.action==="dispatch")return await despachar(req,body);
    if(body.action==="admin-test")return await pruebaAdmin(req,body);
    return await registro(req,body);
  }catch(error){
    console.error("Servicio Push:",String(error).slice(0,180));
    return responder({error:"No se pudo completar la operación"},500);
  }
});
