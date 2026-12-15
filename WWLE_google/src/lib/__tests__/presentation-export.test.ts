import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  save: vi.fn(),
  fetch: vi.fn(),
  images: vi.fn(),
  preload: vi.fn(),
  clear: vi.fn(),
  summary: vi.fn(),
  state: vi.fn(),
  click: vi.fn(),
}));
vi.mock("@/lib/presentation-storage", () => ({
  findSavedPresentation: mocks.find,
  savePresentation: mocks.save,
}));
vi.mock("@/lib/initiatives/service", () => ({ fetchInitiatives: mocks.fetch }));
vi.mock("@/lib/kpiImages", () => ({ fetchAllKpiImages: mocks.images }));
vi.mock("@/lib/kpiImageCache", () => ({
  preloadKpiImages: mocks.preload,
  clearKpiImageCache: mocks.clear,
  cachedKpiImageInputs: () => ({}),
  getCachedKpiImage: () => null,
  isKpiImageCacheActive: () => false,
}));
vi.mock("@/lib/pillarSummary.service", () => ({ fetchPillarSummarySafe: mocks.summary }));
vi.mock("@/lib/appState", () => ({ fetchAppState: mocks.state }));
import { exportSlidesToPdf } from "../exportSlidesPdf";
import { clearKpiImageOverride, setKpiImageOverride } from "../kpi-image-override";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.find.mockResolvedValue(new Blob(["%PDF-1.7 cached"], { type: "application/pdf" }));
  mocks.fetch.mockResolvedValue([{ slug: "one", kpis: [] }]);
  mocks.images.mockResolvedValue([]);
  mocks.state.mockResolvedValue({ includePillarScorecards: true });
  vi.stubGlobal("document", {
    createElement: () => ({ style: {}, click: mocks.click, remove: vi.fn() }),
    body: { appendChild: vi.fn() },
  });
});
afterEach(() => {
  clearKpiImageOverride();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("downloads an existing export without rendering charts or regenerating AI summaries", async () => {
  await exportSlidesToPdf({ quarter: 2, year: 2027 });
  expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({ quarter: 2, year: 2027 }));
  expect(mocks.click).toHaveBeenCalledOnce();
  expect(mocks.preload).not.toHaveBeenCalled();
  expect(mocks.summary).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.clear).toHaveBeenCalled();
});
it("uses archived chart inputs rather than live chart rows", async () => {
  setKpiImageOverride([]);
  await exportSlidesToPdf({ quarter: 1, year: 2027 });
  expect(mocks.images).not.toHaveBeenCalled();
  expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({ quarter: 1, kpiImages: [] }));
});
it("reports storage failures instead of silently generating another export", async () => {
  mocks.find.mockRejectedValueOnce(new Error("Storage unavailable"));
  await expect(exportSlidesToPdf({ quarter: 2, year: 2027 })).rejects.toThrow(
    "Storage unavailable",
  );
  expect(mocks.preload).not.toHaveBeenCalled();
  expect(mocks.click).not.toHaveBeenCalled();
  expect(mocks.clear).toHaveBeenCalled();
});
