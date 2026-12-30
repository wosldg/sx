import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import React from "react";

const videoRender = vi.fn();
const videoRenderStatus = vi.fn();
const agentStream = vi.fn();
const agentQuery = vi.fn();
const listErrorBook = vi.fn();

vi.mock("@/lib/api/agentTutor", () => ({
  videoRender: (...a: unknown[]) => videoRender(...a),
  videoRenderStatus: (...a: unknown[]) => videoRenderStatus(...a),
  agentStream: (...a: unknown[]) => agentStream(...a),
  agentQuery: (...a: unknown[]) => agentQuery(...a),
  listErrorBook: (...a: unknown[]) => listErrorBook(...a),
  addErrorBook: vi.fn(),
  whiteboardValidate: vi.fn(),
  analyze: vi.fn(),
}));
vi.mock("@/lib/api/correction", () => ({
  recognizeMathImage: vi.fn(),
  diagnose: vi.fn(),
  tutorChat: vi.fn(),
  recognize: vi.fn(),
}));
vi.mock("@/components/tutoring/MermaidDiagram", () => ({ default: () => null }));

import SmartTutoringPage from "../page";

beforeEach(() => {
  localStorage.clear();
  videoRender.mockReset().mockResolvedValue({ success: true, data: { task_id: "t1", status: "scripting" } });
  videoRenderStatus.mockReset().mockResolvedValue({ success: true, data: { status: "scripting" } });
  agentStream.mockReset().mockResolvedValue(undefined);
  agentQuery.mockReset().mockResolvedValue({ success: true, data: {} });
  listErrorBook.mockReset().mockResolvedValue({ success: true, data: { errors: [] } });
  cleanup();
});

describe("answer mode", () => {
  it("video mode routes to videoRender not agentStream", async () => {
    render(<SmartTutoringPage />);
    fireEvent.click(screen.getByRole("button", { name: "视频教学" }));
    const ta = document.querySelector("textarea")!;
    fireEvent.change(ta, { target: { value: "抽样调查是什么" } });
    const sendBtn = screen.getByRole("button", { name: /发送/ });
    fireEvent.click(sendBtn);
    await waitFor(() => expect(videoRender).toHaveBeenCalled());
    expect(videoRender.mock.calls[0][0]).toMatchObject({ topic: "抽样调查是什么" });
    expect(agentStream).not.toHaveBeenCalled();
  });

  it("video mode via Enter routes to videoRender", async () => {
    render(<SmartTutoringPage />);
    fireEvent.click(screen.getByRole("button", { name: "视频教学" }));
    const ta = document.querySelector("textarea")!;
    fireEvent.change(ta, { target: { value: "统计案例" } });
    fireEvent.keyDown(ta, { key: "Enter" });
    await waitFor(() => expect(videoRender).toHaveBeenCalled());
    expect(agentStream).not.toHaveBeenCalled();
  });
});
