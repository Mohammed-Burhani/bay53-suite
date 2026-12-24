import { afterEach, describe, expect, it, vi } from "vitest";
import { captureBillPhoto, openBillCamera } from "./bill-camera";
import { maxBillBytes } from "./bill";

afterEach(() => vi.unstubAllGlobals());

function camera() {
  const stop = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const video = { play: vi.fn(), srcObject: null, videoWidth: 1080, videoHeight: 1920, readyState: 4 } as unknown as HTMLVideoElement;
  return { video, stream, getUserMedia, stop, controller: new AbortController() };
}

describe("single bill camera", () => {
  it("prefers the rear camera without audio and releases it on close", async () => {
    const { video, stream, getUserMedia, stop, controller } = camera();
    await openBillCamera(video, controller.signal);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false, video: expect.objectContaining({ facingMode: { ideal: "environment" } }),
    });
    expect(video.srcObject).toBe(stream);
    controller.abort();
    expect(stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
  });

  it("stops a late stream without playing it after cancellation", async () => {
    const { video, stop, controller } = camera();
    const opening = openBillCamera(video, controller.signal);
    controller.abort();
    await opening;
    expect(video.play).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("captures the full portrait frame once and retries encoding oversized photos locally", async () => {
    const { video } = camera();
    const drawImage = vi.fn();
    const jpeg = new Blob(["photo"], { type: "image/jpeg" });
    const canvas = {
      getContext: () => ({ drawImage }),
      toBlob: vi.fn().mockImplementationOnce(callback => callback({ size: maxBillBytes + 1 }))
        .mockImplementationOnce(callback => callback(jpeg)),
    };
    vi.stubGlobal("document", { createElement: () => canvas });
    const file = await captureBillPhoto(video);
    expect(canvas).toMatchObject({ width: 1080, height: 1920 });
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(video, 0, 0);
    expect(canvas.toBlob).toHaveBeenCalledTimes(2);
    expect(file.type).toBe("image/jpeg");
    expect(await file.text()).toBe("photo");
  });

  it("does not produce an empty file while the camera is starting", async () => {
    const { video } = camera();
    video.width = 0;
    Object.defineProperty(video, "videoWidth", { value: 0 });
    await expect(captureBillPhoto(video)).rejects.toThrow("Wait for the camera");
  });
});
