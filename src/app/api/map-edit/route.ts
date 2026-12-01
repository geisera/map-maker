import { NextResponse } from "next/server";
import type { LabelKind, MapEditCommand, MapStyle } from "@/types/map";

const styleNames: Record<string, MapStyle> = {
  "loremaster ink": "loremaster-ink",
  "aged nautical parchment": "nautical-parchment",
  "nautical parchment": "nautical-parchment",
  "vibrant watercolor": "vibrant-watercolor",
};

const styleLabels: Record<MapStyle, string> = {
  "loremaster-ink": "Loremaster's Ink",
  "nautical-parchment": "Aged Nautical Parchment",
  "vibrant-watercolor": "Vibrant Watercolor",
};

function stripQuotes(value: string): string {
  return value.trim().replace(/^["'“”]+|["'“”]+$/g, "");
}

function parseLocalCommand(prompt: string): MapEditCommand {
  const text = prompt.trim();
  const styleMatch = Object.entries(styleNames).find(([name]) =>
    text.toLowerCase().includes(name),
  );
  if (styleMatch) {
    return { action: "set_style", style: styleMatch[1] };
  }

  const renameMatch = text.match(
    /(?:rename|rename the place|change the name of)\s+(.+?)\s+(?:to|as)\s+(.+)/i,
  );
  if (renameMatch) {
    return {
      action: "rename",
      from: stripQuotes(renameMatch[1]),
      to: stripQuotes(renameMatch[2]),
    };
  }

  const addMatch = text.match(
    /(?:add|place|create)\s+(?:a\s+|an\s+)?(capital|town|city|region|water|sea|river)\b.*?(?:called|named)\s+(.+?)(?:\s+in\s+(?:the\s+)?(north|northern|south|southern|east|eastern|west|western|center|centre))?$/i,
  );
  if (addMatch) {
    const kinds: Record<string, LabelKind> = {
      capital: "capital",
      town: "town",
      city: "town",
      region: "region",
      water: "water",
      sea: "water",
      river: "water",
    };
    return {
      action: "add",
      kind: kinds[addMatch[1].toLowerCase()],
      text: stripQuotes(addMatch[2]),
      ...(addMatch[3] ? { direction: addMatch[3].toLowerCase() } : {}),
    };
  }

  if (/region labels?.*(larger|bigger|increase)|make.*region.*larger/i.test(text)) {
    return { action: "region_size", size: 25 };
  }
  if (/region labels?.*(smaller|reduce)|make.*region.*smaller/i.test(text)) {
    return { action: "region_size", size: 16 };
  }

  return { action: "help" };
}

function isCommand(value: unknown): value is MapEditCommand {
  if (!value || typeof value !== "object" || !("action" in value)) return false;
  const command = value as Record<string, unknown>;
  if (command.action === "rename") {
    return typeof command.from === "string" && typeof command.to === "string";
  }
  if (command.action === "add") {
    return (
      ["capital", "town", "region", "water"].includes(String(command.kind)) &&
      typeof command.text === "string"
    );
  }
  if (command.action === "region_size") {
    return typeof command.size === "number" && command.size >= 12 && command.size <= 36;
  }
  if (command.action === "set_style") {
    return ["loremaster-ink", "nautical-parchment", "vibrant-watercolor"].includes(
      String(command.style),
    );
  }
  return command.action === "help";
}

async function parseWithOpenAI(prompt: string): Promise<MapEditCommand> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return parseLocalCommand(prompt);

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Translate the user's map-edit request into exactly one JSON command. Allowed commands: {action:'rename',from:string,to:string}; {action:'add',kind:'capital'|'town'|'region'|'water',text:string,direction?:'north'|'south'|'east'|'west'|'center'}; {action:'region_size',size:number}; {action:'set_style',style:'loremaster-ink'|'nautical-parchment'|'vibrant-watercolor'}; {action:'help'}. Style names: Loremaster's Ink, Aged Nautical Parchment, Vibrant Watercolor. For anything else use help. No prose.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`OpenAI returned HTTP ${response.status}.`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned an empty map-edit command.");
  const parsed: unknown = JSON.parse(content);
  if (!isCommand(parsed)) throw new Error("OpenAI returned an unsupported map-edit command.");
  return parsed;
}

function formatMessage(command: MapEditCommand): string {
  switch (command.action) {
    case "rename":
      return `Renamed ${command.from} to ${command.to}.`;
    case "add":
      return `Added ${command.kind} “${command.text}”${command.direction ? ` in the ${command.direction}` : ""}.`;
    case "region_size":
      return `Updated region label size to ${command.size}px.`;
    case "set_style":
      return `Switched the map to ${styleLabels[command.style]}.`;
    case "help":
      return "Try “Rename Oakhaven to Grimwatch”, “Add a capital called Ironhold in the north”, “Make all region labels larger”, or “Switch style to Aged Nautical Parchment”.";
  }
}

export async function POST(request: Request) {
  let prompt: unknown;
  try {
    ({ prompt } = (await request.json()) as { prompt?: unknown });
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (typeof prompt !== "string" || !prompt.trim()) {
    return NextResponse.json({ error: "Enter a map-edit instruction." }, { status: 400 });
  }

  try {
    const command = await parseWithOpenAI(prompt);
    return NextResponse.json({
      command,
      message: formatMessage(command),
      provider: process.env.OPENAI_API_KEY ? "openai" : "local",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Map edit could not be parsed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
