import{createClient}from"https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.0/+esm";import{crearModuloFotos}from"./restaurantes-fotos.js?v=20261117-fotos-privadas";import{subirFotosDeComida}from"./restaurantes-subida.js?v=20261114-2";import{crearModuloEconomia}from"./restaurantes-economia.js?v=20261118-auditoria-enlaces";import{crearModuloFicha}from"./restaurantes-ficha.js";import{crearModuloAsistencia}from"./restaurantes-asistencia.js?v=20261116-ronda";import{crearPanelCobrosComidas}from"./comidas-cobros.js?v=20261116-v3-bote-totales";import{exportarLiquidacionPdf,prepararLiquidacionPdf,invalidarLiquidacionPdf}from"./restaurantes-pdf.js?v=20261115-reparto-restaurante-miles";const sb=createClient("https://wmfcpnihymiiwgpvbngj.supabase.co","sb_publishable_ij3sYbyMrLI2B34OOYt6JA_Aez1R2cJ");let valoracionesComidas=new Map();let panelCobrosComidas=null;let liquidacionCerrada=false,comidas=[],cofrades=[],rests=[],actual=null,fotosActuales=[],gastosActuales=[],pagosRestaurante=[];const $=id=>document.getElementById(id),fmt=d=>d?new Intl.DateTimeFormat("es-ES").format(new Date(d+"T12:00:00")):"—";const {renderFotos,refrescarFotos,gestionarFoto}=crearModuloFotos({sb,$,getActual:()=>actual,getFotos:()=>fotosActuales,setFotos:v=>fotosActuales=v});const {renderResumenEco,gastoRow,renderGastos,renderPagosRestaurante,wireGastos,addPagadorRest}=crearModuloEconomia({sb,$,esc,getCofrades:()=>cofrades,getGastos:()=>gastosActuales,setGastos:v=>gastosActuales=v,getPagosRest:()=>pagosRestaurante,setPagosRest:v=>pagosRestaurante=v,getActual:()=>actual});const ficha=crearModuloFicha({$,esc,getRests:()=>rests.filter(r=>comidas.some(c=>String(c.restaurante?.id||c.restaurante_id)===String(r.id)))});const asistencia=crearModuloAsistencia({$,esc,getCofrades:()=>cofrades});ficha.conectar();async function init(){const{data:{session}}=await sb.auth.getSession();if(!session||!(await sb.rpc("soy_admin_cofradia")).data){document.body.innerHTML="<main class=shell><div class=panel><h2>Acceso restringido</h2></div></main>";return}const [lc,cf,rr,turnos]=await Promise.all([sb.rpc("listar_comidas_admin"),sb.rpc("listar_cofrades_admin"),sb.rpc("listar_restaurantes_admin"),sb.rpc("resumen_organizacion_comidas_admin")]);comidas=lc.data||[];const {data:historico,error:errorHistorico}=await sb.from("comidas").select("id,carpeta_fotos_legacy,numero_fotos_legacy,resena_estrellas");if(!errorHistorico){const porId=new Map((historico||[]).map(x=>[x.id,x]));comidas=comidas.map(x=>({...x,...(porId.get(x.id)||{})}))}else console.warn("No se pudieron cargar los datos históricos de fotos y valoraciones",errorHistorico);try{const {data:valoraciones,error:errValoraciones}=await sb.rpc("listar_valoraciones_comidas_publicas");if(errValoraciones)throw errValoraciones;valoracionesComidas=new Map((valoraciones||[]).map(v=>[v.codigo,v]));}catch(e){console.warn("No se pudieron cargar las valoraciones actuales",e);}const inicioOrganiza=new Map((turnos.data?.cofrades||[]).map(x=>[String(x.id),Math.max(1,Number(x.ronda_inicio_organizacion)||1)]));const rondaActual=Math.max(1,Number(turnos.data?.ronda_actual)||1);cofrades=(cf.data||[]).filter(x=>!x.fecha_baja).map(x=>{const inicio=inicioOrganiza.get(String(x.id))||1;return {...x,ronda_inicio_organizacion:inicio,organizacion_bloqueada:inicio>rondaActual}});rests=rr.data||[];renderLista();ficha.renderRest();asistencia.renderPersonas();
 if(!panelCobrosComidas){
  panelCobrosComidas=crearPanelCobrosComidas({
   sb,getComidas:()=>comidas,
   onActualizado:async comidaId=>{if(actual===comidaId && $("editor").classList.contains("open"))await cargarEstadoLiquidacion()}
  });
  panelCobrosComidas.actualizar();
 }
 const parametrosAuditoria=new URLSearchParams(window.location.search);
 const comidaAuditoria=parametrosAuditoria.get("comida");
 if(comidaAuditoria&&comidas.some(c=>String(c.id)===comidaAuditoria)){
  await editar(comidaAuditoria);
  if(parametrosAuditoria.get("seccion")==="gastos"){
   const gastoAuditoria=parametrosAuditoria.get("gasto");
   const gastoExacto=Array.from($("gastosExtra").children).find(el=>gastoAuditoria&&el.dataset.gastoId===gastoAuditoria);
   const destinoGasto=gastoExacto||$("gastosExtra");
   destinoGasto.style.boxShadow="0 0 0 3px #c69043";
   destinoGasto.style.borderRadius="12px";
   destinoGasto.scrollIntoView({behavior:"instant",block:"center"});
  }
 }
}async function refrescarListadoComidas(){const{data,error}=await sb.rpc("listar_comidas_admin");if(error)throw error;comidas=(data||[]).map(x=>({...x,...(comidas.find(c=>c.id===x.id)||{}),asistentes:x.asistentes,no_asistentes:x.no_asistentes,invitados:x.invitados}));renderLista();if(panelCobrosComidas)panelCobrosComidas.actualizar()}
let invitadosActuales=[];function renderInvitados(){const box=$("invitadosComida");box.innerHTML=invitadosActuales.map((x,i)=>'<div class="invitadoRow" data-invitado="'+i+'"><label>Nombre<input class="invNombre" value="'+esc(x.nombre)+'" placeholder="Nombre del invitado"></label><label>¿Paga?<select class="invPaga"><option value="no" '+(!x.importe_pagado?'selected':'')+'>No</option><option value="si" '+(x.importe_pagado?'selected':'')+'>Sí</option></select></label><label>Importe €<input class="invImporte" type="number" step=".01" min="0" value="'+(Number(x.importe_pagado)||0)+'" '+(!x.importe_pagado?'disabled':'')+'></label><button type="button" class="mini invQuitar" aria-label="Quitar invitado">×</button></div>').join("");box.querySelectorAll(".invitadoRow").forEach((row,i)=>{row.querySelector(".invQuitar").onclick=()=>{recogerInvitados();invitadosActuales.splice(i,1);renderInvitados()};row.querySelector(".invPaga").onchange=()=>{row.querySelector(".invImporte").disabled=row.querySelector(".invPaga").value!=="si";if(row.querySelector(".invPaga").value!=="si")row.querySelector(".invImporte").value="0"}})}function recogerInvitados(){return invitadosActuales=[...document.querySelectorAll(".invitadoRow")].map((row,i)=>({id:invitadosActuales[i]?.id||null,nombre:row.querySelector(".invNombre").value.trim(),importe_pagado:row.querySelector(".invPaga").value==="si"?Number(row.querySelector(".invImporte").value||0):0}))}async function cargarInvitados(id){const{data,error}=await sb.rpc("gestionar_invitados_comida_admin",{p_comida:id});if(error)throw error;invitadosActuales=data||[];renderInvitados()}$("invitadosComida").addEventListener("input",()=>renderResumenEco());$("invitadosComida").addEventListener("change",()=>renderResumenEco());
$("addInvitado").onclick=()=>{recogerInvitados();invitadosActuales.push({nombre:"",importe_pagado:0});renderInvitados()};function fotosHistoricas(x){const carpeta=String(x.carpeta_fotos_legacy||"").trim();const total=Number(x.numero_fotos_legacy||0);if(!/^[a-zA-Z0-9_-]+$/.test(carpeta)||total<1)return"";const base="https://dtv79.github.io/AMesaPuesta/Fotos/"+encodeURIComponent(carpeta)+"/";return '<div class="legacy-gallery"><img loading="lazy" src="'+base+'1.webp" alt="Fotografía de '+esc(x.restaurante?.nombre||"la comida")+'" onerror="this.style.display=\'none\'"><div class="legacy-gallery-links"><a href="'+base+'1.webp" target="_blank" rel="noopener">Ver foto</a> · <a href="https://dtv79.github.io/AMesaPuesta/v2/restaurantes.html" target="_blank" rel="noopener">Galería histórica ('+total+' fotos)</a></div></div>'}
function estrellasComidaAdmin(x){
  const estado=valoracionesComidas.get(x.codigo_origen);
  const votos=Number(estado?.votos||0);
  const media=votos>0&&estado?.media_general!=null&&Number.isFinite(Number(estado.media_general))
    ?Number(estado.media_general):null;
  const historica=Number(x.resena_estrellas||0);
  const puntuacion=media!==null?media:historica;
  if(!Number.isFinite(puntuacion)||puntuacion<=0)return '';
  // Misma representación que la web pública: intervalos visuales de media estrella.
  const visual=Math.max(0,Math.min(5,Math.round(puntuacion*2)/2));
  const estrellas=Array.from({length:5},(_,i)=>{
    const ancho=Math.max(0,Math.min(1,visual-i))*100;
    return '<span class="star-media" aria-hidden="true"><span class="star-base">★</span><span class="star-relleno" style="width:'+ancho+'%">★</span></span>';
  }).join('');
  const nota=media!==null?media.toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1}):historica.toLocaleString('es-ES');
  const descripcion=(media!==null?'Media de los cofrades: ':'Valoración histórica: ')+nota+'/5';
  return '<div class="stars stars-media" role="img" aria-label="'+descripcion+'" title="'+descripcion+'">'+
    '<span class="stars-media-grupo">'+estrellas+'</span>'+
    (media!==null?'<span class="stars-nota">'+nota+'/5</span>':'')+'</div>';
} function renderLista(){$("lista").innerHTML=comidas.map(x=>'<article class=card><div class=row><span class=pill>'+fmt(x.fecha)+'</span><span class="publication-status"><span class="pill">'+(x.publicada?"Publicada":"No publicada")+'</span>'+(String(x.estado||"").toLowerCase()==="planificada"?'<span class="pill scheduled-status">📅 Programada</span>':"")+'</span></div>'+fotosHistoricas(x)+'<h3>'+esc(x.restaurante?.nombre||"Sin restaurante")+'</h3><div class=meta>👥 '+x.asistentes+' asistentes · '+x.no_asistentes+' no asistieron'+(Number(x.invitados||0)>0?' · '+x.invitados+' '+(Number(x.invitados)===1?'invitado':'invitados'):'')+'</div>'+estrellasComidaAdmin(x)+'<p>'+esc((x.descripcion||"Sin reseña").slice(0,120))+'</p><div class="comida-card-actions"><button class="btn soft editar" data-id="'+x.id+'">Editar ficha</button><button class="btn soft detalle-valoraciones" data-id="'+x.id+'">Ver valoraciones</button><button class="btn soft eliminar-comida" data-id="'+x.id+'" style="color:#9c2626">Eliminar</button></div></article>').join("");document.querySelectorAll(".editar").forEach(b=>b.onclick=()=>editar(b.dataset.id));document.querySelectorAll(".detalle-valoraciones").forEach(b=>b.onclick=()=>verDetalleValoraciones(b.dataset.id));document.querySelectorAll(".eliminar-comida").forEach(b=>b.onclick=()=>confirmarEliminarComida(b.dataset.id))}
async function verDetalleValoraciones(id){
 let dlg=document.getElementById('detalleValoracionesDialog');
 if(!dlg){
  dlg=document.createElement('dialog');
  dlg.id='detalleValoracionesDialog';
  dlg.style.cssText='border:1px solid #e7ded3;border-radius:18px;padding:0;max-width:480px;width:calc(100% - 32px);max-height:min(85vh,720px);overflow:hidden;box-shadow:0 20px 65px #0004';
  document.body.append(dlg);
 }
 const pintar=(resumen,comentarios)=>{
  dlg.innerHTML='<div style="display:flex;flex-direction:column;max-height:min(85vh,720px);min-height:0">'+
    '<div style="position:relative;padding:22px 58px 10px 22px;flex:none">'+resumen+'<button type="button" id="cerrarValoraciones" aria-label="Cerrar detalle de valoraciones" title="Cerrar" style="position:absolute;top:14px;right:14px;width:34px;height:34px;border:1px solid #e9ded5;border-radius:50%;background:#faf7f3;color:#493b34;font-size:22px;line-height:1;cursor:pointer;display:grid;place-items:center">×</button></div>'+
    '<div tabindex="0" role="region" aria-label="Participación y comentarios de la comida" style="padding:0 22px 16px;min-height:0;overflow-y:auto;overscroll-behavior:contain;flex:1">'+comentarios+'</div></div>';
  dlg.querySelector('#cerrarValoraciones').onclick=()=>dlg.close();
 };
 pintar('<h3 style="margin:0 0 12px">⭐ Detalle de valoraciones</h3><p>Cargando datos…</p>','');
 dlg.showModal();
 try{
  const {data,error}=await sb.rpc('detalle_valoraciones_comida_admin',{p_id:id});
  if(error)throw error;
  const d=data||{};
  const fila=(nombre,valor)=>'<div style="display:flex;justify-content:space-between;gap:15px;padding:9px 0;border-bottom:1px solid #eee"><span>'+nombre+'</span><strong>'+((valor===null||valor===undefined)?'—':Number(valor).toLocaleString('es-ES')+' / 5')+'</strong></div>';
  const resumen='<h3 style="margin:0 0 10px">⭐ Detalle de valoraciones</h3><p style="margin:0 0 8px">'+Number(d.total||0)+' '+(Number(d.total)===1?'valoración registrada':'valoraciones registradas')+'</p>'+fila('🍽️ Comida',d.comida)+fila('🤝 Servicio',d.servicio)+fila('🏡 Local y ambiente',d.ambiente)+fila('⭐ Media general',d.general);
  const entradas=d.comentarios?.length?d.comentarios.map(c=>'<div style="padding:10px 0;border-bottom:1px solid #eee"><strong>'+esc(c.autor||'Cofrade')+'</strong><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0">'+esc(c.texto||'')+'</p></div>').join(''):'<p>No hay comentarios.</p>';
  // Solo las personas que asistieron. Nunca se revelan sus puntuaciones individuales.
  const votaron=Array.isArray(d.ya_valoraron)?d.ya_valoraron:[];
  const pendientes=Array.isArray(d.pendientes_valorar)?d.pendientes_valorar:[];
  const totalAsistentes=Number(d.asistentes_total||0);
  const listaNombres=(nombres,vacio)=>nombres.length
    ?'<ul style="padding:0 0 0 20px;margin:8px 0 11px;line-height:1.8">'+nombres.map(nombre=>'<li>'+esc(nombre)+'</li>').join('')+'</ul>'
    :'<p class="muted" style="margin:8px 0 11px">'+vacio+'</p>';
  const grupo=(titulo,nombres,vacio)=>'<details style="border:1px solid #e9ded5;border-radius:10px;margin-top:8px;background:#faf7f3;padding:0 12px">'+
    '<summary style="padding:11px 0;cursor:pointer;font-weight:700">'+titulo+' ('+nombres.length+')</summary>'+
    listaNombres(nombres,vacio)+'</details>';
  const participacion='<section aria-label="Participación en las valoraciones" style="padding-top:12px">'+
    '<h4 style="margin:0 0 5px">👥 Participación: '+votaron.length+' de '+totalAsistentes+' asistentes han valorado</h4>'+
    '<p class="muted" style="margin:5px 0 10px;font-size:12px">Solo cofrades asistentes. Las notas individuales son confidenciales.</p>'+
    grupo('✅ Ya han valorado',votaron,'Todavía no ha valorado ningún asistente.')+
    grupo('⏳ Pendientes de valorar',pendientes,'Todos los cofrades asistentes han valorado la comida.')+
    '</section>';
  const comentarios='<h4 style="margin:18px 0 6px">💬 Comentarios'+(d.comentarios?.length?' ('+d.comentarios.length+')':'')+'</h4>'+
    '<div>'+entradas+'</div>';
  pintar(resumen,participacion+comentarios);
 }catch(e){pintar('<h3>Detalle de valoraciones</h3><p>No se pudo cargar: '+esc(e.message||String(e))+'</p>','')}
}
async function confirmarEliminarComida(id){const c=comidas.find(x=>String(x.id)===String(id));if(!c)return;let dlg=document.getElementById("confirmarEliminarComidaDialog");if(!dlg){dlg=document.createElement("dialog");dlg.id="confirmarEliminarComidaDialog";dlg.style.cssText="border:1px solid #e7ded3;border-radius:16px;padding:24px;max-width:430px;width:calc(100% - 32px);box-shadow:0 18px 60px #0003";dlg.innerHTML='<h3 style="margin:0 0 8px">Eliminar comida</h3><p id="confirmarEliminarComidaTexto"></p><p style="color:#a33;font-size:13px">Esta acción es irreversible. Se eliminarán también valoraciones, comentarios, fotos y participantes. Si hay pagos o movimientos económicos, la eliminación se bloqueará.</p><p id="confirmarEliminarComidaError" style="color:#a33"></p><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px"><button type="button" class="btn soft" id="cancelarEliminarComida">Cancelar</button><button type="button" class="btn primary" id="aceptarEliminarComida">Eliminar comida</button></div>';document.body.appendChild(dlg)}dlg.querySelector("#confirmarEliminarComidaTexto").textContent="¿Eliminar definitivamente la comida del "+fmt(c.fecha)+" ("+(c.restaurante?.nombre||"Sin restaurante")+")?";dlg.querySelector("#confirmarEliminarComidaError").textContent="";dlg.querySelector("#cancelarEliminarComida").onclick=()=>dlg.close();dlg.querySelector("#aceptarEliminarComida").onclick=async()=>{const btn=dlg.querySelector("#aceptarEliminarComida");btn.disabled=true;try{const{error}=await sb.rpc("eliminar_comida_admin",{p_id:id});if(error)throw error;comidas=comidas.filter(x=>String(x.id)!==String(id));renderLista();ficha.renderRest();dlg.close()}catch(e){dlg.querySelector("#confirmarEliminarComidaError").textContent=e.message||String(e)}finally{btn.disabled=false}};dlg.showModal()}
// Un borrador descartado no debe quedar vinculado a otra comida por accidente.
document.addEventListener('click',event=>{
 if(event.target.closest('#nuevo,#cerrar'))delete document.body.dataset.ampPreparacionOrigen;
},true);
function esc(s){return String(s??"").replace(/[&<>"]/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]))}function mostrarEditorSinSaltoMovil(){
 const editor=$("editor");
 editor.classList.add("open");
 editor.scrollTop=0;
 // En móvil es una capa fija: no desplazar la página que queda detrás.
 if(!window.matchMedia("(max-width:720px)").matches){
  editor.scrollIntoView({behavior:"instant",block:"start"});
 }
}
async function editar(id){const{data,error}=await sb.rpc("detalle_comida_admin",{p_id:id});if(error)return AMPDialog.alert(error.message);actual=id;$("fotoMsg").textContent="";ficha.cargar(data);asistencia.cargar(data);try{await cargarInvitados(id);$("invitadosAviso").textContent=""}catch(e){$("invitadosAviso").textContent="Error cargando invitados: "+e.message;return}const v=data.valoracion||{};$("msgValoracion").textContent="";$("valAbierta").checked=!!v.abierta;$("valDesde").value=localDT(v.abre_en);$("valHasta").value=localDT(v.cierra_en);registrarValoracionGuardada();fotosActuales=data.fotos||[];renderFotos();const legado=data.comida||data;const carpeta=legado.carpeta_fotos_legacy;const total=Number(legado.numero_fotos_legacy||0);if(carpeta&&total&&!fotosActuales.length){$("fotos").innerHTML="<div class=\"muted\" style=\"grid-column:1/-1\">Galería histórica ("+total+" fotografías). Se muestran desde el archivo original, sin duplicarlas.</div>"+Array.from({length:total},(_,i)=>"<div class=\"photo\"><a target=\"_blank\" rel=\"noopener\" href=\"https://dtv79.github.io/AMesaPuesta/Fotos/"+encodeURIComponent(carpeta)+"/"+(i+1)+".webp\"><img loading=\"lazy\" src=\"https://dtv79.github.io/AMesaPuesta/Fotos/"+encodeURIComponent(carpeta)+"/"+(i+1)+".webp\" alt=\"Foto histórica "+(i+1)+"\"></a></div>").join("")}const{data:eco}=await sb.rpc("resumen_economia_comida_admin",{p_comida:id});$("aporteBote").value=eco?.aportacion??15;gastosActuales=eco?.gastos||[];const{data:pr}=await sb.rpc("pagos_restaurante_comida_admin",{p_comida:id});pagosRestaurante=pr||[];renderPagosRestaurante();renderGastos();renderResumenEco(eco);await cargarEstadoLiquidacion();mostrarEditorSinSaltoMovil()}function localDT(v){if(!v)return"";const d=new Date(v),z=n=>String(n).padStart(2,"0");return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate())+"T"+z(d.getHours())+":"+z(d.getMinutes())}let valoracionGuardada=null;
function firmaValoracion(){
  return JSON.stringify([$("valAbierta").checked,$("valDesde").value,$("valHasta").value]);
}
function estadoValoracion(abierta,desde,hasta,ahora=Date.now()){
  const inicio=desde?new Date(desde).getTime():null,fin=hasta?new Date(hasta).getTime():null;
  if((inicio!==null&&!Number.isFinite(inicio))||(fin!==null&&!Number.isFinite(fin))||(inicio!==null&&fin!==null&&inicio>=fin))return ["invalid","Fechas no válidas"];
  if(!abierta)return ["disabled","Deshabilitada manualmente"];
  if(inicio!==null&&ahora<inicio)return ["scheduled","Programada"];
  if(fin!==null&&ahora>=fin)return ["closed","Cerrada por fin de plazo"];
  return ["open","Abierta"];
}
function pintarEstadoValoracion(){
  const indicador=$("estadoValoracionReal");
  if(!indicador)return;
  const [tipo,texto]=estadoValoracion($("valAbierta").checked,$("valDesde").value,$("valHasta").value);
  indicador.dataset.estado=tipo;
  const pendiente=valoracionGuardada!==firmaValoracion();
  const etiqueta=pendiente?"Estado al guardar: ":"Estado según configuración: ";
  const nuevo=etiqueta+texto+(pendiente?" · Pendiente de guardar":"");
  if(indicador.textContent!==nuevo)indicador.textContent=nuevo;
}
function registrarValoracionGuardada(){
  valoracionGuardada=firmaValoracion();
  pintarEstadoValoracion();
}
for(const id of ["valAbierta","valDesde","valHasta"]){
  $(id).addEventListener("input",pintarEstadoValoracion);
  $(id).addEventListener("change",pintarEstadoValoracion);
}
setInterval(()=>{if($("editor").classList.contains("open"))pintarEstadoValoracion()},1000);
function prepararConfiguracionValoracion(){
  const desde=$("valDesde").value,hasta=$("valHasta").value;
  const inicio=desde?new Date(desde):null,fin=hasta?new Date(hasta):null;
  if((inicio&&!Number.isFinite(inicio.getTime()))||(fin&&!Number.isFinite(fin.getTime())))
    throw new Error("Revisa las fechas de la valoración.");
  if(inicio&&fin&&inicio>=fin)
    throw new Error("El cierre de la valoración debe ser posterior a su apertura.");
  return {
    p_comida:actual,p_abierta:$("valAbierta").checked,
    p_abre:inicio?inicio.toISOString():null,
    p_cierra:fin?fin.toISOString():null
  };
}
async function guardarConfiguracionValoracion(){
  const boton=$("guardarValoracion"),mensaje=$("msgValoracion");
  if(!actual){mensaje.textContent="Guarda primero la comida.";return false;}
  let parametros;
  try{parametros=prepararConfiguracionValoracion();}
  catch(e){mensaje.textContent=e.message;return false;}
  boton.disabled=true;mensaje.textContent="Guardando valoración…";
  try{
    const {error}=await sb.rpc("configurar_valoracion_comida_admin",parametros);
    if(error)throw error;
    registrarValoracionGuardada();
    mensaje.textContent="✓ Valoración actualizada. La liquidación no se ha modificado.";
    return true;
  }catch(e){
    mensaje.textContent="Error al guardar: "+(e.message||String(e));
    return false;
  }finally{boton.disabled=false;}
}
function bloquearEconomiaCerrada(){const cerrado=liquidacionCerrada;const selectores="#fecha,#estado,#importe,#todosAsisten,[data-asis],[data-org],#aporteBote,#addInvitado,#addPagadorRest,#addGasto,#invitadosComida input,#invitadosComida select,#invitadosComida button,.pagoRestRow input,.pagoRestRow select,.pagoRestRow button,.gastoRow input,.gastoRow select,.gastoRow button";document.querySelectorAll(selectores).forEach(el=>{const enEspera=el.matches("[data-org]")&&el.dataset.organizacionEspera==="true";el.disabled=cerrado||enEspera;el.title=cerrado?"Reabre la liquidación para modificar los datos económicos":enEspera?"Se incorpora a la organización en la ronda siguiente":""});const guardar=$("guardar");if(guardar)guardar.textContent=cerrado?"Guardar ficha":"Guardar comida";const aclaracion=$("avisoGuardarFicha");if(aclaracion)aclaracion.style.display=cerrado?"block":"none";const calcular=$("calcularLiquidacion");if(calcular)calcular.disabled=cerrado;const aviso=$("avisoBloqueoEconomia");if(aviso)aviso.style.display=cerrado?"block":"none";const acciones=$("accionesInformeComida");if(acciones)acciones.style.display=cerrado?"flex":"none"}function eurosMovimientoLiquidacion(importe){return Number(importe).toLocaleString("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2})+" €"}
async function cargarEstadoLiquidacion(){if(!actual)return;const{data:e}=await sb.rpc("estado_liquidacion_comida_admin",{p_comida:actual});liquidacionCerrada=!!e?.cerrada;bloquearEconomiaCerrada();if(!e?.cerrada){invalidarLiquidacionPdf(actual);$("estadoLiquidacion").innerHTML="";$("cerrarLiquidacion").style.display=actual?"inline-block":"none";return}$("cerrarLiquidacion").style.display="none";invalidarLiquidacionPdf(actual);prepararLiquidacionPdf({sb,id:actual,cofrades}).catch(err=>console.warn("No se pudo precargar el PDF",err));const mov=e.movimientos||[],bote=e.bote||[],invitados=e.invitados||[],todoCof=mov.every(m=>m.pagado),todoBote=bote.every(m=>m.pagado),todoInvitados=invitados.every(m=>m.pagado);$("estadoLiquidacion").innerHTML='<div class="card"><div class="row"><strong>🔒 Liquidación cerrada</strong><span class="pill">'+e.pagados+'/'+e.total+' entre cofrades</span></div><div style="margin-top:10px"><strong>Transferencias entre cofrades</strong></div>'+mov.map(m=>'<div class="liquidacion-fila"><div class="liquidacion-info"><span class="liquidacion-nombres">'+esc(m.de)+' → '+esc(m.a)+'</span><b class="liquidacion-importe">'+eurosMovimientoLiquidacion(m.importe)+'</b></div><button class="mini marcarPago" data-id="'+m.id+'" data-p="'+(!m.pagado)+'">'+(m.pagado?'✓ Pagado':'Pendiente')+'</button></div>').join('')+(bote.length?'<div style="margin-top:14px"><strong>💰 Reembolso del bote</strong><div class="muted">El bote devuelve al pagador la parte de la factura que cubre la Cofradía.</div></div>'+bote.map(m=>'<div class="liquidacion-fila"><div class="liquidacion-info"><span class="liquidacion-nombres">Bote → '+esc(m.a)+'</span><b class="liquidacion-importe">'+eurosMovimientoLiquidacion(m.importe)+'</b></div><button class="mini marcarBote" data-id="'+m.id+'" data-p="'+(!m.pagado)+'">'+(m.pagado?'✓ Pagado':'Pendiente')+'</button></div>').join(''):'')+(invitados.length?'<div style="margin-top:14px"><strong>👥 Cobros de invitados</strong><div class="muted">Se pagan directamente al cofrade que adelantó el restaurante. No afectan a la tesorería de la Cofradía.</div></div>'+invitados.map(m=>'<div class="liquidacion-fila"><div class="liquidacion-info"><span class="liquidacion-nombres">'+esc(m.de)+' → '+esc(m.a)+'</span><b class="liquidacion-importe">'+eurosMovimientoLiquidacion(m.importe)+'</b></div><button class="mini marcarInvitado" data-id="'+m.id+'" data-p="'+(!m.pagado)+'">'+(m.pagado?'✓ Cobrado':'Pendiente')+'</button></div>').join(''):'')+(todoCof&&todoBote&&todoInvitados?'<div class="ok" style="font-weight:900;margin-top:10px">🟢 Comida completamente liquidada</div>':'')+'<button class="mini reabrirLiq" style="margin-top:12px">Reabrir liquidación</button></div>';document.querySelectorAll(".marcarPago").forEach(b=>b.onclick=async()=>{const{error}=await sb.rpc("marcar_pago_liquidacion_admin",{p_id:b.dataset.id,p_pagado:b.dataset.p==="true"});if(error)return AMPDialog.alert(error.message);await cargarEstadoLiquidacion();if(panelCobrosComidas)panelCobrosComidas.actualizar()});document.querySelectorAll(".marcarBote").forEach(b=>b.onclick=async()=>{const{error}=await sb.rpc("marcar_pago_bote_liquidacion_admin",{p_id:b.dataset.id,p_pagado:b.dataset.p==="true"});if(error)return AMPDialog.alert(error.message);await cargarEstadoLiquidacion();if(panelCobrosComidas)panelCobrosComidas.actualizar()});document.querySelectorAll(".marcarInvitado").forEach(b=>b.onclick=async()=>{const{error}=await sb.rpc("marcar_cobro_invitado_comida_admin",{p_id:b.dataset.id,p_pagado:b.dataset.p==="true"});if(error)return AMPDialog.alert(error.message);await cargarEstadoLiquidacion()});document.querySelectorAll(".reabrirLiq").forEach(b=>b.onclick=async()=>{const dlg=$("reabrirLiquidacionDialog");const aviso=$("reabrirLiquidacionError");if(aviso){aviso.hidden=true;aviso.textContent=""}const cancelarBtn=$("cancelarReabrirLiquidacion"),aceptarBtn=$("aceptarReabrirLiquidacion"),intro=$("reabrirLiquidacionIntro"),nota=$("reabrirLiquidacionNota");cancelarBtn.hidden=false;aceptarBtn.textContent="Reabrir liquidación";if(intro)intro.hidden=false;if(nota)nota.hidden=false;const confirmado=await new Promise(resolve=>{const aceptar=$("aceptarReabrirLiquidacion"),cancelar=$("cancelarReabrirLiquidacion");const terminar=valor=>{if(!valor)dlg.close();resolve(valor)};aceptar.onclick=()=>terminar(true);cancelar.onclick=()=>terminar(false);dlg.oncancel=e=>{e.preventDefault();terminar(false)};dlg.showModal()});if(!confirmado)return;const{error}=await sb.rpc("reabrir_liquidacion_comida_admin",{p_comida:actual});if(error){const aviso=$("reabrirLiquidacionError");if(aviso){aviso.textContent=error.message;aviso.hidden=false;cancelarBtn.hidden=true;aceptarBtn.textContent="Aceptar";aceptarBtn.onclick=()=>dlg.close();if(intro)intro.hidden=true;if(nota)nota.hidden=true;aviso.scrollIntoView({block:"nearest"})}else $("msg").textContent=error.message;return}dlg.close();$("cerrarLiquidacion").style.display="inline-block";$("estadoLiquidacion").innerHTML="";$("liquidacion").innerHTML="";liquidacionCerrada=false;bloquearEconomiaCerrada();})} $("cerrarLiquidacion").onclick=async()=>{const dlg=$("confirmarLiquidacionDialog");const confirmado=await new Promise(resolve=>{const aceptar=$("aceptarCierreLiquidacion"),cancelar=$("cancelarCierreLiquidacion");const terminar=valor=>{dlg.close();resolve(valor)};aceptar.onclick=()=>terminar(true);cancelar.onclick=()=>terminar(false);dlg.oncancel=e=>{e.preventDefault();terminar(false)};dlg.showModal()});if(!confirmado)return;try{if(!actual)throw Error("Guarda primero la comida para poder cerrar la liquidación.");const historica=await sb.rpc("cerrar_liquidacion_historica_sin_pagador_admin",{p_comida:actual});if(historica.error)throw historica.error;if(historica.data===true){await cargarEstadoLiquidacion();await refrescarListadoComidas();$("msg").textContent="Comida histórica cerrada sin crear pagos, reembolsos ni alterar las cuentas.";return}const invitados=recogerInvitados();if(invitados.some(x=>!x.nombre||!Number.isFinite(x.importe_pagado)||x.importe_pagado<0))throw Error("Revisa nombres e importes de invitados.");const payload={...ficha.payload(actual),...asistencia.payload()};const guardado=await sb.rpc("guardar_comida_admin",{p:payload});if(guardado.error)throw Error("No se pudo guardar la asistencia y la ficha: "+guardado.error.message);actual=guardado.data;const gi=await sb.rpc("gestionar_invitados_comida_admin",{p_comida:actual,p_invitados:invitados});if(gi.error)throw Error("No se pudieron guardar los invitados: "+gi.error.message);await guardarEconomia();const{error}=await sb.rpc("cerrar_liquidacion_comida_admin",{p_comida:actual});if(error)throw error;await cargarEstadoLiquidacion();await refrescarListadoComidas()}catch(e){const aviso=$("msg");aviso.textContent="No se pudo cerrar la liquidación: "+(e.message||String(e));aviso.scrollIntoView({block:"nearest"})}};$("calcularLiquidacion").onclick=()=>{try{const personas=cofrades.map(c=>({id:String(c.id),nombre:c.nombre}));const nombres=new Map(personas.map(p=>[p.id,p.nombre]));const saldo=new Map(personas.map(p=>[p.id,0]));const add=(id,n)=>{id=String(id);if(!saldo.has(id))throw Error("Pagador no reconocido");saldo.set(id,saldo.get(id)+n)};const asistentes=[...document.querySelectorAll("[data-asis]")].filter(x=>x.value==="si").map(x=>x.dataset.asis);if(!asistentes.length)throw Error("Selecciona al menos un asistente.");const pagosRest=[...document.querySelectorAll(".pagoRestRow")].map(row=>({id:row.querySelector(".pagoRestPersona").value,importe:Number(row.querySelector(".pagoRest").value||0)})).filter(p=>p.importe>0);if(pagosRest.some(p=>!p.id))throw Error("Selecciona el cofrade que adelantó cada importe del restaurante.");const restaurante=pagosRest.reduce((n,p)=>n+p.importe,0);const invitadosPagos=recogerInvitados().reduce((n,p)=>n+Number(p.importe_pagado||0),0);if(invitadosPagos>restaurante)throw Error("Los pagos de invitados superan la factura.");if(restaurante<=0)throw Error("Añade los pagos del restaurante para calcular.");pagosRest.forEach(p=>add(p.id,p.importe));const bote=Math.min(restaurante-invitadosPagos,Math.max(0,Number($("aporteBote").value||0))*personas.length);let boteRestante=bote,invitadosRestantes=invitadosPagos;const adelantosAgrupados=[...pagosRest.reduce((m,p)=>(m.set(p.id,(m.get(p.id)||0)+p.importe),m),new Map())].map(([id,importe])=>({id,importe})).sort((a,b)=>a.importe-b.importe||a.id.localeCompare(b.id));for(const p of adelantosAgrupados){const delBote=Math.min(p.importe,boteRestante);boteRestante-=delBote;const delInvitado=Math.min(p.importe-delBote,invitadosRestantes);invitadosRestantes-=delInvitado;add(p.id,-delBote-delInvitado)}const cuota=(restaurante-bote-invitadosPagos)/asistentes.length;asistentes.forEach(id=>add(id,-cuota));let totalExtra=0;for(const el of document.querySelectorAll(".gastoRow")){const concepto=el.querySelector(".gConcepto").value.trim();if(!concepto)continue;const importe=Number(el.querySelector(".gImporte").value||0);if(importe<0)throw Error("Importe negativo en "+concepto);if(!importe)continue;if(el.querySelector(".gBote")?.checked){totalExtra+=importe;continue}const reparto=el.querySelector(".gReparto").value==="seleccionados"?[...el.querySelectorAll(".gCofrade:checked")].map(x=>x.value):asistentes;if(!reparto.length)throw Error("Selecciona quién comparte el gasto: "+concepto);const pagos=[...el.querySelectorAll(".gPagoRow")].map(row=>({id:row.querySelector(".gPagoPersona").value,importe:Number(row.querySelector(".gPago").value||0)})).filter(p=>p.importe>0);if(pagos.some(p=>!p.id))throw Error("Selecciona los pagadores de "+concepto);if(Math.abs(pagos.reduce((n,p)=>n+p.importe,0)-importe)>.011)throw Error("Los adelantos de "+concepto+" deben sumar "+importe.toFixed(2)+" €");pagos.forEach(p=>add(p.id,p.importe));reparto.forEach(id=>add(id,-importe/reparto.length));totalExtra+=importe}// Compensar primero los reembolsos del bote con las deudas de quienes adelantaron.
const repartoBote=new Map();let disponibleBote=bote;
for(const p of adelantosAgrupados){const n=Math.min(p.importe,disponibleBote);repartoBote.set(p.id,n);disponibleBote-=n}
const deudoresBote=[...saldo].filter(([id,n])=>n<-.009&&(repartoBote.get(id)||0)>.009).sort((a,b)=>a[1]-b[1]);
for(const [deudor] of deudoresBote){let disponible=Math.min(-saldo.get(deudor),repartoBote.get(deudor)||0);const acreedoresBote=[...saldo].filter(([id,n])=>id!==deudor&&n>.009&&adelantosAgrupados.some(p=>p.id===id)).sort((a,b)=>b[1]-a[1]);for(const [acreedor] of acreedoresBote){if(disponible<=.009)break;const n=Math.min(disponible,Math.max(0,saldo.get(acreedor)),Math.max(0,-saldo.get(deudor)));if(n<=.009)continue;repartoBote.set(deudor,repartoBote.get(deudor)-n);repartoBote.set(acreedor,(repartoBote.get(acreedor)||0)+n);add(deudor,n);add(acreedor,-n);disponible-=n}}
const deudores=[],acreedores=[];for(const [id,n] of saldo){if(n<-.005)deudores.push({id,n:-n});else if(n>.005)acreedores.push({id,n})}deudores.sort((a,b)=>b.n-a.n);acreedores.sort((a,b)=>b.n-a.n);const transferencias=[];let i=0,j=0;while(i<deudores.length&&j<acreedores.length){const d=deudores[i],a=acreedores[j],n=Math.min(d.n,a.n);if(n>.005)transferencias.push({de:nombres.get(d.id),a:nombres.get(a.id),importe:n});d.n-=n;a.n-=n;if(d.n<.005)i++;if(a.n<.005)j++}const euros=n=>n.toLocaleString("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";$("liquidacion").innerHTML='<div class="card"><strong>Simulación de pagos · sin guardar</strong><div class="muted" style="margin-top:6px">Restaurante: '+euros(restaurante)+' · Invitados: '+euros(invitadosPagos)+' · Bote: '+euros(bote)+' · Gastos adicionales: '+euros(totalExtra)+' · '+asistentes.length+' asistentes</div><strong style="display:block;margin-top:12px">Pagos simplificados entre cofrades</strong>'+(transferencias.length?transferencias.map(p=>'<div style="margin-top:8px">'+esc(p.de)+' → '+esc(p.a)+': <b>'+euros(p.importe)+'</b></div>').join(""):'<div class="muted">No hay transferencias entre cofrades.</div>')+(bote>0?'<div class="muted" style="margin-top:12px">El bote reembolsa '+euros(bote)+' a quienes adelantaron el restaurante, compensando primero las deudas de quienes adelantaron dinero. Ese reembolso no figura como transferencia entre cofrades.</div>':'')+'</div>';$("cerrarLiquidacion").style.display=actual&&!liquidacionCerrada?"inline-block":"none"}catch(e){$("liquidacion").innerHTML='<div class="card" style="color:#b42318">'+esc(e.message)+'</div>'; $("cerrarLiquidacion").style.display="none"}};$("todosAsisten").onclick=()=>asistencia.marcarTodos();$("addPagadorRest").onclick=()=>addPagadorRest();$("addGasto").onclick=()=>{const d=document.createElement("div");d.innerHTML=gastoRow();$("gastosExtra").appendChild(d.firstElementChild);wireGastos()};$("nuevo").onclick=()=>{liquidacionCerrada=false;bloquearEconomiaCerrada();actual=null;ficha.limpiar();asistencia.limpiar();invitadosActuales=[];renderInvitados();gastosActuales=[];pagosRestaurante=[];renderPagosRestaurante();renderGastos();$("aporteBote").value=15;$("liquidacion").innerHTML="";$("estadoLiquidacion").innerHTML="";$("cerrarLiquidacion").style.display="none";$("msg").textContent="";$("msgValoracion").textContent="";$("valAbierta").checked=false;$("valDesde").value="";$("valHasta").value="";registrarValoracionGuardada();fotosActuales=[];renderFotos();mostrarEditorSinSaltoMovil()};$("cerrar").onclick=()=>$("editor").classList.remove("open");$("guardarValoracion").onclick=guardarConfiguracionValoracion;
$("guardar").onclick=async()=>{
 const boton=$("guardar"),mensaje=$("msg");
 try{prepararConfiguracionValoracion();}
 catch(e){mensaje.textContent=e.message;return;}
 boton.disabled=true;mensaje.textContent="Guardando…";
 try{
  if(liquidacionCerrada){
   // La RPC de lista blanca ignora fecha, estado, importe y cualquier asistente,
   // organizador, invitado, gasto o pago que pudiera aparecer en el formulario.
   const p=ficha.payload(actual);
   const{error}=await sb.rpc("actualizar_ficha_comida_cerrada_admin",{p});
   if(error)throw error;
   const ok=await guardarConfiguracionValoracion();
   if(!ok){mensaje.textContent="✓ Ficha guardada; revisa el mensaje de valoración.";return;}
   mensaje.textContent="✓ Ficha y valoración guardadas sin modificar la liquidación.";
   setTimeout(()=>location.reload(),700);
   return;
  }
  const invitados=recogerInvitados();
  if(invitados.some(x=>!x.nombre||x.importe_pagado<0||(x.importe_pagado>0&&!Number.isFinite(x.importe_pagado)))){
   mensaje.textContent="Revisa nombres e importes de invitados";return;
  }
  const p={...ficha.payload(actual),...asistencia.payload()};
  const{data,error}=await sb.rpc("guardar_comida_admin",{p});
  if(error)throw error;
  actual=data;
  const preparacionOrigen=document.body.dataset.ampPreparacionOrigen;
  if(preparacionOrigen){
   const {error:enlaceError}=await sb.rpc("vincular_comida_organizacion_admin",{
    p_preparacion:preparacionOrigen,p_comida:actual
   });
   if(enlaceError)throw Error("Comida guardada, pero no se pudo vincular a la organización: "+enlaceError.message);
   delete document.body.dataset.ampPreparacionOrigen;
  }
  try{
   const{error:ie}=await sb.rpc("gestionar_invitados_comida_admin",{p_comida:actual,p_invitados:invitados});
   if(ie)throw ie;
   await guardarEconomia();
  }catch(e){
   mensaje.textContent="Comida guardada, pero error en economía: "+e.message;return;
  }
  if(!await guardarConfiguracionValoracion()){
   mensaje.textContent="Comida guardada; revisa la configuración de valoración.";return;
  }
  mensaje.textContent="✓ Comida guardada";
  setTimeout(()=>location.reload(),500);
 }catch(e){mensaje.textContent="Error al guardar: "+(e.message||String(e));}
 finally{boton.disabled=false;}
};$("subirFotos").onclick=async()=>{
 const boton=$("subirFotos"),mensaje=$("fotoMsg"),input=$("fotoInput");
 if(boton.disabled)return;
 if(!actual)return AMPDialog.alert("Guarda primero la comida.");
 const files=[...input.files];
 if(!files.length){mensaje.textContent="Selecciona al menos una fotografía.";return;}
 boton.disabled=true;
 const textoOriginal=boton.textContent;
 boton.textContent="Subiendo…";
 mensaje.setAttribute("role","status");
 mensaje.setAttribute("aria-live","polite");
 try{
  const resultado=await subirFotosDeComida({
   sb,comida:actual,files,onProgress:estado=>{mensaje.textContent=estado;}
  });
  // La selección se limpia para evitar duplicar los archivos que sí se guardaron.
  input.value="";
  let refrescadas=false;
  try{await refrescarFotos();refrescadas=true;}
  catch(error){console.error("Error actualizando galería",error);}
  const partes=[resultado.guardadas
   ? "✓ "+resultado.guardadas+" de "+resultado.total+" fotos guardadas."
   : "No se ha guardado ninguna foto."];
  if(refrescadas&&resultado.guardadas)partes.push("Total en la ficha: "+fotosActuales.length+".");
  else if(!refrescadas&&resultado.guardadas)partes.push("Actualiza la ficha para verlas.");
  if(resultado.errores.length)partes.push("Errores: "+resultado.errores.join(" | "));
  mensaje.textContent=partes.join(" ");
 }catch(error){
  console.error("Error inesperado subiendo fotografías",error);
  mensaje.textContent="No se pudo completar la subida: "+(error?.message||String(error));
 }finally{
  boton.disabled=false;
  boton.textContent=textoOriginal;
 }
};async function guardarEconomia(){if(!actual)return;const gastos=[...document.querySelectorAll(".gastoRow")].map(el=>({concepto:el.querySelector(".gConcepto").value,importe:el.querySelector(".gImporte").value||0,pagador_id:null,pagado_con_remanente:el.querySelector(".gBote").checked,remanente_pagado:el.querySelector(".gBotePagado").checked,reparto:el.querySelector(".gBote").checked?"bote":el.querySelector(".gReparto").value,cofrades:el.querySelector(".gBote").checked?[]:[...el.querySelectorAll(".gCofrade:checked")].map(x=>x.value),pagos:el.querySelector(".gBote").checked?[]:[...el.querySelectorAll(".gPago")].filter(x=>Number(x.value)>0).map(x=>({cofrade_id:x.closest(".gPagoRow").querySelector(".gPagoPersona").value,importe:Number(x.value)})).filter(x=>x.cofrade_id)})).filter(g=>g.concepto.trim());const{error}=await sb.rpc("guardar_economia_comida_admin",{p_comida:actual,p_aportacion:Number($("aporteBote").value||0),p_pagador:null,p_gastos:gastos,p_pagos_restaurante:[...document.querySelectorAll(".pagoRest")].filter(x=>Number(x.value)>0).map(x=>({cofrade_id:x.closest(".pagoRestRow").querySelector(".pagoRestPersona").value,importe:Number(x.value)})).filter(x=>x.cofrade_id)});if(error)throw error}function mostrarAvisoInforme(titulo,mensaje){
 let dlg=document.getElementById("avisoInformeComida");
 if(!dlg){
   dlg=document.createElement("dialog");dlg.id="avisoInformeComida";
   dlg.style.cssText="border:1px solid #e9dfd3;border-radius:17px;padding:24px;max-width:440px;width:calc(100% - 36px);box-shadow:0 18px 60px #0004;background:#fff;color:#26231f";
   dlg.innerHTML='<h3 id="avisoInformeTitulo" style="margin:0 0 12px;color:#571923"></h3><p id="avisoInformeTexto" style="margin:0 0 22px;line-height:1.6;white-space:pre-line"></p><div style="display:flex;justify-content:flex-end"><button type="button" class="btn primary" id="avisoInformeAceptar">Aceptar</button></div>';
   document.body.appendChild(dlg);
   dlg.querySelector("#avisoInformeAceptar").onclick=()=>dlg.close();
 }
 dlg.querySelector("#avisoInformeTitulo").textContent=titulo;
 dlg.querySelector("#avisoInformeTexto").textContent=mensaje;
 if(!dlg.open)dlg.showModal();
}
window.addEventListener("amp-informe-aviso",e=>mostrarAvisoInforme(e.detail.title,e.detail.message));
for(const [id,compartir] of [["descargarInformeComida",false],["compartirInformeComida",true]]){
 const btn=$(id);
 if(btn)btn.onclick=async()=>{if(!actual||!liquidacionCerrada)return;btn.disabled=true;try{await exportarLiquidacionPdf({sb,id:actual,cofrades,compartir})}catch(e){mostrarAvisoInforme("No se pudo generar el PDF",e.message||String(e))}finally{btn.disabled=false}};
}
document.addEventListener("amp-confirmar-eliminar-gasto",e=>{const el=e.detail.el;let dlg=document.getElementById("confirmarGastoDialog");if(!dlg){dlg=document.createElement("dialog");dlg.id="confirmarGastoDialog";dlg.style.cssText="border:1px solid #e9dfd3;border-radius:16px;padding:24px;max-width:360px;width:calc(100% - 32px);box-shadow:0 18px 60px #0003";dlg.innerHTML='<h3 style="margin:0 0 8px">Eliminar gasto adicional</h3><p>¿Quieres eliminar este gasto de la comida?</p><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px"><button type="button" class="btn soft" id="cancelarGastoDialog">Cancelar</button><button type="button" class="btn primary" id="aceptarGastoDialog">Eliminar gasto</button></div>';document.body.appendChild(dlg)}dlg.querySelector("#cancelarGastoDialog").onclick=()=>dlg.close();dlg.querySelector("#aceptarGastoDialog").onclick=()=>{el.remove();dlg.close();$("liquidacion").innerHTML=""};dlg.showModal()});init();
