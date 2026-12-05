import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import {comidasConFotosHabilitadas,subirFotosCofrade} from './fotos-cofrades.js';

const API = SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/listados-cofradia?consulta=listar_comidas_publicas_v2';
let comidas = [];
let valoracionesDisponibles = new Map();
let comidasFotosHabilitadas = new Set();
let meteorologiaComidas = new Map();

// Resumen histórico diario: se muestra la máxima del día, no una temperatura
// inventada para la hora de la sobremesa.
function condicionHistorica(codigo) {
  const c=Number(codigo);
  if(c===0)return ['☀️','Despejado'];
  if(c===1)return ['🌤️','Casi despejado'];
  if(c===2)return ['⛅','Parcialmente nuboso'];
  if(c===3)return ['☁️','Nublado'];
  if(c===45||c===48)return ['🌫️','Niebla'];
  if([51,53,55,56,57].includes(c))return ['🌦️','Llovizna'];
  if([61,63,65,66,67].includes(c))return ['🌧️','Lluvia'];
  if([71,73,75,77,85,86].includes(c))return ['🌨️','Nieve'];
  if([80,81,82].includes(c))return ['🌦️','Chubascos'];
  if([95,96,99].includes(c))return ['⛈️','Tormenta'];
  return null;
}
function bloqueMeteorologia(m){
  if(esProxima(m))return null;
  const dato=meteorologiaComidas.get(m.codigo);
  if(!dato||!Number.isFinite(Number(dato.temperatura_max)))return null;
  const condicion=condicionHistorica(dato.codigo_tiempo);
  if(!condicion)return null;
  const elemento=el('div','meal-historical-weather');
  elemento.title='Tiempo histórico aproximado del día, según Open-Meteo. Temperatura máxima diaria; no necesariamente la de la hora de comer.';
  elemento.append(el('span','meal-weather-icon',condicion[0]));
  const temperatura=Math.round(Number(dato.temperatura_max));
  elemento.append(el('span','',temperatura+' °C máx. · '+condicion[1]));
  return elemento;
}

function el(tag, clase = '', texto = null) {
  const node = document.createElement(tag);
  if (clase) node.className = clase;
  if (texto !== null) node.textContent = String(texto);
  return node;
}
function txt(v) { return String(v ?? '').trim(); }
function direccionVisible(valor) {
  const original=txt(valor);
  // Únicamente cambia la presentación si existen calle, código postal, localidad y provincia.
  const match=/^(.*?),\s*(\d{5})\s+([^,]+),\s*([^,]+)\s*$/.exec(original);
  return match ? match[1].trim()+'. '+match[2]+' '+match[3].trim()+' ('+match[4].trim()+')' : original;
}

function fecha(iso, corto = false) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt(iso));
  if (!match) return 'Fecha pendiente';
  const date = new Date(+match[1], +match[2]-1, +match[3], 12);
  return new Intl.DateTimeFormat('es-ES', corto
    ? {day:'numeric',month:'short',year:'numeric'}
    : {day:'numeric',month:'long',year:'numeric'}).format(date);
}
const STORAGE_FOTOS = SUPABASE_URL.replace(/\/$/,'') + '/storage/v1/object/public/comidas/';
function urlFotoGuardada(ruta) {
  if(String(ruta).startsWith('https://')) return ruta;
  return STORAGE_FOTOS + String(ruta).split('/').map(encodeURIComponent).join('/');
}
function urlsFotos(m) {
  const guardadas=(Array.isArray(m.fotos_nuevas)?m.fotos_nuevas:[]).filter(f=>f&&f.ruta).map(f=>f.url||urlFotoGuardada(f.ruta));
  return [...new Set(guardadas)];
}
function fotosDisponibles(m) { return urlsFotos(m).length>0; }
function origenFoto(m,index) { return urlsFotos(m)[index] || ''; }
function foto(m,clase) {
  const box=el('div',clase);
  const fallback=el('span','image-fallback','🍽');
  fallback.setAttribute('aria-hidden','true');
  box.append(fallback);
  const urls=urlsFotos(m);
  if(urls.length){
    const img=el('img');
    let i=0;
    img.src=urls[0];
    img.alt='Recuerdo de '+txt(m.restaurante);
    img.loading='lazy';
    img.decoding='async';
    img.addEventListener('load',()=>{fallback.hidden=true;});
    img.addEventListener('error',()=>{if(++i<urls.length)img.src=urls[i];else img.remove();});
    box.append(img);
  }
  return box;
}
function estrellas(n) {
  const x = Number(n);
  return Number.isInteger(x)&&x>0&&x<=5 ? '★'.repeat(x)+'☆'.repeat(5-x) : 'Sin valoración';
}
// Una nota real de 3,5 se muestra como 3 estrellas completas, media y una vacía.
// Solo la representación visual se redondea al medio punto más cercano.
function estrellasConMitades(media) {
  const grupo=el('span','rating-stars-precise');
  const valor=Math.max(0,Math.min(5,Math.round(Number(media)*2)/2));
  for(let i=0;i<5;i++){
    const estrella=el('span','rating-star');
    estrella.setAttribute('aria-hidden','true');
    estrella.append(el('span','rating-star-base','★'));
    const relleno=el('span','rating-star-fill','★');
    relleno.style.width=(Math.max(0,Math.min(1,valor-i))*100)+'%';
    estrella.append(relleno);
    grupo.append(estrella);
  }
  return grupo;
}
function linkExterno(url) {
  try {const parsed=new URL(txt(url));return ['https:','http:'].includes(parsed.protocol)?parsed.href:'';}
  catch{return '';}
}
function ubicacion(m) {
  const lat=Number(m.latitud),lon=Number(m.longitud);
  const coords=Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90
    && Math.abs(lon)<=180&&lat!==0&&lon!==0;
  const query=coords ? String(lat)+','+String(lon) : txt(m.direccion)||txt(m.restaurante);
  return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query);
}
function mostrarMensaje(destino, contenido, error=false) {
  destino.replaceChildren(el('div','message'+(error?' error':''),contenido));
}
async function consultarHistorial() {
  const c=new AbortController();
  const timer=setTimeout(()=>c.abort(),16000);
  try {
    const res=await fetch(API,{
      method:'POST',
      headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'x-cofrade-token':localStorage.getItem('amp_cofrade_token')||'','Content-Type':'application/json','Accept':'application/json'},
      body:'{}',cache:'no-store',signal:c.signal
    });
    if (!res.ok) throw new Error('HTTP '+res.status);
    const list=await res.json();
    if(!Array.isArray(list)) throw new Error('Formato no válido');
    // La consulta pública ya filtra las comidas por «Publicada» en administración.
    // Una comida publicada debe verse aquí aunque su fecha sea hoy o futura.
    return list.filter(x=>x&&x.codigo&&x.fecha&&x.restaurante);
  } finally {clearTimeout(timer);}
}
function pintarNotaComida(stars,m){
  const estadoValoracion=valoracionesDisponibles.get(m.codigo);
  const nota=estadoValoracion?.media_general;
  const notaFinal=estadoValoracion&&Number(estadoValoracion.votos)>0&&nota!=null&&Number.isFinite(Number(nota)) ? Number(nota) : null;
  stars.replaceChildren();
  stars.removeAttribute('title');
  if(notaFinal!==null){
    const notaExacta=notaFinal.toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1});
    stars.append(estrellasConMitades(notaFinal),el('span','rating-exacta',notaExacta+'/5'));
    stars.title='Media de los cofrades: '+notaExacta+'/5';
    stars.setAttribute('aria-label','Media de los cofrades: '+notaExacta+' de 5');
  }else{
    stars.textContent=estrellas(m.valoracion);
    stars.setAttribute('aria-label',Number(m.valoracion)>0?'Valoración '+String(m.valoracion)+' de 5':'Sin valoración');
  }
  stars.setAttribute('role','img');
}
function resumenCard(m) {
  const card=el('article','meal-card');
  const cover=foto(m,'card-image');
  cover.append(el('span','date-tag',fecha(m.fecha,true)));
  const body=el('div','card-body');
  const meta=el('div','card-meta');
  meta.append(el('span','',esProxima(m) ? '📅 Próxima comida' : 'Un encuentro para recordar'));
  const rating=el('span','card-rating');
  rating.dataset.codigo=m.codigo;
  pintarNotaComida(rating,m);
  meta.append(rating);
  body.append(meta,el('h3','',m.restaurante));
  body.append(el('p','summary',txt(m.comentario)||direccionVisible(m.direccion)||'Otra mesa para recordar.'));
  const link=el('a','card-link','Ver esta comida →');
  link.href='restaurantes.html#'+encodeURIComponent(m.codigo);
  body.append(link);
  card.append(cover,body);
  return card;
}
function renderHome() {
  document.getElementById('home-comidas').textContent=String(comidas.length);
  document.getElementById('home-restaurantes').textContent=
    String(new Set(comidas.map(x=>txt(x.restaurante))).size);
  const destino=document.getElementById('home-reciente');
  if (!comidas.length){mostrarMensaje(destino,'Pronto habrá nuevas comidas para recordar.');return;}
  destino.replaceChildren(...comidas.slice(0,3).map(resumenCard));
}

