export const canCapture = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

export async function captureArea(area: Element): Promise<string> {
  const options = { video: true, preferCurrentTab: true, selfBrowserSurface: "include" };
  const stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions);
  try {
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((done) => setTimeout(done, 300));
    const thisTab = stream.getVideoTracks()[0]?.getSettings().displaySurface === "browser";
    const rect = area.getBoundingClientRect();
    const scale = thisTab ? video.videoWidth / window.innerWidth : 1;
    const source = thisTab
      ? ([rect.left * scale, rect.top * scale, rect.width * scale, rect.height * scale] as const)
      : ([0, 0, video.videoWidth, video.videoHeight] as const);
    const canvas = document.createElement("canvas");
    canvas.width = source[2];
    canvas.height = source[3];
    canvas.getContext("2d")?.drawImage(video, ...source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}
