import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = "http://127.0.0.1:8000";

async function proxy(request: NextRequest, method: string, params: Promise<{ path: string[] }>) {
  const { path } = await params;
  const backendPath = `/api/v1/${path.join("/")}`;
  const queryString = request.nextUrl.searchParams.toString();
  const url = `${BACKEND_URL}${backendPath}${queryString ? "?" + queryString : ""}`;

  const headers = new Headers();
  const authHeader = request.headers.get("authorization");
  if (authHeader) headers.set("authorization", authHeader);
  headers.set("cookie", request.headers.get("cookie") || "");
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);

  let body: ArrayBuffer | undefined = undefined;
  if (method === "POST" || method === "PUT" || method === "PATCH") {
    const buffer = await request.arrayBuffer();
    body = buffer.byteLength > 0 ? buffer : undefined;
  }

  const res = await fetch(url, { method, headers, body, credentials: "include" });

  const responseHeaders = new Headers();
  for (const [key, value] of res.headers.entries()) {
    if (key !== "content-encoding" && key !== "transfer-encoding" && key !== "content-length") {
      responseHeaders.set(key, value);
    }
  }

  return new NextResponse(res.body, { status: res.status, headers: responseHeaders });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxy(request, "GET", params);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxy(request, "POST", params);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxy(request, "PUT", params);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxy(request, "PATCH", params);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return proxy(request, "DELETE", params);
}
