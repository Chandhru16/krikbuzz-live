const blockedPattern = /(\b(?:kill yourself|racial slur|go die|threaten(?:ing)? to kill)\b)/i;

async function gemini(prompt, maxOutputTokens = 120) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.15, maxOutputTokens }
      }),
      signal: AbortSignal.timeout(6500)
    }
  );
  if (!response.ok) return null;
  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim() || null;
}

export async function moderateChat(text) {
  if (blockedPattern.test(text)) return false;
  try {
    const result = await gemini(`You are a cricket fan community safety classifier. Decide whether this message contains targeted harassment, hate, threats, sexual exploitation, or explicit abusive slurs. Ordinary sports banter and criticism are allowed. Return only JSON: {"allow":true} or {"allow":false}. Message: ${JSON.stringify(text)}`, 30);
    if (result) {
      const match = result.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.allow === 'boolean') return parsed.allow;
      }
    }
  } catch {}
  return true;
}

export async function phraseGroundedAnswer(question, facts, fallback) {
  try {
    const result = await gemini(`Answer the fan's question using ONLY the supplied match facts. Never infer missing players, events, or statistics. If the facts do not answer it, say: "I can only answer questions supported by the match feed right now." Keep it to 1-3 sentences.\nQuestion: ${question}\nFacts: ${JSON.stringify(facts)}`, 110);
    return result || fallback;
  } catch {
    return fallback;
  }
}
