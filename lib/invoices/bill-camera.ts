import { maxBillBytes } from "./bill";

export async function openBillCamera(video: HTMLVideoElement, signal: AbortSignal) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
  });
  const stop = () => {
    stream.getTracks().forEach((track) => track.stop());
    if (video.srcObject === stream) video.srcObject = null;
  };
  // Permission prompts can resolve after the dialog has been closed.
  if (signal.aborted) return stop();
  signal.addEventListener("abort", stop, { once: true });
  video.srcObject = stream;
  await video.play();
}

export async function captureBillPhoto(video: HTMLVideoElement): Promise<File> {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
    throw new Error("Wait for the camera to focus and try again.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not capture this photo. Choose a file instead.");
  context.drawImage(video, 0, 0);
  for (const quality of [0.94, 0.82, 0.68]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob?.size && blob.size <= maxBillBytes && blob.type === "image/jpeg") {
      return new File([blob], "Bill-" + Date.now() + ".jpg", { type: blob.type });
    }
  }
  throw new Error("Could not prepare a photo under 10 MB. Retake it or choose a smaller file.");
}
