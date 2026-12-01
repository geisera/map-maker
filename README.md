# Map Maker Atelier

A local fantasy map studio prototype. Turn a hand-drawn sketch into styled terrain, edit place names and landmarks as independent vector layers, and review a flattened proof before locking the design.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use **Load sample sketch** to try the editor without uploading a file.

## Features

- PNG, JPG, and WebP sketch upload with browser-based terrain styling.
- Tolkien Ink, Aged Nautical Parchment, and Vibrant Watercolor treatments.
- Draggable, editable place labels and map landmarks on a separate vector layer.
- Conversational edits through `POST /api/map-edit`; deterministic local parsing works without API keys.
- Watermark-free PNG proof and JSON scene-graph downloads, print-format estimates, and proof approval lock.

To use OpenAI for natural-language parsing instead of the local command parser, add `OPENAI_API_KEY` to `.env.local`. That sends the edit prompt to OpenAI from the server route. Uploading a sketch or choosing a style creates a free browser preview. **Illustrate sketch** sends one resized sketch to the OpenAI Images edit endpoint, using the same server key. Set OPENAI_IMAGE_MODEL to override gpt-image-2. The PNG proof uses the resulting image dimensions. Names drawn by the model are raster artwork; labels added in the studio remain editable.

No authentication, hosted storage, checkout, or print fulfillment is connected in this prototype. See [AGENTS.md](./AGENTS.md) for the layer architecture and scene-graph schema.
