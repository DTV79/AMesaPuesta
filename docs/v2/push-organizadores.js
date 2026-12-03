// Avisos Web Push: permiso explícito por dispositivo, sin acciones de envío manuales.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const endpoint=SUPABASE_URL.replace(/\/$/,"")+"/functions/v1/push-cofradia";
const $=id=>document.getElementById(id);
function bytesClave(valor){
  const normal=valor.replace(/-/g,"+").replace(/_/g,"/");
  const bin=atob(normal+"=".repeat((4-normal.length%4)%4));
  return Uint8Array.from(bin,c=>c.charCodeAt(0));
}
async function pedir(accion,token,datos={}){
  const respuesta=await fetch(endpoint,{
    method:"POST",cache:"no-store",
    headers:{"Content-Type":"application/json","apikey":SUPABASE_PUBLISHABLE_KEY,
      "x-cofrade-token":token},
    body:JSON.stringify({action:accion,...datos}),
  });
  const cuerpo=await respuesta.json().catch(()=>({}));
  if(!respuesta.ok)throw Error(cuerpo.error||"No se pudo configurar el aviso");
  return cuerpo;
}
const esAppleMovil=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)||
  (navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
const comoApp=()=>window.matchMedia("(display-mode: standalone)").matches||
  window.navigator.standalone===true;
function soportado(){
  return window.isSecureContext && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window;
}
function instruccionesPermiso(){
  if(esAppleMovil())return "Permite las notificaciones de A Mesa Puesta en Ajustes > Notificaciones del iPhone o iPad.";
  return "Permite las notificaciones de esta web en los ajustes del navegador (permisos del sitio). Si estás en modo incógnito o navegación privada, abre una ventana normal.";
}
function mensaje(error){
  if(error?.name==="NotAllowedError")return instruccionesPermiso();
  if(error?.name==="AbortError")return "No se pudo activar en este momento. Prueba de nuevo.";
  return error?.message||"No se pudieron configurar los avisos.";
}
export async function iniciarAvisosPush(token,prefijo="org-push"){
  const boton=$(prefijo+"-toggle"),estado=$(prefijo+"-status");
  if(!boton||!estado||boton.dataset.pushIniciado==="1")return;
  boton.dataset.pushIniciado="1";
  const enMenu=prefijo==="menu-push";
  const info=$(prefijo+"-help-toggle"),ayuda=$(prefijo+"-help"),titulo=$(prefijo+"-title");
  function mostrarAyuda(abierta){
    if(info)info.setAttribute("aria-expanded",String(abierta));
    if(ayuda)ayuda.hidden=!abierta;
    if(enMenu)estado.hidden=!abierta||!estado.textContent;
  }
  function ponerEstado(texto){
    estado.textContent=texto;
    if(enMenu)estado.hidden=!texto||info?.getAttribute("aria-expanded")!=="true";
  }
  if(info&&ayuda){
    info.setAttribute("aria-controls",ayuda.id+" "+estado.id);
    info.onclick=()=>mostrarAyuda(info.getAttribute("aria-expanded")!=="true");
    mostrarAyuda(false);
  }
  if(!soportado()&&!(esAppleMovil()&&!comoApp())){
    boton.textContent=enMenu?"🔔 Avisos no disponibles":"No disponibles";
    boton.disabled=true;
    ponerEstado("Este navegador no admite avisos web en este contexto. Prueba con un navegador compatible y una ventana normal, no de incógnito.");
    return;
  }
  if(esAppleMovil()&&!comoApp()){
    boton.textContent=enMenu?"🔔 Instalar app para avisos":"Instalar app";
    boton.disabled=true;
    ponerEstado("En iPhone o iPad (iOS 16.4 o posterior), usa Compartir > Añadir a pantalla de inicio y abre la Cofradía desde su icono para activar los avisos.");
    return;
  }
  if(Notification.permission==="denied"){
    boton.textContent=enMenu?"🔔 Avisos bloqueados":"Bloqueados";
    boton.disabled=true;
    ponerEstado(instruccionesPermiso());
    return;
  }
  let activo=false,pausado=false,bloqueado=false,registro=null,suscripcion=null;
  function pintar(){
    boton.disabled=bloqueado;
    boton.textContent=bloqueado?"Configurando…":enMenu?(activo?(pausado?"🔕 Desactivar (en pausa)":"🔕 Desactivar avisos"):"🔔 Activar avisos"):(activo?"Desactivar":"Activar");
    boton.setAttribute("aria-label",bloqueado?"Configurando avisos":activo?"Desactivar avisos al móvil":"Activar avisos al móvil");
    boton.dataset.active=String(activo);
    if(titulo)titulo.textContent=activo?"🔔 Avisos activos":"🔔 Avisos al móvil";
    if(!estado.dataset.error)ponerEstado(activo&&pausado?"Los envíos están suspendidos por Administración. Tu permiso sigue guardado y no necesitas volver a activarlo.":"");
  }
  function errorUsuario(error){
    estado.dataset.error="1";
    ponerEstado(mensaje(error));
    console.warn("No se pudieron configurar los avisos",error);
  }
  try{
    registro=await navigator.serviceWorker.register("../amp-push-sw.js",{scope:"../",updateViaCache:"none"});
    await navigator.serviceWorker.ready;
    suscripcion=await registro.pushManager.getSubscription();
    if(suscripcion&&Notification.permission==="granted"){
      const result=await pedir("status",token,{endpoint:suscripcion.endpoint});
      activo=result.enabled===true;
      pausado=result.paused===true;
    }
  }catch(error){errorUsuario(error)}
  pintar();
  boton.addEventListener("click",async()=>{
    if(bloqueado)return;
    const desactivar=activo;
    // IMPORTANTE: pedir permiso en el propio gesto, antes de cualquier await.
    const permiso=desactivar||Notification.permission!=="default"
      ?Promise.resolve(Notification.permission)
      :Notification.requestPermission();
    bloqueado=true;delete estado.dataset.error;pintar();
    try{
      if(desactivar){
        if(!suscripcion)throw Error("La suscripción ya no existe en este dispositivo.");
        await pedir("unsubscribe",token,{endpoint:suscripcion.endpoint});
        await suscripcion.unsubscribe();
        suscripcion=null;activo=false;
        ponerEstado("");
      }else{
        if(await permiso!=="granted")
          throw Error("No se ha autorizado el envío de notificaciones. "+instruccionesPermiso());
        const clave=await pedir("public-key",token);
        if(!registro){
          registro=await navigator.serviceWorker.register("../amp-push-sw.js",{scope:"../",updateViaCache:"none"});
          await navigator.serviceWorker.ready;
        }
        suscripcion=await registro.pushManager.getSubscription();
        if(!suscripcion){
          suscripcion=await registro.pushManager.subscribe({
            userVisibleOnly:true,applicationServerKey:bytesClave(clave.publicKey)
          });
        }
        const json=suscripcion.toJSON();
        if(!json.endpoint||!json.keys?.p256dh||!json.keys?.auth)
          throw Error("El navegador no ha generado una suscripción válida.");
        const alta=await pedir("subscribe",token,{
          endpoint:json.endpoint,
          keys:{p256dh:json.keys.p256dh,auth:json.keys.auth}
        });
        activo=true;pausado=alta.paused===true;
      }
    }catch(error){errorUsuario(error);if(enMenu)mostrarAyuda(true)}
    finally{bloqueado=false;pintar();}
  });
}

/** Al salir de la Cofradía, este dispositivo deja de recibir avisos de esa cuenta. */
export async function cancelarAvisosAlSalir(token){
  if(!soportado())return;
  try{
    const registro=await navigator.serviceWorker.getRegistration("../");
    const suscripcion=await registro?.pushManager.getSubscription();
    if(!suscripcion)return;
    try{await pedir("unsubscribe",token,{endpoint:suscripcion.endpoint});}
    finally{await suscripcion.unsubscribe();}
  }catch(error){console.warn("No se pudieron cancelar los avisos al salir",error);}
}
