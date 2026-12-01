# Map Maker Atelier

Upload a PNG, JPEG or WebP sketch up to 12 MB. Rotate the photo and trim its edges, choose a map style, and add optional illustration directions. Select **Illustrate sketch** to send the prepared image and directions to OpenAI. Compare the prepared sketch with the finished illustration and download the map as a JPEG.

Run `npm ci` and `npm run dev` to open the studio locally. Set `OPENAI_API_KEY` in the server environment to enable illustration. The default image model is `gpt-image-2`. Use `OPENAI_IMAGE_MODEL` to override it. Uploading, rotating, cropping, and changing settings happen in the browser. Only an explicit illustration request starts image generation.
