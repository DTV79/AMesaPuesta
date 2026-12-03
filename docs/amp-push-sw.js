/* Servicio mínimo de avisos de la Cofradía. No intercepta ni almacena páginas. */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));

const URL_ORGANIZACION=new URL("v2/organizar-comida.html#anotaciones",self.registration.scope).href;
const URL_PIZARRA=new URL("v2/index.html",self.registration.scope).href;
const ICONO=new URL("apple-touch-icon.png",self.registration.scope).href;

self.addEventListener("push",event=>{
  let datos={};
  try{datos=event.data?.json()||{}}catch{}
  const tipo=(typeof datos.body==="string"&&datos.body.includes("tarea"))?"tarea":"anotación";
  const prueba=datos.tag==="amp-prueba";
  const titulo="Cofradía A Mesa Puesta";
  const texto=prueba?"¡Las notificaciones de A Mesa Puesta funcionan! Este es un aviso de prueba enviado desde Administración.":tipo==="tarea"
    ?"Tienes una nueva tarea de organización. Entra en la Cofradía para verla."
    :"Tienes una nueva anotación de organización. Entra en la Cofradía para verla.";
  event.waitUntil(self.registration.showNotification(titulo,{
    body:texto,
    icon:ICONO,
    badge:ICONO,
    tag:prueba?"amp-prueba":"amp-organizacion",
    renotify:true,
    data:{url:prueba?URL_PIZARRA:URL_ORGANIZACION},
    lang:"es",
  }));
});

self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const destino=event.notification.data?.url===URL_PIZARRA?URL_PIZARRA:URL_ORGANIZACION;
    const ventanas=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const existente=ventanas.find(v=>{
      try{return new URL(v.url).pathname.startsWith(new URL("v2/",self.registration.scope).pathname)}catch{return false}
    });
    if(existente){
      try{await existente.navigate(destino);return await existente.focus()}catch{}
    }
    return await self.clients.openWindow(destino);
  })());
});
