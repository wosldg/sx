import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Proxy API 与上传图片静态目录到后端
  if (pathname.startsWith("/api/v1/") || pathname.startsWith("/uploads/")) {
    const backendUrl = "http://127.0.0.1:8000";
    const targetUrl = `${backendUrl}${pathname}${request.nextUrl.search}`;

    // Handle preflight OPTIONS requests
    if (request.method === "OPTIONS") {
      return new NextResponse(null, { status: 204 });
    }

    return fetch(targetUrl, {
      method: request.method,
      headers: {
        "content-type": request.headers.get("content-type") || "",
        authorization: request.headers.get("authorization") || "",
      },
      body: request.body,
    }).then(async (response) => {
      const headers = new Headers(response.headers);
      headers.set("access-control-allow-origin", "http://localhost:3000");
      headers.set("access-control-allow-credentials", "true");
      headers.set("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      headers.set("access-control-allow-headers", "*");
      headers.delete("content-security-policy");

      return new NextResponse(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/v1/:path*", "/uploads/:path*"],
};
