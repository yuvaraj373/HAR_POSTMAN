# HAR to Postman

A privacy-first browser tool that converts HAR exports into a Postman Collection v2.1 JSON file.

## Features

- Converts browser HAR exports into Postman Collection v2.1 JSON.
- Processes `.har` and JSON HAR files entirely in the browser.
- Supports drag-and-drop and file selection.
- Filters requests by search text, host, and API likelihood.
- Allows individual requests to be selected for export.
- Converts HTTP methods, URLs, headers, cookies, query parameters, and request bodies.
- Adds captured responses as Postman examples.
- Converts Bearer authorization into Postman's bearer authentication.
- Masks common credentials and supports optional missing-token variables.
- Produces a standalone offline HTML build.
- Includes automated tests for parsing and collection conversion.

## How it works

1. Select or drag a `.har` or `.json` HAR file into the browser.
2. The converter reads the file locally and extracts valid HTTP and HTTPS requests.
3. Search, host, and API filters determine which captured requests are displayed.
4. Select the requests you want and choose **Download collection**.
5. Import the generated `.postman_collection.json` file into Postman.

All processing happens on the user's device. The converter does not upload the HAR, send captured requests, or send collection data to a server.

## How it behaves

- Request methods, URLs, query parameters, headers, cookies, request bodies, and captured HTTP responses are converted when available.
- The **API requests only** option filters out likely assets and `OPTIONS` requests.
- The **Save responses** option adds captured HTTP responses as Postman examples.
- The **Mask credentials** option replaces common tokens, passwords, secrets, cookies, and sensitive JSON fields with empty Postman collection variables. Credential masking is enabled by default.
- Bearer authorization is converted to Postman's bearer authentication type.
- Missing or redacted authorization values can optionally use `har_missing_bearer` for a selected origin.
- File uploads and unavailable or binary body data are represented with review guidance; attachment files are not stored inside the collection.
- URL credentials are removed and require authentication to be configured again in Postman.
- Only matching, checked requests are exported.
- The standalone version can be downloaded and used offline.

## Project structure

- `index.html` — maintainable application markup
- `styles.css` — application styles
- `src/har.js` — HAR parsing and Postman collection conversion
- `src/app.js` — browser UI state and workflow handling
- `scripts/build.mjs` — builds the standalone `har-to-postman.html` file
- `tests/har.test.js` — Node tests for conversion behavior
- `dist/har-to-postman.html` — generated distribution copy
- `har-to-postman.html` — generated standalone copy

## Run locally

```sh
npm run serve
```

Open `http://localhost:3000`, or use the address printed by the static server.

## Test and build

```sh
npm test
npm run build
npm run check
```

The build produces `har-to-postman.html` and `dist/har-to-postman.html`, with the styles and scripts embedded for offline use.

## Security

Review every exported collection before sharing or syncing it. A sanitized HAR may omit authorization, and masking may not detect every secret or custom credential format. Never export or share a HAR containing sensitive data unless you trust the destination.
