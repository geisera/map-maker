export async function moderate(key: string, jpeg: string, directions: string) {
  const response = await fetch("https://api.openai.com/v1/moderations", {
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

export async function recordRights(style: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Project database unavailable");
  const id = crypto.randomUUID();
  const response = await fetch(new URL("/rest/v1/map_projects", url), {
    method:"POST", headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json"},
    body:JSON.stringify({id,style,rights_version:1})
  });
  if (!response.ok) throw new Error("Rights record unavailable");
  return id;
}