let galeria=null, indice=0, botonAnterior=null;
let temporizadorFoto=null;
let fotoPreparada=null;
const navegadorIOS=/iPad|iPhone|iPod/i.test(navigator.userAgent)
  || (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
function cancelarPulsacionFoto(){
  clearTimeout(temporizadorFoto);
  temporizadorFoto=null;
}
function cerrarOpcionesFoto(){
  document.getElementById('gallery-photo-options').hidden=true;
}
function actualizarBotonGuardar(){
  const boton=document.getElementById('gallery-menu-save');
  const estado=document.getElementById('gallery-download-status');
  if(!boton||!estado)return;
  boton.textContent=navegadorIOS?'Guardar en Fotos':'Descargar foto';
  if(!fotoPreparada||!fotoPreparada.file&&!fotoPreparada.error){
    boton.disabled=true;
    estado.textContent='Preparando la foto original…';
  }else{
    boton.disabled=false;
    estado.textContent=fotoPreparada.error
      ?'Para guardarla, abre la foto original y mantén pulsada la imagen.'
      :navegadorIOS?'En el menú de compartir elige «Guardar imagen».':'';
  }
}
function nombreFotoDescargada(url,tipo){
  const restaurante=txt(galeria?.restaurante).normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-')
    .replace(/^-+|-+$/g,'').slice(0,45)||'Comida';
  const extensiones={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif'};
  const extension=extensiones[tipo]||(url.split('?')[0].match(/\.(jpe?g|png|webp|heic|heif)$/i)||[])[1]||'jpg';
  return 'A-Mesa-Puesta-'+restaurante+'-foto-'+(indice+1)+'.'+extension.toLowerCase();
}
function prepararFotoActual(url){
  const reserva={url,file:null,error:null};
  fotoPreparada=reserva;
  const control=new AbortController();
  const timer=setTimeout(()=>control.abort(),20000);
  fetch(url,{mode:'cors',signal:control.signal}).then(async respuesta=>{
    if(!respuesta.ok)throw Error('HTTP '+respuesta.status);
    const blob=await respuesta.blob();
    if(!blob.size)throw Error('Archivo vacío');
    const tipo=blob.type.split(';')[0].toLowerCase()||'image/jpeg';
    reserva.file=new File([blob],nombreFotoDescargada(url,tipo),{type:tipo});
  }).catch(error=>{
    console.warn('No se pudo preparar la foto para compartir',error);
    reserva.error=error;
  }).finally(()=>{
    clearTimeout(timer);
    if(fotoPreparada===reserva&&!document.getElementById('gallery-photo-options').hidden){
      actualizarBotonGuardar();
    }
  });
}
function mostrarOpcionesFoto(){
  if(!galeria)return;
  document.getElementById('gallery-photo-options').hidden=false;
  actualizarBotonGuardar();
}
function refrescarGaleria() {
  if(!galeria)return;
  cancelarPulsacionFoto();
  cerrarOpcionesFoto();
  const urls=urlsFotos(galeria),hayFotos=urls.length>0;
  const img=document.getElementById('gallery-image');
  document.getElementById('gallery-title').textContent=galeria.restaurante;
  document.getElementById('gallery-upload').hidden=
    esProxima(galeria)||!comidasFotosHabilitadas.has(galeria.codigo);
  document.getElementById('gallery-stage').classList.toggle('is-empty',!hayFotos);
  document.getElementById('gallery-empty').hidden=hayFotos;
  img.hidden=!hayFotos;
  for(const id of ['gallery-prev','gallery-next'])
    document.getElementById(id).hidden=urls.length<2;
  if(!hayFotos){
    img.removeAttribute('src');
    fotoPreparada=null;
    document.getElementById('gallery-count').textContent='Todavía no hay fotos de esta comida.';
    return;
  }
  indice=Math.max(0,Math.min(indice,urls.length-1));
  const url=urls[indice];
  img.src=url;
  img.alt=galeria.restaurante+' · Foto '+String(indice+1);
  document.getElementById('gallery-count').textContent=
    'Foto '+String(indice+1)+' de '+String(urls.length);
  prepararFotoActual(url);
}
function abrirGaleria(m,boton) {
  if(!fotosDisponibles(m)&&!comidasFotosHabilitadas.has(m.codigo))return;
  galeria=m;indice=0;botonAnterior=boton;
  const estado=document.getElementById('gallery-upload-status');
  estado.hidden=true;estado.textContent='';
  refrescarGaleria();
  document.getElementById('gallery').showModal();
}
function moverFoto(paso) {
  if(!galeria||!fotosDisponibles(galeria))return;
  indice=(indice+paso+urlsFotos(galeria).length)%urlsFotos(galeria).length;
  refrescarGaleria();
}
function abrirFotoOriginal(){
  if(!galeria)return;
  const imagen=document.getElementById('gallery-original-image');
  imagen.src=origenFoto(galeria,indice);
  imagen.alt=galeria.restaurante+' · Foto '+String(indice+1);
  cerrarOpcionesFoto();
  const dialog=document.getElementById('gallery-original');
  if(!dialog.open)dialog.showModal();
}
function guardarFotoGaleria(){
  if(!galeria||!fotoPreparada)return;
  const estado=document.getElementById('gallery-download-status');
  const archivo=fotoPreparada.file;
  if(!archivo){
    if(fotoPreparada.error)abrirFotoOriginal();
    else estado.textContent='Preparando la foto original…';
    return;
  }
  // En iPhone, descargar un blob abre una vista previa JPG: la hoja nativa
  // para compartir un archivo permite seleccionar «Guardar imagen» en Fotos.
  if(navegadorIOS){
    if(typeof navigator.share==='function'&&navigator.canShare?.({files:[archivo]})){
      try{
        // Se llama directamente en el gesto del usuario (sin await antes).
        navigator.share({files:[archivo]}).then(()=>{
          cerrarOpcionesFoto();
        }).catch(error=>{
          if(error?.name==='AbortError')return;
          console.warn('El menú de compartir no está disponible',error);
          abrirFotoOriginal();
        });
      }catch(error){
        console.warn('No se pudo compartir la foto',error);
        abrirFotoOriginal();
      }
    }else abrirFotoOriginal();
    return;
  }
  const temporal=URL.createObjectURL(archivo);
  const enlace=document.createElement('a');
  enlace.href=temporal;
  enlace.download=archivo.name;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(()=>URL.revokeObjectURL(temporal),60000);
  cerrarOpcionesFoto();
}
function prepararGaleria(){
  const dialog=document.getElementById('gallery');
  const original=document.getElementById('gallery-original');
  const imagen=document.getElementById('gallery-image');
  const opciones=document.getElementById('gallery-photo-options');
  document.getElementById('gallery-close').addEventListener('click',()=>dialog.close());
  document.getElementById('gallery-next').addEventListener('click',()=>moverFoto(1));
  document.getElementById('gallery-prev').addEventListener('click',()=>moverFoto(-1));
  document.getElementById('gallery-menu-save').addEventListener('click',guardarFotoGaleria);
  document.getElementById('gallery-original-link').addEventListener('click',abrirFotoOriginal);
  document.getElementById('gallery-menu-cancel').addEventListener('click',cerrarOpcionesFoto);
  document.getElementById('gallery-original-close').addEventListener('click',()=>original.close());
  original.addEventListener('close',()=>document.getElementById('gallery-original-image').removeAttribute('src'));
  const subir=document.getElementById('gallery-upload-button');
  const seleccionar=document.getElementById('gallery-upload-input');
  const progreso=document.getElementById('gallery-upload-status');
  subir.addEventListener('click',()=>seleccionar.click());
  seleccionar.addEventListener('change',async()=>{
    const archivos=Array.from(seleccionar.files||[]);
    seleccionar.value='';
    const comida=galeria;
    if(!archivos.length||!comida||esProxima(comida)||!comidasFotosHabilitadas.has(comida.codigo))return;
    subir.disabled=true;
    progreso.hidden=false;
    progreso.textContent='Preparando las fotografías…';
    try{
      const resultado=await subirFotosCofrade(comida.codigo,archivos,mensaje=>{if(galeria===comida)progreso.textContent=mensaje;});
      if(resultado.guardadas){
        let actualizada=true;
        try{await cargarFotosNuevas();}
        catch(error){actualizada=false;console.warn('Fotos guardadas, pero no se pudo refrescar la galería',error);}
        const tarjeta=document.getElementById(comida.codigo);
        if(tarjeta){
          const abiertos=[...tarjeta.querySelectorAll('details')].map(d=>d.open);
          const nueva=historialCard(comida);
          [...nueva.querySelectorAll('details')].forEach((d,i)=>{d.open=!!abiertos[i];});
          tarjeta.replaceWith(nueva);
          if(galeria===comida)botonAnterior=nueva.querySelector('[data-gallery-open]')||botonAnterior;
        }
        if(galeria===comida){
          if(actualizada)refrescarGaleria();
          progreso.hidden=false;
          progreso.textContent='✓ '+resultado.guardadas+(resultado.guardadas===1?' foto guardada.':' fotos guardadas.')
            +(actualizada?' Ya aparecen en la galería.':' Actualiza la página para verlas.')
            +(resultado.errores.length?' No se pudieron subir: '+resultado.errores.join(' | '):'');
        }
      }else if(galeria===comida){
        progreso.textContent='No se ha subido ninguna foto. '+resultado.errores.join(' | ');
      }
    }catch(error){
      if(galeria===comida)progreso.textContent=error.message||'No se pudieron subir las fotografías.';
    }finally{subir.disabled=false;}
  });
  dialog.addEventListener('close',()=>{
    cancelarPulsacionFoto();
    cerrarOpcionesFoto();
    if(original.open)original.close();
    botonAnterior?.focus();
  });
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  dialog.addEventListener('cancel',e=>{
    if(!opciones.hidden){e.preventDefault();cerrarOpcionesFoto();}
  });
  document.addEventListener('keydown',e=>{
    if(!dialog.open||original.open)return;
    if(!opciones.hidden)return;
    if(e.key==='ArrowLeft')moverFoto(-1);
    if(e.key==='ArrowRight')moverFoto(1);
  });
  let inicio=0,toqueInicial=null;
  const zona=document.getElementById('gallery-stage');
  zona.addEventListener('touchstart',e=>{inicio=e.changedTouches[0].screenX;},{passive:true});
  zona.addEventListener('touchend',e=>{
    if(!opciones.hidden)return;
    const diff=e.changedTouches[0].screenX-inicio;
    if(Math.abs(diff)>55)moverFoto(diff<0?1:-1);
  },{passive:true});
  imagen.addEventListener('touchstart',e=>{
    cancelarPulsacionFoto();
    if(e.touches.length!==1)return;
    toqueInicial={x:e.touches[0].clientX,y:e.touches[0].clientY};
    temporizadorFoto=setTimeout(()=>{temporizadorFoto=null;mostrarOpcionesFoto()},600);
  },{passive:true});
  imagen.addEventListener('touchmove',e=>{
    if(!toqueInicial||!e.touches.length)return;
    const dx=e.touches[0].clientX-toqueInicial.x;
    const dy=e.touches[0].clientY-toqueInicial.y;
    if(Math.hypot(dx,dy)>14)cancelarPulsacionFoto();
  },{passive:true});
  const finalizarToque=()=>{cancelarPulsacionFoto();toqueInicial=null};
  imagen.addEventListener('touchend',finalizarToque,{passive:true});
  imagen.addEventListener('touchcancel',finalizarToque,{passive:true});
  imagen.addEventListener('contextmenu',e=>{e.preventDefault();mostrarOpcionesFoto()});
}
function grupoMenu(label,value){
  if(!txt(value)||txt(value)==='-')return null;
  // Cada plato separado por la barra, punto y coma o salto de línea ocupa
  // su propia línea, sin dividir nombres que contienen comas.
  const platos=txt(value).split(/\s*(?:\/|;|\r?\n)\s*/).map(txt).filter(Boolean);
  if(!platos.length)return null;
  const d=el('section','menu-group');
  d.append(el('h4','',label));
  const lista=el('ul','menu-items');
  for(const plato of platos)lista.append(el('li','',plato));
  d.append(lista);
  return d;
}
function euro(value){
  if(value===null||value===undefined||txt(value)==='') return 'Sin precio registrado';
  const n=Number(value);
  return Number.isFinite(n)
    ? n.toLocaleString('es-ES',{style:'currency',currency:'EUR'})
    : 'Sin precio registrado';
}
function nombres(value){return Array.isArray(value)?value.filter(n=>typeof n==='string'&&n.trim()):[];}
function apartadoPersonas(titulo,list){
  const grupo=el('section','participant-group');
  grupo.append(el('h4','',titulo+' ('+String(list.length)+')'));
  if(!list.length){
    grupo.append(el('p','empty-names','Sin registros'));
    return grupo;
  }
  const ul=el('ul','participant-list');
  for(const persona of list)ul.append(el('li','',persona));
  grupo.append(ul);
  return grupo;
}
function datoEncabezado(label,valor){
  const div=el('div','visit-info-item');
  div.append(el('span','',label),el('strong','',valor));
  return div;
}
function esProxima(m) {
  const valor = txt(m.fecha);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!match) return false;
  const hoy = new Date();
  const fechaHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const fechaComida = new Date(Number(match[1]), Number(match[2])-1, Number(match[3]));
  return fechaComida >= fechaHoy;
}
async function cargarEstadoValoraciones(){
  const res=await fetch(SUPABASE_URL.replace(/\/$/,'')+'/functions/v1/listados-cofradia?consulta=listar_valoraciones_comidas_publicas',{
    method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'x-cofrade-token':localStorage.getItem('amp_cofrade_token')||'','Content-Type':'application/json'},body:'{}',cache:'no-store'
  });
  if(!res.ok)throw Error('HTTP '+res.status);
  const data=await res.json();
  valoracionesDisponibles=new Map((Array.isArray(data)?data:[]).map(v=>[v.codigo,v]));
}
// El acceso «Valorar» desde Mi Pizarra baja al formulario de esa comida.
function valoracionSolicitada(codigo){
  if(new URLSearchParams(location.search).get('valorar')!=='1')return false;
  try{return decodeURIComponent(location.hash.slice(1))===String(codigo);}
  catch{return false;}
}
function valoracionPublica(m){
  const estado=valoracionesDisponibles.get(m.codigo);
  if(!estado)return null;
  const box=el('section','meal-voting');
  // Sin votación abierta, ocultar el contenedor hasta confirmar que hay comentarios.
  if(!estado.abierta&&!(Number(estado.votos)>0))box.style.display='none';
  if(estado.abierta||Number(estado.votos)>0){
    box.append(el('h3','','⭐ Valoración de la comida'));
    if(estado.votos>0){
      box.append(el('p','meal-voting-summary','Nota general: '+Number(estado.media_general).toLocaleString('es-ES')+'/5 · '+estado.votos+' '+(estado.votos===1?'valoración':'valoraciones')));
      const apartados=[
        ['Comida',estado.media_comida],
        ['Servicio',estado.media_servicio],
        ['Local y ambiente',estado.media_ambiente],
        ['Experiencia general',estado.media_general]
      ];
      if(apartados.every(([,media])=>media!==null&&media!==undefined&&Number.isFinite(Number(media)))){
        const desglose=el('details','meal-scores-toggle');
        desglose.append(el('summary','','⭐ Ver puntuaciones'));
        const lista=el('div','meal-scores-list');
        for(const [nombre,media] of apartados){
          const valor=Math.max(0,Math.min(5,Number(media)));
          const fila=el('div','meal-score-item');
          const cabecera=el('div','meal-score-heading');
          cabecera.append(
            el('span','',nombre),
            el('strong','',valor.toLocaleString('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1})+'/5')
          );
          const fondo=el('div','meal-score-track');
          fondo.setAttribute('aria-hidden','true');
          const progreso=el('span','meal-score-fill');
          progreso.style.width=(valor/5*100)+'%';
          fondo.append(progreso);
          fila.append(cabecera,fondo);
          lista.append(fila);
        }
        desglose.append(lista);
        box.append(desglose);
      }
    }
  }
  const tokenComentarios=localStorage.getItem('amp_cofrade_token');
  if(tokenComentarios){
    const comentarios=el('details','meal-comments-toggle');
    const titulo=el('summary','','💬 Ver comentarios de los cofrades');
    comentarios.append(titulo);
    fetch(SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/rpc/comentarios_comida_cofrades',{
      method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({p_token:tokenComentarios,p_codigo:m.codigo}),cache:'no-store'
    }).then(async res=>{if(!res.ok)throw Error('Comentarios no disponibles');return res.json()})
      .then(items=>{
        if(!Array.isArray(items)||!items.length)return;
        titulo.textContent='💬 Ver comentarios ('+items.length+')';
        const lista=el('div','meal-comments-list');
        for(const item of items){
          const entrada=el('div','meal-comment');
          entrada.append(el('strong','',item.autor||'Cofrade'),el('p','',item.texto||''));
          lista.append(entrada);
        }
        comentarios.append(lista);
        box.append(comentarios);
        if(!estado.abierta)box.style.removeProperty('display');
      }).catch(e=>console.warn(e));
  }
  if(!estado.abierta)return box;
  const tokenActual=localStorage.getItem('amp_cofrade_token');
  // Nunca mostrar el botón sin confirmar que ESTE cofrade asistió.
  if(!tokenActual)return box;
  const btn=el('button','meal-vote-button','⭐ Valorar esta comida');
  btn.type='button';
  btn.hidden=true;
  box.append(btn);
  let asistenciaConfirmada=false;
  fetch(SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/rpc/mi_valoracion_comida_sesion',{
    method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({p_token:tokenActual,p_codigo:m.codigo}),cache:'no-store'
  }).then(async res=>{if(!res.ok)throw Error('Estado no disponible');return res.json()})
    .then(data=>{
      if(data.asistio!==true)return;
      asistenciaConfirmada=true;
      if(data.valorada){
        box.append(el('p','meal-voting-note','✓ Ya has valorado esta comida. ¡Gracias por participar!'));
      }else{
        btn.hidden=false;
        // Abrir únicamente después de confirmar asistencia y voto pendiente.
        if(valoracionSolicitada(m.codigo)){
          form.hidden=false;
          requestAnimationFrame(()=>form.scrollIntoView({block:'start',behavior:'smooth'}));
        }
      }
    }).catch(error=>console.warn('No se pudo comprobar la asistencia para valorar',error));
  const form=el('form','meal-vote-form');form.hidden=true;
  for(const [key,label] of [['comida','Comida'],['servicio','Servicio'],['ambiente','Local y ambiente'],['general','Experiencia general']]){
    const field=el('div','meal-rating-field');
    const title=el('span','meal-rating-label',label);field.append(title);
    const row=el('div','meal-rating-row');
    const value=el('input');value.type='hidden';value.name=key;value.value='0';row.append(value);
    const stars=el('span','meal-rating-stars');
    const hint=el('span','meal-rating-hint','Selecciona una puntuación');
    const buttons=[];
    const choose=n=>{value.value=String(n);hint.textContent=n+'/5';buttons.forEach((b,i)=>{b.textContent=i<n?'★':'☆';b.classList.toggle('chosen',i<n);b.setAttribute('aria-pressed',String(i+1===n));});};
    for(let n=1;n<=5;n++){const b=el('button','meal-rating-star','☆');b.type='button';b.setAttribute('aria-label',label+': '+n+' de 5 estrellas');b.setAttribute('aria-pressed','false');b.onclick=()=>choose(n);buttons.push(b);stars.append(b);}
    row.append(stars,hint);field.append(row);form.append(field);
  }
  const comment=el('label','','Comentario (opcional)');const textarea=el('textarea');textarea.name='comentario';textarea.maxLength=1000;textarea.rows=3;comment.append(textarea);form.append(comment);
  const submit=el('button','meal-vote-button','Enviar valoración');submit.type='submit';form.append(submit);
  const msg=el('p','meal-voting-note');msg.setAttribute('role','status');form.append(msg);box.append(form);
  btn.addEventListener('click',()=>{if(!asistenciaConfirmada)return;form.hidden=!form.hidden;});
  form.addEventListener('submit',async ev=>{
    ev.preventDefault();
    if(!asistenciaConfirmada)return;
    submit.disabled=true;msg.textContent='Guardando valoración…';
    try{
      const token=localStorage.getItem('amp_cofrade_token');
      if(!token)throw Error('Identifícate como cofrade para valorar esta comida.');
      const payload={action:'valorar_comida',token,codigo:m.codigo,comida:Number(form.elements.comida.value),servicio:Number(form.elements.servicio.value),ambiente:Number(form.elements.ambiente.value),general:Number(form.elements.general.value),comentario:form.elements.comentario.value};
      if([payload.comida,payload.servicio,payload.ambiente,payload.general].some(v=>!Number.isInteger(v)||v<1||v>5))throw Error('Selecciona las cuatro puntuaciones.');
      const res=await fetch(SUPABASE_URL.replace(/\/$/,'')+'/functions/v1/acceso-cofrade',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await res.json();if(!res.ok||result.error)throw Error(result.error||'No se pudo guardar');
      msg.textContent='¡Valoración registrada! Gracias por participar.';submit.hidden=true;btn.hidden=true;
      await actualizarValoracionesEnPantalla();
    }catch(error){msg.textContent=error.message;}finally{submit.disabled=false;}
  });
  return box;
}
function historialCard(m) {
  const card=el('article','history-card');
  card.id=m.codigo;
  const cover=foto(m,'history-photo');
  const contenido=el('div','history-content');
  const stars=el('div','rating rating-restaurante');
  pintarNotaComida(stars,m);

  const cabecera=el('div','meal-heading');
  const titulos=el('div','meal-heading-titles');
  titulos.append(el('span','history-date',fecha(m.fecha)));
  const clima=bloqueMeteorologia(m);
  if(clima)titulos.append(clima);
  titulos.append(el('h2','',m.restaurante));
  cabecera.append(titulos);
  if(esProxima(m)) {
    card.classList.add('upcoming-meal');
    const etiqueta=el('div','upcoming-meal-badge');
    etiqueta.append(el('strong','','📅 Próxima comida'),el('span','',fecha(m.fecha)));
    cabecera.append(etiqueta);
  }
  contenido.append(cabecera,stars);
  if(txt(m.direccion)) contenido.append(el('p','address',direccionVisible(m.direccion)));

  const organizadores=nombres(m.organizadores);
  const asistentes=nombres(m.asistentes);
  const ausentes=nombres(m.no_asistentes);
  const invitados=nombres(m.invitados);
  const info=el('div','visit-info');
  info.append(datoEncabezado(esProxima(m) ? 'Organizan' : 'Organizaron',organizadores.join(' · ')||'Sin registro'));
  contenido.append(info);

  if(txt(m.comentario)){
    const cita=el('blockquote','visit-quote');
    cita.append(el('p','','“'+m.comentario+'”'));
    if(txt(m.autor_cita))cita.append(el('cite','','— '+m.autor_cita));
    contenido.append(cita);
  }

  const resumenAsistencia=el('div','visit-attendance-summary');
  resumenAsistencia.append(
    el('span','attended-count','✓ Asistieron: '+String(asistentes.length)),
    el('span','absent-count','No asistieron: '+String(ausentes.length)),
    ...(invitados.length?[el('span','guest-count','Invitados: '+String(invitados.length))]:[])
  );
  contenido.append(resumenAsistencia);

  const actions=el('div','history-actions');
  const maps=el('a','','↗ Cómo llegar');
  maps.href=ubicacion(m);
  maps.target='_blank';
  maps.rel='noopener noreferrer';
  actions.append(maps);
  if(esProxima(m)){
    const calendario=el('button','agenda-calendar-button','📅 Añadir a mi calendario');
    calendario.type='button';
    calendario.title='Se guardará como evento de día completo, porque todavía no hay una hora registrada.';
    calendario.addEventListener('click',()=>guardarComidaEnCalendario(m));
    actions.append(calendario);
  }
  const web=linkExterno(m.web);
  if(web){
    const a=el('a','','Sitio web ↗');
    a.href=web;
    a.target='_blank';
    a.rel='noopener noreferrer';
    actions.append(a);
  }
  if(fotosDisponibles(m)||(!esProxima(m)&&comidasFotosHabilitadas.has(m.codigo))){
    const btn=el('button','','▧ Ver fotos');
    btn.type='button';
    btn.dataset.galleryOpen='1';
    btn.addEventListener('click',()=>abrirGaleria(m,btn));
    actions.append(btn);
  }
  const accionesVisibles=actions.querySelectorAll('a,button');
  if(accionesVisibles.length%2===1)accionesVisibles[accionesVisibles.length-1].classList.add('history-action-full');
  contenido.append(actions);
  if(esProxima(m)){
    contenido.append(el('p','agenda-ics-nota','La fecha se guarda como evento de día completo: aún no hay hora registrada.'));
  }

  const detalles=el('details','history-details');
  detalles.append(el('summary','','Ver menú, asistentes y precio'));

  // Primero el menú y sus platos: es el protagonista del encuentro.
  const menu=el('section','meal-menu');
  menu.append(el('h3','','Menú de la comida'));
  for(const [nombre,valor] of [
    ['Entrantes',m.menu_entrantes],['Platos principales',m.menu_principales],
    ['Postres',m.menu_postres],['Bebidas',m.menu_bebidas]
  ]){
    const grupo=grupoMenu(nombre,valor);
    if(grupo)menu.append(grupo);
  }
  detalles.append(menu);

  // Después quién asistió y quién no. No duplicar organizadores.
  const participantes=el('div','participant-sections');
  participantes.append(apartadoPersonas('Asistieron',asistentes));
  if(invitados.length)participantes.append(apartadoPersonas('Invitados',invitados));
  participantes.append(apartadoPersonas('No asistieron',ausentes));
  detalles.append(participantes);

  // El importe histórico queda como dato secundario y final.
  const precio=el('p','meal-total');
  precio.append(
    el('span','','Precio total de la comida'),
    el('span','',euro(m.precio_total))
  );
  detalles.append(precio);
  contenido.append(detalles);
  const votar=valoracionPublica(m);if(votar)contenido.append(votar);
  card.append(cover,contenido);
  return card;
}


// Guardar fecha en el dispositivo: la ficha actual de comidas no incluye hora.
// Nunca se inventa una hora; la cita se exporta como evento de día completo.
function fechaICS(iso){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(txt(iso));
  if(!m)return null;
  const dia=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
  if(dia.getUTCFullYear()!==+m[1]||dia.getUTCMonth()!==+m[2]-1||dia.getUTCDate()!==+m[3])return null;
  const formatear=d=>d.toISOString().slice(0,10).replace(/-/g,'');
  const fin=new Date(dia.getTime()+86400000);
  return {inicio:formatear(dia),fin:formatear(fin)};
}
function escapeICS(texto){
  return txt(texto).replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
}
function guardarComidaEnCalendario(comida){
  const fechas=fechaICS(comida.fecha);
  if(!fechas)return;
  const ficha='https://dtv79.github.io/AMesaPuesta/v2/restaurantes.html#'+encodeURIComponent(comida.codigo);
  const organizadores=nombres(comida.organizadores);
  const descripcion=[organizadores.length?'Organizan: '+organizadores.join(' y '):'',
    'Consulta la ficha para confirmar la hora y los detalles: '+ficha,
    'Evento de día completo: la Cofradía todavía no ha publicado una hora en la ficha.'].filter(Boolean).join('\n');
  const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const uid='comida-'+txt(comida.codigo).replace(/[^a-z0-9-]/gi,'')+'@amesapuesta';
  const campos=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Cofradia A Mesa Puesta//Calendario//ES',
    'CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT',
    'UID:'+uid,'DTSTAMP:'+stamp,
    'DTSTART;VALUE=DATE:'+fechas.inicio,'DTEND;VALUE=DATE:'+fechas.fin,
    'SUMMARY:'+escapeICS('Comida de A Mesa Puesta · '+comida.restaurante),
    'LOCATION:'+escapeICS(comida.direccion||comida.restaurante),
    'DESCRIPTION:'+escapeICS(descripcion),'STATUS:CONFIRMED',
    'END:VEVENT','END:VCALENDAR'
  ];
  const blob=new Blob([campos.join('\r\n')+'\r\n'],{type:'text/calendar;charset=utf-8'});
  const href=URL.createObjectURL(blob);
  const enlace=document.createElement('a');
  enlace.href=href;
  enlace.download='Comida - '+txt(comida.restaurante).replace(/[\\/:*?"<>|]/g,'-').slice(0,55)+' - '+txt(comida.fecha)+'.ics';
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(()=>URL.revokeObjectURL(href),1500);
}

// La agenda y el histórico comparten datos; las comidas futuras no se duplican.
async function renderAgenda(){
  const destino=document.getElementById('agenda-lista');
  if(!destino)return;
  const futuras=comidas.filter(esProxima).sort((a,b)=>String(a.fecha).localeCompare(String(b.fecha)));
  if(futuras.length){
    destino.replaceChildren(...futuras.map(historialCard));
    return;
  }
  try{
    const respuesta=await fetch(SUPABASE_URL.replace(/\/$/,'')+
      '/functions/v1/listados-cofradia?consulta=obtener_proximos_organizadores',{
      method:'POST',
      headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'x-cofrade-token':localStorage.getItem('amp_cofrade_token')||'','Content-Type':'application/json'},
      body:'{}',cache:'no-store'
    });
    if(!respuesta.ok)throw Error('No se pudieron consultar los organizadores.');
    const personas=await respuesta.json();
    if(!Array.isArray(personas)||!personas.length){
      destino.replaceChildren(el('p','agenda-sin-fecha','Todavía no hay una próxima comida anunciada.'));
      return;
    }
    const nombres=personas.map(persona=>txt(persona?.nombre)).filter(Boolean);
    const tarjeta=el('article','agenda-sin-confirmar');
    tarjeta.append(
      el('h3','','📅 Próxima organización'),
      el('p','agenda-nombres',nombres.length?nombres.join(' & '):'Organizadores por confirmar'),
      el('p','agenda-estado-texto','Fecha y restaurante pendientes'),
      el('p','agenda-nota','Podrás añadirla al calendario cuando se publique la fecha.')
    );
    destino.replaceChildren(tarjeta);
  }catch(error){
    console.warn('Agenda: próximos organizadores no disponibles',error);
    destino.replaceChildren(el('p','agenda-sin-fecha','Aún no hay una comida futura publicada. Consulta Mi Pizarra para las próximas novedades.'));
  }
}

async function actualizarValoracionesEnPantalla(){
  const pagina=document.body.dataset.page;
  if(!['home','restaurantes'].includes(pagina)||document.hidden)return;
  try{
    const anterior=JSON.stringify([...valoracionesDisponibles]);
    await cargarEstadoValoraciones();
    if(JSON.stringify([...valoracionesDisponibles])===anterior)return;
    if(pagina==='home'){
      const porCodigo=new Map(comidas.map(m=>[m.codigo,m]));
      for(const rating of document.querySelectorAll('.card-rating[data-codigo]')){
        const comida=porCodigo.get(rating.dataset.codigo);
        if(comida)pintarNotaComida(rating,comida);
      }
      return;
    }
    for(const comida of comidas){
      const actual=document.getElementById(comida.codigo);
      if(!actual)continue;
      const abiertos=[...actual.querySelectorAll('details')].map(n=>n.open);
      const nuevo=historialCard(comida);
      [...nuevo.querySelectorAll('details')].forEach((n,i)=>{n.open=!!abiertos[i]});
      actual.replaceWith(nuevo);
    }
  }catch(e){console.warn('No se pudieron actualizar las valoraciones',e)}
}
async function cargarMeteorologiaEnPantalla(){
  try{
    const res=await fetch(SUPABASE_URL.replace(/\/$/,'')+'/functions/v1/meteorologia-comidas',{
      method:'POST',
      headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'x-cofrade-token':localStorage.getItem('amp_cofrade_token')||'','Content-Type':'application/json'},
      body:'{}',cache:'no-store'
    });
    if(!res.ok)throw Error('Datos meteorológicos no disponibles ('+res.status+')');
    const filas=await res.json();
    if(!Array.isArray(filas))return;
    meteorologiaComidas=new Map(filas.filter(f=>f?.codigo).map(f=>[f.codigo,f]));
    for(const m of comidas){
      const tarjeta=document.getElementById(m.codigo);
      const titulos=tarjeta?.querySelector('.meal-heading-titles');
      if(!titulos)continue;
      const anterior=titulos.querySelector('.meal-historical-weather');
      const nuevo=bloqueMeteorologia(m);
      if(anterior){
        if(nuevo)anterior.replaceWith(nuevo);
        else anterior.remove();
      }else if(nuevo){
        titulos.querySelector('.history-date')?.after(nuevo);
      }
    }
  }catch(error){console.warn('Meteorología histórica no disponible:',error);}
}
async function cargarFotosNuevas(){
  const res=await fetch(SUPABASE_URL.replace(/\/$/,'')+'/functions/v1/listados-cofradia?consulta=listar_fotos_comidas_publicas_v2',{
    method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'x-cofrade-token':localStorage.getItem('amp_cofrade_token')||'','Content-Type':'application/json'},body:'{}',cache:'no-store'
  });
  if(!res.ok)throw Error('No se pudo actualizar la galería ('+res.status+')');
  const rows=await res.json();
  const porCodigo=new Map(rows.map(r=>[r.codigo,r.fotos]));
  for(const m of comidas)m.fotos_nuevas=porCodigo.get(m.codigo)||[];
}
function iniciarRestaurantes(){
  prepararGaleria();
  void renderAgenda();
  const historicas=comidas.filter(m=>!esProxima(m));
  const buscar=document.getElementById('buscar'),anio=document.getElementById('anio'),
        limpiar=document.getElementById('limpiar'),contenedor=document.getElementById('historial'),
        contador=document.getElementById('resultado-contador');
  const years=[...new Set(historicas.map(m=>String(m.fecha).slice(0,4)))].sort().reverse();
  for(const year of years){const option=el('option','',year);option.value=year;anio.append(option);}
  function pintar(){
    const q=txt(buscar.value).toLocaleLowerCase('es'),y=anio.value;
    const filtered=historicas.filter(m=>{
      const contenido=[m.restaurante,m.direccion,m.fecha,m.comentario].map(txt).join(' ').toLocaleLowerCase('es');
      return (!q||contenido.includes(q))&&(!y||String(m.fecha).startsWith(y));
    });
    contador.textContent=String(filtered.length)+(filtered.length===1?' comida':' comidas');
    if(!filtered.length){mostrarMensaje(contenedor,(!q&&!y)?'Todavía no hay comidas celebradas en el histórico.':'No hay resultados para estos filtros.');return;}
    contenedor.replaceChildren(...filtered.map(historialCard));
  }
  buscar.addEventListener('input',pintar);
  anio.addEventListener('change',pintar);
  limpiar.addEventListener('click',()=>{buscar.value='';anio.value='';pintar();buscar.focus();});
  pintar();
  void cargarMeteorologiaEnPantalla();
  setInterval(actualizarValoracionesEnPantalla,15000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)actualizarValoracionesEnPantalla()});
  // Las comidas nuevas usan códigos WEB-... además de los históricos RES-0000.
  // Solo navegar a una comida presente en el historial ya cargado.
  let codigo="";
  try{codigo=decodeURIComponent(location.hash.slice(1))}catch(_){}
  if(codigo && comidas.some(comida=>comida.codigo===codigo)){
    const tarjeta=document.getElementById(codigo);
    if(tarjeta){
      if(valoracionSolicitada(codigo)){
        const destino=tarjeta.querySelector(".meal-voting")||tarjeta;
        requestAnimationFrame(()=>destino.scrollIntoView({block:"start"}));
      }else if(new URLSearchParams(location.search).get("puntuaciones")==="1"){
        const desglose=tarjeta.querySelector(".meal-scores-toggle");
        if(desglose)desglose.open=true;
        const destino=tarjeta.querySelector(".meal-voting")||tarjeta;
        requestAnimationFrame(()=>destino.scrollIntoView({block:"center"}));
      }else{
        requestAnimationFrame(()=>tarjeta.scrollIntoView({block:"start"}));
      }
    }
  }
}
async function iniciar() {
  try {
    comidas=await consultarHistorial();
    try {
      await Promise.all([
        cargarFotosNuevas().catch(error=>console.warn('Fotografías nuevas no disponibles',error)),
        document.body.dataset.page==='restaurantes'
          ?comidasConFotosHabilitadas().then(codigos=>{comidasFotosHabilitadas=codigos;})
            .catch(error=>console.warn('No se pudieron comprobar los permisos para subir fotos',error))
          :Promise.resolve()
      ]);
    }catch(e){console.warn('Fotografías nuevas no disponibles; se mantiene el histórico',e);}
    if(['home','restaurantes'].includes(document.body.dataset.page)){try{await cargarEstadoValoraciones()}catch(e){console.warn('Valoraciones no disponibles',e);}}
    if(document.body.dataset.page==='home'){
      renderHome();
      setInterval(actualizarValoracionesEnPantalla,15000);
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)actualizarValoracionesEnPantalla()});
    }
    else if(document.body.dataset.page==='restaurantes')iniciarRestaurantes();
  }catch(error){
    console.error('Historial no disponible:',error);
    const box=document.getElementById(document.body.dataset.page==='home'?'home-reciente':'historial');
    if(box)mostrarMensaje(box,'No se pudo cargar el historial. Prueba de nuevo en unos momentos.',true);
    const counter=document.getElementById('resultado-contador');
    if(counter)counter.textContent='Sin conexión';
  }
}
iniciar();
