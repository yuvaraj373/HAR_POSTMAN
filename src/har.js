(function (globalScope) {
  'use strict';

  const IGNORED_HEADERS = /^(host|connection|content-length|transfer-encoding|keep-alive|accept-encoding|proxy-connection|referer|sec-.+|:.*)$/i;
  const CREDENTIAL_NAME = /(?:token|password|passwd|passphrase|secret|apikey|accesskey|authkey|authorization|sessionid|signature|cookie|csrf|xsrf|privatekey|credential|jwt|otp|bearer|auth)$/i;

  function asArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function asString(value) {
    return typeof value === 'string' ? value : value == null ? '' : String(value);
  }

  function toHeaders(raw) {
    if (Array.isArray(raw)) {
      return raw.flatMap((header) => {
        const name = typeof header?.name === 'string' ? header.name : header?.key;
        return typeof name === 'string' ? [{ name: name.trim(), value: asString(header.value) }] : [];
      });
    }
    if (!raw || typeof raw !== 'object') return [];
    return Object.entries(raw).flatMap(([name, value]) =>
      (Array.isArray(value) ? value : [value]).map((item) => ({ name: name.trim(), value: asString(item) }))
    );
  }

  function headerValue(headers, name) {
    const match = headers.find((header) => header.name.toLowerCase() === name.toLowerCase());
    return match ? match.value : '';
  }

  function isCredential(name) {
    const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return CREDENTIAL_NAME.test(normalized) || /^(pwd|pass|pin|key|session|sid|sig|codeverifier|xcsrf|xauth)$/.test(normalized);
  }

  function likelyApi(entry, url, method) {
    const resourceType = asString(entry._resourceType || entry.request?._resourceType).toLowerCase();
    if (method === 'OPTIONS' || resourceType === 'preflight') return false;
    if (['xhr', 'fetch', 'xmlhttprequest', 'eventsource'].includes(resourceType)) return true;
    if (['script', 'stylesheet', 'image', 'font', 'media', 'websocket', 'manifest'].includes(resourceType)) return false;
    if (!['GET', 'HEAD'].includes(method)) return true;
    if (/json|xml|event-stream|graphql/i.test(asString(entry.response?.content?.mimeType))) return true;
    if (resourceType === 'document') return false;
    if (/\.(?:js|mjs|css|map|html?|svg|png|jpe?g|gif|ico|woff2?|ttf|mp[34]|webm)(?:$|\/)/i.test(url.pathname)) return false;
    return /\/(?:api|graphql|rest|v\d+)(?:\/|$)/i.test(url.pathname);
  }

  function authorization(headers) {
    const entries = headers.filter((header) => /^authorization$/i.test(header.name));
    const usable = entries.filter((header) => {
      const value = header.value.trim();
      return value && !/^(?:bearer|basic|token|\*+|\[?redacted\]?|<redacted>|\[?masked\]?|null|undefined)$/i.test(value);
    });
    if (!usable.length) return entries.length ? 'Redacted' : 'Missing';
    if (usable.length === 1 && /^Bearer[\t ]+\S+$/i.test(usable[0].value.trim())) return 'Bearer';
    return 'Header';
  }

  function readResponse(entry) {
    const response = entry.response;
    if (!response) return null;
    const status = Number(response.status);
    if (!Number.isInteger(status) || status < 100 || status > 599) return null;
    const headers = toHeaders(response.headers);
    const content = response.content || {};
    const mime = headerValue(headers, 'content-type') || asString(content.mimeType);
    const noBody = entry.request?.method?.toUpperCase() === 'HEAD' || [204, 205, 304].includes(status) || status < 200;
    const text = typeof content.text === 'string' ? content.text : null;
    return {
      status,
      statusText: asString(response.statusText).trim(),
      headers,
      mime,
      body: noBody ? '' : text,
      base64: /^base64$/i.test(asString(content.encoding)),
      cookies: asArray(response.cookies),
      time: Number.isFinite(entry.time) ? entry.time : null
    };
  }

  function readHar(data) {
    const entries = data?.log?.entries;
    if (!Array.isArray(entries)) throw new Error('This file has no HAR request list.');
    if (!entries.length) throw new Error('The HAR is empty.');

    const rows = [];
    for (const entry of entries) {
      const request = entry?.request;
      if (!request || typeof request.url !== 'string' || !/^https?:\/\//i.test(request.url)) continue;
      const method = asString(request.method).trim().toUpperCase();
      if (!method) continue;

      let url;
      try { url = new URL(request.url); } catch { continue; }
      const embeddedAuth = Boolean(url.username || url.password);
      url.username = '';
      url.password = '';
      url.hash = '';

      const headers = toHeaders(request.headers);
      rows.push({
        url,
        method,
        api: likelyApi(entry, url, method),
        headers,
        mime: headerValue(headers, 'content-type') || asString(request.postData?.mimeType),
        postData: request.postData,
        cookies: asArray(request.cookies),
        authKind: authorization(headers),
        embeddedAuth,
        bodySize: Number(request.bodySize) || 0,
        response: readResponse(entry),
        status: readResponse(entry)?.status || 0,
        selected: true
      });
    }

    if (!rows.length) throw new Error('No valid HTTP or HTTPS requests were found in this HAR.');
    return { rows, skipped: entries.length - rows.length };
  }

  function maskedField(name, value) {
    const key = 'har_' + name.toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50);
    return { key: key || 'har_secret', value: '{{' + (key || 'har_secret') + '}}' };
  }

  function maskJsonBody(text, variables) {
    if (!text || !/^\s*[\[{]/.test(text)) return text;
    try {
      const data = JSON.parse(text);
      function walk(value) {
        if (Array.isArray(value)) return value.map(walk);
        if (!value || typeof value !== 'object') return value;
        const result = {};
        for (const [key, item] of Object.entries(value)) {
          const explicitCredential = /password|passwd|passphrase|secret|token|authorization|credential|apikey|session|cookie|jwt|otp/i.test(key);
          if (isCredential(key) || explicitCredential) {
            const variable = maskedField(key, item);
            variables.add(variable.key);
            result[key] = variable.value;
          } else {
            result[key] = walk(item);
          }
        }
        return result;
      }
      return JSON.stringify(walk(data), null, 2);
    } catch {
      return text;
    }
  }

  function buildCollection(rows, collectionName, options = {}) {
    const mask = options.mask !== false;
    const includeResponses = options.examples !== false;
    const fallbackOrigin = options.fallbackOrigin || '';
    const variables = new Set();
    const counts = new Map();
    let missingBodies = 0;

    const items = rows.map((row) => {
      const origin = row.url.origin;
      const query = row.url.search ? row.url.search.slice(1).split('&').map((pair) => {
        const separator = pair.indexOf('=');
        const key = separator === -1 ? pair : pair.slice(0, separator);
        let decoded = key;
        try { decoded = decodeURIComponent(key.replace(/\+/g, ' ')); } catch {}
        if (separator === -1) return { key, value: null };
        let value = pair.slice(separator + 1);
        if (mask && isCredential(decoded)) {
          const variable = maskedField(decoded, value);
          variables.add(variable.key);
          value = variable.value;
        }
        return { key, value };
      }) : [];

      const requestHeaders = [];
      let bearerToken = '';
      const useFallback = fallbackOrigin === origin && ['Missing', 'Redacted'].includes(row.authKind) && row.method !== 'OPTIONS';

      for (const sourceHeader of row.headers) {
        const name = sourceHeader.name.trim();
        if (!name || IGNORED_HEADERS.test(name) || /[\s:]/.test(name)) continue;

        if (/^authorization$/i.test(name)) {
          if (useFallback) continue;
          if (row.authKind === 'Bearer') {
            const match = /^Bearer[\t ]+(\S+)$/i.exec(sourceHeader.value.trim());
            if (match) {
              if (mask) {
                variables.add('har_bearer_token');
                bearerToken = '{{har_bearer_token}}';
              } else {
                bearerToken = match[1];
              }
              continue;
            }
          }
        }

        let value = sourceHeader.value.replace(/[\r\n]+/g, ' ');
        if (mask && isCredential(name)) {
          const variable = maskedField(name, value);
          variables.add(variable.key);
          value = variable.value;
        }
        requestHeaders.push({ key: name, value });
      }

      if (useFallback) {
        variables.add('har_missing_bearer');
        bearerToken = '{{har_missing_bearer}}';
      }

      const url = {
        raw: origin + row.url.pathname + (query.length ? '?' + query.map((item) => item.key + (item.value === null ? '' : '=' + item.value)).join('&') : ''),
        protocol: row.url.protocol.slice(0, -1),
        host: row.url.hostname.split('.'),
        path: row.url.pathname.split('/').filter(Boolean)
      };
      if (row.url.port) url.port = row.url.port;
      if (query.length) url.query = query;

      const request = { method: row.method, header: requestHeaders, url };
      if (bearerToken) request.auth = { type: 'bearer', bearer: [{ key: 'token', value: bearerToken, type: 'string' }] };

      if (row.postData) {
        const post = row.postData;
        const text = asString(post.text);
        const mode = row.mime.split(';')[0].trim().toLowerCase();

        if (/^application\/x-www-form-urlencoded/i.test(mode)) {
          const pairs = text ? Array.from(new URLSearchParams(text)) : [];
          request.body = { mode: 'urlencoded', urlencoded: pairs.map(([key, value]) => ({ key, value })) };
        } else if (/^multipart\/form-data/i.test(mode)) {
          request.body = { mode: 'formdata', formdata: asArray(post.params).map((param) => ({
            key: param.name,
            type: param.fileName != null ? 'file' : 'text',
            value: param.fileName != null ? null : asString(param.value),
            src: param.fileName != null ? null : undefined
          })) };
        } else if (typeof post.text === 'string') {
          let body = text;
          if (mask) body = maskJsonBody(body, variables);
          const language = /json/i.test(mode) || /^\s*[\[{]/.test(text) ? 'json' : /xml/i.test(mode) ? 'xml' : 'text';
          request.body = { mode: 'raw', raw: body, options: { raw: { language } } };
        }
      }

      const baseName = row.method + ' ' + row.url.host + row.url.pathname;
      const count = (counts.get(baseName) || 0) + 1;
      counts.set(baseName, count);

      const item = { name: count > 1 ? baseName + ' (' + count + ')' : baseName, request };
      if (includeResponses && row.response) {
        const response = row.response;
        if (response.body === null) missingBodies++;
        item.response = [{
          name: asString(response.status) + ' ' + asString(response.statusText).trim(),
          originalRequest: JSON.parse(JSON.stringify(request)),
          code: response.status,
          header: response.headers.map((header) => ({ key: header.name, value: header.value })),
          body: response.body == null ? '' : response.body,
          _postman_previewlanguage: /json/i.test(response.mime) ? 'json' : 'text'
        }];
      }
      return item;
    });

    const collection = {
      info: {
        name: collectionName.trim() || 'HAR requests',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
        description: 'Imported from a HAR. Review destinations and credentials before sending.'
      },
      item: items
    };
    if (variables.size) collection.variable = [...variables].map((key) => ({ key, value: '', type: 'string' }));

    return { collection, missingBodies, variables: [...variables] };
  }

  const HarConverter = { readHar, buildCollection, isCredential, toHeaders, maskJsonBody };
  globalScope.HarConverter = HarConverter;
  if (typeof module !== 'undefined' && module.exports) module.exports = HarConverter;
})(typeof window !== 'undefined' ? window : globalThis);
