import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import type { DownloadView } from "$shared/ipc/bindings";
import DownloadButton from "../components/DownloadButton.svelte";

const native = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({ downloadCall: native.call });
});
vi.mock("$shared/ipc/native-events", () => ({
  events: { downloadsChanged: { listen: () => Promise.resolve(() => {}) } },
}));

const entry: DownloadView = {
  id: "00000000000000000000000009",
  revision: "00000001",
  created_at: "1",
  filename: "setup.exe",
  source: "https://example.com",
  source_is_context: false,
  state: "receiving",
  received: "10",
  total: "100",
  error: null,
  insecure: false,
};

function serving(entries: DownloadView[]) {
  native.call.mockReset();
  native.call.mockImplementation(async () => ({
    kind: "page",
    cleanup: { running: false, error: null },
    entries,
    next: null,
    supported: true,
    site_downloads_require_confirmation: false,
  }));
}

const profile = "00000000000000000000000001";

test("stays out of the toolbar until there is a download", async () => {
  serving([]);
  const screen = await render(DownloadButton, { profile, onopen: vi.fn() });
  await vi.waitFor(() => expect(native.call).toHaveBeenCalled());
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});

test("opens the downloads page while one runs", async () => {
  serving([entry]);
  const onopen = vi.fn();
  const screen = await render(DownloadButton, { profile, onopen });
  await screen.getByRole("button", { name: "Downloads" }).click();
  expect(onopen).toHaveBeenCalledOnce();
  expect(screen.container.querySelector(".fill")).not.toBeNull();
});
