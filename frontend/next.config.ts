import type { NextConfig } from "next";

const backendUrl = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
// 打包 exe 时由构建脚本置为 1：静态导出到 out/，由 FastAPI 同源托管。
const staticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  output: staticExport ? "export" : "standalone",
  ...(staticExport
    ? { images: { unoptimized: true } }
    : {
        async redirects() {
          return [
            // 错题辅导已并入智能辅导的「错题诊断」技能，旧入口重定向
            { source: "/student/tutoring", destination: "/knowledge", permanent: false },
          ];
        },
        async rewrites() {
          return [
            { source: "/api/v1/:path*", destination: `${backendUrl}/api/v1/:path*` },
            { source: "/uploads/:path*", destination: `${backendUrl}/uploads/:path*` },
          ];
        },
      }),
};

export default nextConfig;
