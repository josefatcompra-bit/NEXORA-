const allowedServices = {
  website: 'página web básica',
  catalog: 'catálogo digital',
  menu: 'menú digital',
  logo: 'propuesta creativa de logotipo',
  advertising: 'publicidad para redes sociales'
};

export default async (request) => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Método no permitido.' }, { status: 405 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: 'Falta configurar GEMINI_API_KEY en las variables de Netlify.' }, { status: 500 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'La solicitud no contiene JSON válido.' }, { status: 400 });
  }

  const service = String(body?.service || '');
  const business = String(body?.business || '').trim().slice(0, 100);
  const details = String(body?.details || '').trim().slice(0, 5000);
  if (!allowedServices[service] || !business || !details) {
    return Response.json({ error: 'Selecciona un servicio y completa el nombre y la descripción del negocio.' }, { status: 400 });
  }

  const prompt = `Actúa como especialista profesional de NEXORA en servicios digitales. Responde en español claro, con estructura, títulos y contenido listo para revisar. No inventes datos que el cliente no proporcionó; marca como [PENDIENTE] cualquier dato faltante. No afirmes que publicaste, registraste o entregaste archivos.\n\nServicio solicitado: ${allowedServices[service]}\nNombre del negocio: ${business}\nInformación del cliente: ${details}\n\nPrepara una propuesta útil y concreta para este servicio.\n- Para página web: propone mapa de secciones, textos principales, llamadas a la acción y contenido de cada sección.\n- Para catálogo: organiza categorías y crea fichas de producto con los datos disponibles; no inventes precios ni existencias.\n- Para menú: organiza categorías y platillos; no inventes precios, ingredientes ni alérgenos.\n- Para logotipo: entrega concepto creativo, descripción visual, paleta de colores con códigos HEX y tipografías sugeridas; aclara que es un brief, no un archivo de imagen.\n- Para publicidad: entrega 3 conceptos de publicación, texto principal, titular, llamada a la acción y sugerencia visual; aclara que son propuestas y no imágenes finales.\n\nFinaliza con una lista breve de datos que faltaría confirmar antes de producir la entrega final.`;

  try {
    const geminiResponse = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.65, maxOutputTokens: 3500 }
      })
    });

    const data = await geminiResponse.json().catch(() => ({}));
    if (!geminiResponse.ok) {
      const message = data?.error?.message || 'Google Gemini no pudo procesar la solicitud.';
      const status = geminiResponse.status === 429 ? 429 : 502;
      return Response.json({ error: message }, { status });
    }

    const text = (data?.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('\n').trim();
    if (!text) {
      return Response.json({ error: 'Gemini no devolvió texto. Inténtalo de nuevo.' }, { status: 502 });
    }
    return Response.json({ text });
  } catch {
    return Response.json({ error: 'No se pudo conectar con Gemini. Comprueba la conexión e inténtalo de nuevo.' }, { status: 502 });
  }
};
