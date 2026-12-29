// Inloggning utan att skicka lösenordet.
// Webbläsaren räknar fram ett bevis som bara gäller några minuter, för en viss mottagare.
// n8n räknar fram samma bevis och jämför. Lösenordet lämnar aldrig sidan.
//
//   nyckel = hex(SHA-256(lösenord))
//   bevis  = "uno1." + ts + "." + hex(HMAC-SHA-256(nyckel, "uno1|" + mottagare + "|" + ts))
//
// ts är millisekunder sedan 1970. Mottagare är webhookens namn, eller "chat:" + sessionId.
(function () {
  const enc = new TextEncoder();
  const hex = buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');

  async function keyFromPassword(pw) {
    return hex(await crypto.subtle.digest('SHA-256', enc.encode(pw)));
  }

  async function proof(key, audience) {
    const ts = Date.now();
    const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return `uno1.${ts}.${hex(await crypto.subtle.sign('HMAC', k, enc.encode(`uno1|${audience}|${ts}`)))}`;
  }

  // Ett meddelande som ser ut som ett lösenord: ett enda långt "ord" som inte är en länk.
  function looksLikePassword(text) {
    const t = text.trim();
    return t.length >= 20 && t.length <= 200 && !/\s/.test(t) && !/^(https?:|www\.)/i.test(t);
  }

  // Byter ut ett lösenord i chattens anrop mot ett bevis. Allt annat går igenom orört.
  async function protectChatBody(body) {
    if (typeof body !== 'string') return body;
    let data;
    try { data = JSON.parse(body); } catch (e) { return body; }
    if (!data || typeof data.chatInput !== 'string' || !data.sessionId || !looksLikePassword(data.chatInput)) return body;
    data.chatInput = await proof(await keyFromPassword(data.chatInput.trim()), 'chat:' + data.sessionId);
    return JSON.stringify(data);
  }

  // Skickar med Supabase-inloggningens kortlivade token, så att n8n vet vem som frågar.
  // Används för att räkna frågor per konto. Utan inloggning skickas inget extra.
  async function addLogin(body, client) {
    let token = null;
    try {
      const { data } = await client.auth.getSession();
      token = data && data.session && data.session.access_token;
    } catch (e) { console.error(e); }
    if (!token) return body;
    if (body instanceof FormData) { body.set('unoToken', token); return body; }
    if (typeof body !== 'string') return body;
    let parsed;
    try { parsed = JSON.parse(body); } catch (e) { return body; }
    if (!parsed || typeof parsed !== 'object') return body;
    parsed.unoToken = token;
    return JSON.stringify(parsed);
  }

  window.UnoAuth = { keyFromPassword, proof, protectChatBody, addLogin };
})();
