interface OcrScanProps {
  /** 是否正在扫描（默认为 true，仅在上传 / 识别中显示） */
  active?: boolean;
  className?: string;
}

/**
 * 手写识别扫描线：绝对定位铺在图片容器内，仅做视觉提示，对读屏隐藏。
 * 动画写在 globals.css（`.ocr-scan__band`），reduced-motion 下为静态浅线。
 * 用法：父容器需要 `relative overflow-hidden`。
 */
export default function OcrScan({ active = true, className }: OcrScanProps) {
  if (!active) return null;
  return (
    <span
      aria-hidden="true"
      className={`ocr-scan pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[inherit]${className ? ` ${className}` : ""}`}
    >
      <span className="ocr-scan__band" />
    </span>
  );
}
