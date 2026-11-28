const headers = { 'Content-Type': 'application/json' };
const services = {
  'Página web básica': 'página web básica', 'Diseño de logotipo': 'diseño de logotipo',
  'Menú digital': 'menú digital', 'Catálogo digital': 'catálogo digital',
  'Publicidad digital (1 diseño)': 'un diseño publicitario',
  'Paquete de redes sociales (5 diseños)': 'paquete de cinco diseños para redes sociales',
  'Paquete de redes sociales (5 diseños)': 'paquete de cinco diseños para redes sociales',
  website: 'página web básica', catalog: 'catálogo digital', menu: 'menú digital', logo: 'diseño de logotipo', advertising: 'publicidad para redes sociales'
};
const reply = (body, status=200) => new Response(JSON.stringify(body), { status, headers });
async function db(path, options={}) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en Netlify.');
  const r = await fetch(`${url}/rest/v1/${path}`, { ...options, headers: { apikey:key, Authorization:`Bearer ${key}`, 'Content-Type':'application/json', ...(options.headers||{}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(t || `Error de base de datos (${r.status}).`);
  return t ? JSON.parse(t) : null;
}
export default async request => {
  if (request.method !== 'POST') return reply({error:'Método no permitido.'},405);
  try {
    const body = await request.json();
    const code = String(body.orderCode||'').trim().toUpperCase();
    const contact = String(body.contact||'').trim();
    const action = body.action === 'history' ? 'history' : 'send';
    const message = String(body.message||'').trim().slice(0,4000);
    if (!code || !contact) return reply({error:'Escribe el código y el contacto registrado.'},400);
    const orders = await db(`orders?select=id,order_code,customer_name,customer_contact,service,status&order_code=eq.${encodeURIComponent(code)}&limit=1`);
    const order = orders?.[0];
    if (!order || String(order.customer_contact||'').trim().toLowerCase() !== contact.toLowerCase()) return reply({error:'No encontramos el pedido con esos datos.'},404);
    const chatStatuses = ['paid','in_progress','final_review','completed'];
    if (!chatStatuses.includes(order.status)) return reply({error: order.status === 'rejected' ? 'Este pedido requiere atención. Contacta a NEXORA.' : 'El chat se habilitará cuando NEXORA confirme tu pago.'},403);
    if (action === 'history') {
      const rows = await db(`nexora_chat_messages?select=role,content,created_at&order_code=eq.${encodeURIComponent(code)}&order=created_at.asc&limit=100`);
      return reply({messages:rows||[],service:order.service,status:order.status});
    }
    if (!message) return reply({error:'Escribe tu mensaje.'},400);
    await db('nexora_chat_messages', {method:'POST', headers:{Prefer:'return=minimal'}, body:JSON.stringify({order_code:code,role:'user',content:message})});
    const history = await db(`nexora_chat_messages?select=role,content&order_code=eq.${encodeURIComponent(code)}&order=created_at.asc&limit=30`);
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return reply({error:'El chat guardó tu mensaje, pero falta GEMINI_API_KEY en Netlify.'},500);
    const prompt = `Eres la asistente de producción de NEXORA. Atiendes exclusivamente el pedido ${code}, servicio contratado: ${services[order.service]||order.service}. Cliente: ${order.customer_name}. Tu trabajo es hacer preguntas para recopilar requisitos, redactar y organizar el contenido y ayudar con revisiones que permanezcan dentro de ese servicio pagado. No ofrezcas ni realices servicios adicionales, no cambies el alcance, no inventes datos, precios, productos ni información. Si solicitan algo fuera del servicio, explica amablemente que no está incluido. Haz una pregunta concreta a la vez cuando falten datos. No afirmes que generaste/entregaste archivos ni que el pedido está terminado. Responde en español claro y breve. Conversación:\n${history.map(x=>(x.role==='assistant'?'NEXORA IA':'Cliente')+': '+x.content).join('\n')}`;
    const gr = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:.45,maxOutputTokens:1200}})});
    const gd = await gr.json().catch(()=>({}));
    if (!gr.ok) return reply({error:gd?.error?.message||'Gemini no pudo responder. Inténtalo más tarde.'},502);
    const answer=(gd?.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('\n').trim();
    if (!answer) return reply({error:'Gemini no devolvió respuesta.'},502);
    await db('nexora_chat_messages',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({order_code:code,role:'assistant',content:answer})});
    return reply({answer});
  } catch (e) { return reply({error:e.message||'Error interno al procesar el chat.'},500); }
};
