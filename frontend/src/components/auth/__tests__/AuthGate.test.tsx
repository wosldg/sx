import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  hydrate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  state: {
    hydrated: false,
    loading: false,
    user: null as null | {
      id: string;
      email: string;
      username: string;
      profile_completed: boolean;
    },
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ ...mocks.state, hydrate: mocks.hydrate }),
}));

import { AuthGate } from "@/components/auth/AuthGate";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.hydrate.mockResolvedValue(undefined);
  mocks.state.hydrated = false;
  mocks.state.loading = false;
  mocks.state.user = null;
});

describe("AuthGate", () => {
  it("hydrates and shows an accessible neutral loading state without protected content", async () => {
    render(
      <AuthGate>
        <div>受保护内容</div>
      </AuthGate>,
    );

    expect(screen.getByRole("status", { name: "正在加载" })).toBeInTheDocument();
    expect(screen.queryByText("受保护内容")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.hydrate).toHaveBeenCalledOnce());
  });

  it("redirects an unauthenticated hydrated visitor to login", async () => {
    mocks.state.hydrated = true;

    render(<AuthGate>受保护内容</AuthGate>);

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("受保护内容")).not.toBeInTheDocument();
  });

  it("renders protected content for an authenticated user regardless of profile_completed", () => {
    mocks.state.hydrated = true;
    mocks.state.user = {
      id: "u1",
      email: "new@example.com",
      username: "新用户",
      profile_completed: false,
    };

    render(<AuthGate>受保护内容</AuthGate>);

    expect(screen.getByText("受保护内容")).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("renders protected content for a completed user", () => {
    mocks.state.hydrated = true;
    mocks.state.user = {
      id: "u1",
      email: "ready@example.com",
      username: "已完成用户",
      profile_completed: true,
    };

    render(<AuthGate>受保护内容</AuthGate>);

    expect(screen.getByText("受保护内容")).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("offers retry after unexpected hydration failure without exposing content", async () => {
    mocks.hydrate
      .mockRejectedValueOnce(new Error("refresh failed"))
      .mockResolvedValueOnce(undefined);

    const view = render(<AuthGate>受保护内容</AuthGate>);

    expect(
      await screen.findByRole("alert", { name: "加载失败" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("受保护内容")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    expect(screen.getByRole("status", { name: "正在加载" })).toBeInTheDocument();
    expect(screen.queryByText("受保护内容")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.hydrate).toHaveBeenCalledTimes(2));

    mocks.state.hydrated = true;
    mocks.state.user = {
      id: "u1",
      email: "ready@example.com",
      username: "已完成用户",
      profile_completed: true,
    };
    view.rerender(<AuthGate>受保护内容</AuthGate>);
    expect(screen.getByText("受保护内容")).toBeInTheDocument();
  });
});
