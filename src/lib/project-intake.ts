export async function moderate(key: string, jpeg: string, directions: string) {
  const response = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/moderations`, {
    method: "POST", signal: AbortSignal.timeout(12000),
    headers: {Authorization: `Bearer ${key}`, "Content-Type": "application/json"},
    body: JSON.stringify({model:"omni-moderation-latest", input:[
      {type:"image_url",image_url:{url:`data:image/jpeg;base64,${jpeg}`}},
      ...(directions ? [{type:"text",text:directions}] : [])
    ]}),
  });
  if (!response.ok) throw new Error("Moderation unavailable");
  const results = (await response.json()).results;
  return Array.isArray(results) && results.length > 0 && results.every(r => r?.flagged === false);
}
