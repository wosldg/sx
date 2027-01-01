import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

import CountUp from "@/components/motion/CountUp";
import DerivationLoader from "@/components/motion/DerivationLoader";
import OcrScan from "@/components/motion/OcrScan";
import Reveal from "@/components/motion/Reveal";

function mockReducedMotion(reduce: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("motion foundations under prefers-reduced-motion", () => {
  it("Reveal keeps children visible without hiding them behind opacity 0", () => {
    mockReducedMotion(true);
    render(
      <Reveal>
        <span>推导步骤</span>
      </Reveal>,
    );
    const child = screen.getByText("推导步骤");
    expect(child).toBeVisible();
    expect(child.closest("div")?.style.opacity).toBe("");
  });

  it("CountUp renders the final value directly and uses tabular numbers", () => {
    mockReducedMotion(true);
    render(<CountUp value={271} suffix=" 个" className="text-xl" />);
    const el = screen.getByText("271 个");
    expect(el).toHaveClass("tabular-nums");
    expect(el).toHaveClass("text-xl");
  });

  it("CountUp keeps decimal formatting", () => {
    mockReducedMotion(true);
    render(<CountUp value={12.345} decimals={1} prefix="平均 " />);
    expect(screen.getByText("平均 12.3")).toBeInTheDocument();
  });

  it("DerivationLoader exposes a status role and accessible stage text", () => {
    mockReducedMotion(true);
    render(<DerivationLoader stages={["正在匹配考点", "正在校验难度"]} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("正在匹配考点");
    expect(status.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("OcrScan is a decorative overlay that can be switched off", () => {
    mockReducedMotion(true);
    const { container, rerender } = render(<OcrScan active />);
    expect(container.querySelector(".ocr-scan")).toBeInTheDocument();
    expect(container.querySelector(".ocr-scan")).toHaveAttribute("aria-hidden", "true");
    rerender(<OcrScan active={false} />);
    expect(container.querySelector(".ocr-scan")).not.toBeInTheDocument();
  });
});
