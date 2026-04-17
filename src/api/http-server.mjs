import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { AppError } from "../backend/errors.mjs";
import { createRouteRegistry } from "./routes.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

export function createHttpServer({ services, publicDir }) {
  const routes = flattenRoutes(createRouteRegistry(services));

  return createServer(async (req, res) => {
    setCorsHeaders(res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        const response = await handleApiRequest({ req, routes, url });
        return sendJson(res, response.status, response.body);
      }
      return serveStatic({ req, res, publicDir, url });
    } catch (error) {
      const status = error instanceof AppError ? error.status : 500;
      const body = {
        error: {
          code: error instanceof AppError ? error.code : "INTERNAL_ERROR",
          message: error instanceof Error ? error.message : "Unexpected server error."
        }
      };
      return sendJson(res, status, body);
    }
  });
}

export function createStaticServer({ publicDir }) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      return serveStatic({ req, res, publicDir, url });
    } catch (error) {
      return sendJson(res, 500, {
        error: {
          code: "INTERNAL_ERROR",
          message: error instanceof Error ? error.message : "Unexpected server error."
        }
      });
    }
  });
}

export async function handleApiRequest({ req, routes, url }) {
  const method = req.method ?? "GET";
  const apiPath = url.pathname.slice(4) || "/";
  const match = routes.find((route) => route.method === method && route.pattern.test(apiPath));
  if (!match) {
    return { status: 404, body: { error: { code: "NOT_FOUND", message: "Route was not found." } } };
  }
  const body = await readJsonBody(req);
  const params = extractParams(match, apiPath);
  const query = Object.fromEntries(url.searchParams.entries());
  const result = await match.handler({ ...query, ...body, ...params });
  return { status: method === "POST" ? 201 : 200, body: { data: result } };
}

function flattenRoutes(registry) {
  return Object.values(registry).flatMap((group) =>
    Object.entries(group).map(([key, handler]) => {
      const [method, path] = key.split(" ");
      const paramNames = [];
      const source = path.replace(/:([^/]+)/g, (_, name) => {
        paramNames.push(name);
        return "([^/]+)";
      });
      return {
        method,
        path,
        handler,
        paramNames,
        pattern: new RegExp(`^${source}$`)
      };
    })
  );
}

function extractParams(route, pathname) {
  const values = pathname.match(route.pattern)?.slice(1) ?? [];
  return Object.fromEntries(route.paramNames.map((name, index) => [name, decodeURIComponent(values[index])]));
}

async function readJsonBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return {};
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

async function serveStatic({ req, res, publicDir, url }) {
  if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed." } });
  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, safePath);
  if (!filePath.startsWith(publicDir) || !existsSync(filePath)) {
    const fallback = join(publicDir, "index.html");
    if (!existsSync(fallback)) return sendJson(res, 404, { error: { code: "NOT_FOUND", message: "File was not found." } });
    res.writeHead(200, { "content-type": MIME[".html"] });
    return createReadStream(fallback).pipe(res);
  }
  const ext = extname(filePath);
  res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
  return createReadStream(filePath).pipe(res);
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function setCorsHeaders(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
}

export async function requestJson(baseUrl, path, { method = "GET", body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.error?.message ?? "HTTP request failed.");
    error.status = response.status;
    error.code = payload.error?.code;
    throw error;
  }
  return payload.data;
}

export async function readTextFile(path) {
  return readFile(path, "utf8");
}
