import { ConwayGrid } from "./grid"
import { GridTemplate } from "./gridTemplate";
import { createGpuVideoLife } from "./gpuLife";
import {encode} from "./utils";
import { exportLifeVideo } from "./videoExport";

const conwayGrid = ConwayGrid.instance;
const template = GridTemplate.instance;
conwayGrid.worker.onerror = (event) => {
  console.error("Worker error", event);
}

conwayGrid.worker.onmessage = (event) => {
  const message = event.data;

  if (message.type !== "state") return;

  conwayGrid.live = new Set<number>(message.cells);

  template.generation = message.generation;

  template.genCounter.innerHTML = `${message.generation}`;
  template.popCounter.innerHTML = `${message.population}`;

  template.render(conwayGrid.live);
}
const patternNames = Object.keys(import.meta.glob("/public/patterns/*")).map(p => p.split("/").pop());
const drawLine = (lastX: number, lastY: number, x: number, y: number, erase: boolean) => {
  const deltaX = Math.abs(x - lastX);
  const deltaY = Math.abs(y - lastY);
  const sx = lastX < x ? 1 : -1;
  const sy = lastY < y ? 1: -1;
  let err = deltaX - deltaY;
  while (true) {
    erase ? conwayGrid.setCellDead(encode(lastX, lastY)) : conwayGrid.setCellAlive(encode(lastX, lastY))
    if (lastX === x && lastY === y) break;
    const e2 = 2 * err;
    if (e2 > -deltaY) {
      err -= deltaY;
      lastX += sx;
    }
    if (e2 < deltaX) {
      err += deltaX;
      lastY += sy;
    }
  }
}

const handleImage = () => {
  conwayGrid.imageSetCells(template.img, template.filterStrength);
  template.focusCam(template.img.width, template.img.height);
  template.render(conwayGrid.live)
  template.updateCounters(conwayGrid.live, true);
}

const loadPattern = async (patternURL: string) => {
  try {
    const [width, height] = await conwayGrid.patternSetCells(patternURL);
    template.updateCounters(conwayGrid.live);
    template.focusCam(width, height)
    template.render(conwayGrid.live);
    template.importFileError.innerHTML = "";
    template.importFileName.innerHTML = "";
    template.uploadModal.close();
  } catch (error) {
    template.importFileError.innerHTML = "Unsupported pattern"
  }
}
const init = (): void => {
  // Window listeners
  const thresh = 2;
  template.golCanvas.addEventListener("mousemove", (event) => {
    const m = template.mouseCoords(event);
    const {x, y} = template.gridCoords(m.x, m.y);
    template.updateCursorPosition(x, y);
  });
  window.addEventListener("pointermove", (event) => {
    if (!template.dragging) return;
    const m = template.mouseCoords(event);
    const {x, y} = template.gridCoords(m.x, m.y);
    const {x: lastCellX, y: lastCellY} = template.gridCoords(template.lastX, template.lastY);
    const deltaX = m.x - template.lastX;
    const deltaY = m.y - template.lastY;

    // Grab and drag cam
    if (template.toolState === "pointer" && template.lastButton === GridTemplate.MOUSE_LEFT) {
      document.body.style.cursor = "grabbing";
      if (Math.abs(deltaX) < thresh && Math.abs(deltaY) < thresh) {
        return;
      }
      template.draggedCam = true;
      template.cam.x -= (deltaX) / template.cam.scale;
      template.cam.y -= (deltaY) / template.cam.scale;
      template.render(conwayGrid.live);
    }

    // Right drag draw cells or pen left drag
    if (template.lastButton !== 0 || (template.toolState === "pen" && template.lastButton === GridTemplate.MOUSE_LEFT)) {
      drawLine(lastCellX, lastCellY, x, y, false);
      template.render(conwayGrid.live);
      template.updateLastClickPosition(x, y);
    }

    // Right drag with pen to erase live cells
    if (template.toolState === "pen" && template.lastButton !== GridTemplate.MOUSE_LEFT) {
      drawLine(lastCellX, lastCellY, x, y, true);
      template.render(conwayGrid.live);
      template.updateLastClickPosition(x, y);
    }
    template.lastX = m.x;
    template.lastY = m.y;
    template.updateCounters(conwayGrid.live, false, true);
  })
  template.golCanvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const m = template.mouseCoords(event);
    const {x, y} = template.gridCoords(m.x, m.y);
    if (template.toolState === "pen" && template.lastButton !== GridTemplate.MOUSE_LEFT) {
      event.shiftKey ? drawLine(template.lastClickX, template.lastClickY, x, y, true) : conwayGrid.setCellDead(encode(x, y));
      template.render(conwayGrid.live);
    }
    template.lastClickX = x;
    template.lastClickY = y;
  })

  window.addEventListener("pointerup", () => {
    template.dragging = false;
    template.toolState === "pointer" ? document.body.style.cursor = "default" : document.body.style.cursor = "crosshair"
  });

  window.addEventListener("pointercancel", () => {
    template.dragging = false;
  });

  const resizeCanvas = () => {
    template.golCanvas.style.width = "100%";
    template.golCanvas.style.height = "100%";
    template.golCanvas.width = template.golCanvas.offsetWidth;
    template.golCanvas.height = template.golCanvas.offsetHeight;

    template.gridCanvas.style.width = "100%";
    template.gridCanvas.style.height = "100%";
    template.gridCanvas.width = template.golCanvas.offsetWidth;
    template.gridCanvas.height = template.golCanvas.offsetHeight;
    template.render(conwayGrid.live);
  }
  window.addEventListener("resize", resizeCanvas);
  // End Window listeners

  template.golCanvas.addEventListener("click", (event) => {
    if (template.draggedCam) {
      template.draggedCam = false;
      return;
    }
    const m = template.mouseCoords(event);
    const {x, y} = template.gridCoords(m.x, m.y);
    if (template.toolState === "pointer") {
      conwayGrid.toggleCell(x, y);
    } else if (template.toolState === "pen" && template.lastButton === GridTemplate.MOUSE_LEFT) {
      event.shiftKey ? drawLine(template.lastClickX, template.lastClickY, x, y, false) : conwayGrid.setCellAlive(encode(x, y));
    }
    template.lastClickX = x;
    template.lastClickY = y;
    template.render(conwayGrid.live);
    template.updateCounters(conwayGrid.live, false, true);
    template.updateLastClickPosition(x, y);
  })
  template.golCanvas.addEventListener("pointerdown", (event) => {
    template.lastButton = event.button;
    const m = template.mouseCoords(event);
    template.dragging = true;
    template.lastX = m.x;
    template.lastY = m.y;
  })
  const colorInput = document.getElementById("colorInput") as HTMLInputElement;
  const colorPicker = document.getElementById("colorPicker");
  colorPicker!.style.backgroundColor = colorInput.value;
  colorInput?.addEventListener("input", (event): void => {
    const target = event.target as HTMLInputElement;
    colorPicker!.style.backgroundColor = target.value;
    template.cellColor = target.value;
    template.render(conwayGrid.live);
  })
  colorPicker?.addEventListener("click", (): void => {
    colorInput?.click();
  })
  const imageFileSelect = document.getElementById("imageFileSelect");
  const imageFileElem = document.getElementById("imageFileElem");
  imageFileSelect?.addEventListener("click", (): void => {
    if (imageFileElem) {
      imageFileElem.click();
    }
  })
  const importFileSelect = document.getElementById("importFileSelect");
  const importFileElem = document.getElementById("importFileElem");
  importFileElem?.addEventListener("change", (event): void => {
    const target = event.target as HTMLInputElement;
    const fileList = target.files;
    const file = fileList![0];
    const patternURL = URL.createObjectURL(file);
    template.updatePattern(patternURL);
    template.importFileName.innerHTML = `${file.name}`
    template.importFileError.innerHTML = "";
  })
  importFileSelect?.addEventListener("click", (): void => {
    if (importFileElem) {
      importFileElem.click();
    }
  })
  const openModal = document.getElementById("importModal");
  const closeModal = document.getElementById("closeBtn");

  openModal?.addEventListener("click", (): void => {
    template.uploadModal.showModal();
  })
  closeModal?.addEventListener("click", (): void => {
    template.importFileError.innerHTML = "";
    template.importFileName.innerHTML = "";
    template.uploadModal.close();
  })

  const importPaste = document.getElementById("importPaste") as HTMLTextAreaElement;
  importPaste.addEventListener("change", () => {
    const patternURL = URL.createObjectURL(new Blob([importPaste.value]));
    template.importFileError.innerHTML = "";
    template.updatePattern(patternURL);
  })
  const importBtn = document.getElementById("importBtn");
  importBtn?.addEventListener("click", (): void => {
    loadPattern(template.patternURL)
  })
  const exportButton = document.getElementById("exportButton");
  exportButton?.addEventListener("click", (): void => {
    conwayGrid.encodeRLE();
  })
  imageFileElem?.addEventListener("change", (event): void => {
    patternInput.value = "";
    const target = event.target as HTMLInputElement;
    const fileList = target.files;
    const file = fileList![0];
    const img = new Image()
    const imgURL = URL.createObjectURL(file);
    img.src = imgURL;
    template.updateImage(img, imgURL);
    template.img.onload = () => {
      handleImage();
    }
    target.value = "";
  })
  const patternInput = document.getElementById("patternInput") as HTMLInputElement;
  const patternList = document.getElementById("patternList") as HTMLUListElement;
  const selectPattern = (name: string) => {
    patternInput.value = name;
    patternInput.blur();
    patternList.hidden = true;
    const patternURL = `${import.meta.env.BASE_URL}patterns/${name}`
    loadPattern(patternURL);
  }
  const renderPatternList = (filter: string) => {
    const matches = patternNames.filter(n => 
      n!.toLowerCase().includes(filter.toLowerCase())
    );
    patternList.innerHTML = "";
    matches.forEach((name, _) => {
      const li = document.createElement("li");
      li.textContent = name!;
      li.className = "pattern-option";
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectPattern(name!);
      });
      patternList.appendChild(li)
    });
    patternList.hidden = matches.length === 0;
  }
  patternInput.addEventListener("input", () => renderPatternList(patternInput.value));
  patternInput.addEventListener("focus", () => {
    patternInput.value = "";
    renderPatternList("");
});
  patternInput.addEventListener("blur", () => { patternList.hidden = true; });
  const pointerTool = document.getElementById("pointerTool");
  pointerTool?.addEventListener("click", (): void => {
    document.body.style.cursor = "default";
    template.toolState = "pointer";
  })

  const infoButton = document.getElementById("infoButton");
  const infoSection = document.getElementById("info");
  infoButton?.addEventListener("click", () => {
    infoSection?.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  })
  const penTool = document.getElementById("penTool");
  penTool?.addEventListener("click", (): void => {
    document.body.style.cursor = "crosshair";
    template.toolState = "pen";
  })

  const toolbarButtons = document.querySelectorAll<HTMLButtonElement>(".toolBtn");
  toolbarButtons.forEach(button =>{
    button.addEventListener("click", (): void => {
      toolbarButtons.forEach(btn => btn.classList.remove("active"));
      button.classList.add("active");
    })
  })
  const clearGrid = document.getElementById("clear");
  clearGrid?.addEventListener("click", (): void => {
    conwayGrid.clearGrid();
    template.clearGol();
    conwayGrid.playing = false;
    playPause!.innerHTML = "<i class='fa fa-play'></i> Play";
    template.setCam(0, 0, 1);
    template.updateCounters(conwayGrid.live, true);
    template.lastClickPosition.innerHTML =  `x: - y: -`
    template.cursorPosition.innerHTML =  `x: - y: -`
    template.render(conwayGrid.live);
  })

  const step = document.getElementById("step");
  step?.addEventListener("click", (): void => {
    conwayGrid.worker.postMessage({
      type: "step",
    });
  })
  const playPause = document.getElementById("playPause");
  playPause?.addEventListener("click", (): void => {
    if (conwayGrid.playing) {
      conwayGrid.playing = false;
      conwayGrid.worker.postMessage({type: "pause"});
      playPause.innerHTML = "<i class='fa fa-play'></i> Play";
    } else {
      conwayGrid.playing = true;
      conwayGrid.worker.postMessage({type: "play"});
      playPause.innerHTML = "<i class='fa fa-pause'></i> Pause";
    }
  })
  const speed = document.getElementById("speed");
  const speedValue = document.getElementById("speedValue");
  speed?.addEventListener("input", (event: Event): void => {
    if (!(event.target instanceof HTMLInputElement) || speedValue === null) {
      throw new Error("Speed slider or value not found");
    }
    const value = Number(event.target.value);
    speedValue.innerHTML = `${value}%`;
    template.updateSpeed(Number(value));
    conwayGrid.worker.postMessage({
      type: "speed",
      speed: value,
    });
  });

  const switcher = document.querySelectorAll("input[name='view-mode']");
  const drawApp = document.getElementById("draw");
  const videoApp = document.getElementById("video");
  const infoButtonVid = document.getElementById("infoButtonVid");
  infoButtonVid?.addEventListener("click", () => {
    infoSection?.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  })
  switcher.forEach(radio => {
    const btn = radio as HTMLInputElement;
    btn.addEventListener("change", () => {
      if (!btn.checked) return;
      if (!drawApp) return;
      if (!videoApp) return;
      if (btn.id === "video-mode") {
        drawApp.style.display = "none";
        videoApp.style.display = "flex";
        resizeVideoCanvas();
        conwayGrid.playing = false;
        conwayGrid.worker.postMessage({type: "pause"});
        playPause!.innerHTML = "<i class='fa fa-play'></i> Play";
      } else {
        video.pause();
        life.stop();

        drawApp.style.display = "flex";
        videoApp.style.display = "none";

        template.render(conwayGrid.live);
      }
    })
  })
  const filter = document.getElementById("filter");
  const filterValue = document.getElementById("filterValue");
  filter?.addEventListener("input", (event: Event): void => {
    if (!(event.target instanceof HTMLInputElement) || filterValue === null) {
      throw new Error("Filter slider or value not found");
    }
    filterValue.innerHTML = `${event.target.value}%`
    template.updateFilterStrength(Number(event.target.value));
    if (template.imgURL !== "") handleImage();
  })
  const golCanvas = document.getElementById("golCanvas");
  golCanvas?.addEventListener("wheel", (event) => {
    event.preventDefault();
    const m = template.mouseCoords(event);
    template.zoom(m.x, m.y, -event.deltaY / 100);
    template.render(conwayGrid.live)
  })
  resizeCanvas();

  // Video tab -----------------------------------------------------------------------------------
  let uploadedVideo: File | null = null;
  let videoURL: string | null = null;
  const downloadButton = document.getElementById("downloadButton") as HTMLButtonElement;
  const videoPlaceholder = document.getElementById("videoPlaceholderElem");
  const videoFileSelect = document.getElementById("videoFileSelect");
  const pvideoFileSelect = document.getElementById("pvideoFileSelect");
  const videoFileElem = document.getElementById("videoFileElem");
  const video = document.createElement("video");
  video.playsInline = true;
  const videoCanvas = document.getElementById("videoCanvas") as HTMLCanvasElement;
  if (!videoCanvas) throw new Error("no video canvas");
  const life = createGpuVideoLife(videoCanvas, video, {
    threshold: 0.67 * 255,
    invert: true,
    accumulate: true,
    generations: 5,
  });

  const videoColorInput = document.getElementById("videoColorInput") as HTMLInputElement;
  const videoColorPicker = document.getElementById("videoColorPicker") as HTMLElement;

  videoColorPicker.addEventListener("click", () => {
    videoColorInput.click();
  });

  videoColorPicker.style.backgroundColor = videoColorInput.value;
  videoColorInput.addEventListener("input", () => {
    videoColorPicker.style.backgroundColor = videoColorInput.value;

    life.configure({liveColor: videoColorInput.value});
  })

  const canvasParent = videoCanvas.parentElement;

  if (!canvasParent) throw new Error("no video canvas parent");
  const resizeVideoCanvas = () => {
    if (!video.videoWidth || !video.videoHeight) return;
    if (!canvasParent.clientWidth || !canvasParent.clientHeight) return;
    const scale = Math.min(
      canvasParent.clientWidth / video.videoWidth,
      canvasParent.clientHeight / video.videoHeight,
    );
    videoCanvas.style.width = `${Math.floor(video.videoWidth * scale)}px`
    videoCanvas.style.height = `${Math.floor(video.videoHeight * scale)}px`
    videoCanvas.style.visibility = "visible";
  }
  video.addEventListener("loadedmetadata", () => {
    resizeVideoCanvas();
    if (videoPlaceholder) {
      videoPlaceholder.style.display = "none";
    }
    life.start();
  });

  new ResizeObserver(resizeVideoCanvas).observe(canvasParent);
  videoFileElem?.addEventListener("change", (event): void => {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];

    if (!file) return;

    video.pause();
    life.stop();

    uploadedVideo = file;
    downloadButton.disabled = true;

    const oldURL = videoURL;

    videoURL = URL.createObjectURL(file);
    video.src = videoURL;

    if (oldURL) {
      URL.revokeObjectURL(oldURL);
    }

    target.value = "";
    video.play().catch(error => {
      console.warn("Autoplay unavailable:", error);
    });
  });

  video.addEventListener("loadeddata", () => {
    downloadButton.disabled = !uploadedVideo;
  });

  video.addEventListener("error", () => {
    downloadButton.disabled = true;
  });

  videoFileSelect?.addEventListener("click", (): void => {
    if (videoFileElem) {
      videoFileElem.click();
    }
  });
  pvideoFileSelect?.addEventListener("click", (): void => {
    if (videoFileElem) {
      videoFileElem.click();
    }
  });

  const filterStrength = document.getElementById("filterStrength");
  const filterStrengthValue = document.getElementById("filterStrengthValue");
  filterStrength?.addEventListener("input", (event: Event): void => {
    if (!(event.target instanceof HTMLInputElement) || filterStrengthValue === null) {
      throw new Error("Filter slider or value not found");
    }
    const strength = event.target.value
    const strengthValue = (Number(event.target.value) / 100) * 255;
    filterStrengthValue.innerHTML = `${strength}%`
    life.configure({threshold: strengthValue});
  })
  const numGen = document.getElementById("numGen");
  const numGenValue = document.getElementById("numGenValue");
  numGen?.addEventListener("input", (event: Event): void => {
    if (!(event.target instanceof HTMLInputElement) || numGenValue === null) {
      throw new Error("slider or value not found");
    }
    const numGen = event.target.value
    numGenValue.innerHTML = `${numGen}`
    life.configure({generations: Number(numGen)});
  })
  const invert = document.getElementById("darkCellsAlive");
  const invertElem = invert as HTMLInputElement;
  invert?.addEventListener("change", (): void => {
    life.configure({invert: invertElem.checked});
  })

  const accLife = document.getElementById("accLife");
  const accLifeElem = accLife as HTMLInputElement;
  accLife?.addEventListener("change", (): void => {
    life.configure({accumulate: accLifeElem.checked});
  })

  const timeline = document.getElementById("videoTimeline") as HTMLInputElement;
  const videoTimestamp = document.getElementById("videoTimestamp") as HTMLDivElement;

  const formatTime = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0){
      return "00:00";
    }
    const total = Math.floor(seconds);
    const minutes = String(Math.floor(total / 60)).padStart(2, "0");
    const secondsRemainder = String(total % 60).padStart(2, "0");

    return `${minutes}:${secondsRemainder}`;
  }
  video.addEventListener("loadedmetadata", () => {
    timeline.max = String(video.duration);
    timeline.value = "0";
    timeline.disabled = !Number.isFinite(video.duration);
    videoTimestamp.innerHTML = `0:00 / ${formatTime(Math.ceil(video.duration))}`;
  });

  video.addEventListener("timeupdate", () => {
    timeline.value = String(video.currentTime);
    timeline.max = String(video.duration);
    videoTimestamp.innerHTML = `${formatTime(video.currentTime)} / ${formatTime(Math.ceil(video.duration))}`;
  });

  timeline.addEventListener("input", () => {
    video.currentTime = Number(timeline.value);
    timeline.max = String(video.duration);
    videoTimestamp.innerHTML = `${formatTime(video.currentTime)} / ${formatTime(Math.ceil(video.duration))}`;
  });

  const playPauseVideo = document.getElementById("playPauseVideo");
  if (!playPauseVideo) throw new Error("no play pause button");

  video.addEventListener("play", () => {
    playPauseVideo.innerHTML = "<i class='fa fa-pause'></i>";
    life.start();
  });

  const updatePausedState = () => {
    playPauseVideo.innerHTML = "<i class='fa fa-play'></i>";
    life.stop();
  };

  video.addEventListener("pause", updatePausedState);
  video.addEventListener("ended", updatePausedState);

  playPauseVideo.addEventListener("click", async () => {
    if (!uploadedVideo) return;

    if (video.paused || video.ended) {
      if (video.ended) {
        life.clear();
        video.currentTime = 0;
      }

      try {
        await video.play();
      } catch (error) {
        console.error("Playback failed:", error);
      }
    } else {
      video.pause();
    }
  });

  const clearVideo = document.getElementById("clearVideo");
  if (!clearVideo) throw new Error("no clear button");

  clearVideo.addEventListener("click", (): void => {
    video.pause();
    life.stop();
    life.clear();

    video.removeAttribute("src");
    video.load();

    if (videoURL) {
      URL.revokeObjectURL(videoURL);
      videoURL = null;
    }

    uploadedVideo = null;

    downloadButton.disabled = true;

    timeline.value = "0";
    timeline.disabled = true;

    videoTimestamp.textContent = "- / -";
    videoCanvas.style.visibility = "hidden";

    if (videoPlaceholder) {
      videoPlaceholder.style.display = "flex";
    }
  });

  const videoSound = document.getElementById("videoSound");
  const volumeLabel = document.getElementById("volumeLabel");
  if (!volumeLabel) throw new Error("no volume label");
  videoSound?.addEventListener("input", (event: Event): void => {
    const volume = event.target as HTMLInputElement;
    const volumeVal = Number(volume.value) / 100;
    if (volumeVal >= 0.5) {
      volumeLabel.className = "fa fa-2x fa-volume-up"
    } else if (volumeVal >= 0.01) {
      volumeLabel.className = "fa fa-2x fa-volume-down"
    } else {
      volumeLabel.className = "fa fa-2x fa-volume-off"
    }
    video.volume = volumeVal;
  });

  const exportModal = document.getElementById("exportModal") as HTMLDialogElement;
  const exportTitle = document.getElementById("exportTitle") as HTMLElement;
  const exportFileName = document.getElementById("exportFileName") as HTMLElement;
  const exportProgress = document.getElementById("exportProgress") as HTMLProgressElement;
  const exportPercent = document.getElementById("exportPercent") as HTMLElement;
  const exportStatus = document.getElementById("exportStatus") as HTMLElement;
  const exportElapsed = document.getElementById("exportElapsed") as HTMLElement;
  const exportRemaining = document.getElementById("exportRemaining") as HTMLElement;
  const exportError = document.getElementById("exportError") as HTMLElement;
  const exportNote = document.getElementById("exportNote") as HTMLElement;
  const exportDownloadLink = document.getElementById("exportDownloadLink") as HTMLAnchorElement;
  const cancelExpoort = document.getElementById("cancelExport") as HTMLButtonElement;

  let exportController: AbortController | null = null;
  let exportURL: string | null = null;

  const formatExportTime = (seconds: number): string => {
    const total = Math.max(0, Math.ceil(seconds));

    if (total < 60) {
      return `${total}s`;
    }

    const minutes = Math.floor(total / 60);
    const remaining = total % 60;

    return `${minutes}m ${remaining}s`;
  };

  downloadButton.addEventListener("click", async () => {
    if (!uploadedVideo || exportController) return;

    const file = uploadedVideo;

    const options = life.getOptions();

    const controller = new AbortController();
    exportController = controller;

    downloadButton.disabled = true;

    video.pause();
    life.stop();

    exportTitle.textContent = "Exporting video";
    exportFileName.textContent = file.name;

    exportProgress.removeAttribute("value");

    exportPercent.textContent = "0%";
    exportStatus.textContent = "Preparing video...";
    exportElapsed.textContent = "Elapsed: 0s";
    exportRemaining.textContent = "Estimating...";

    exportError.hidden = true;
    exportError.textContent = "";

    exportDownloadLink.hidden = true;

    exportNote.textContent = "Keep this tab open during export, as it is needed for local processing";

    cancelExpoort.textContent = "Cancel export";
    cancelExpoort.disabled = false;

    exportModal.showModal();
    const startTime = performance.now();
    try {
      const blob = await exportLifeVideo(
        file,
        options,
        (progress) => {
          const percent = Math.min(100, Math.floor(progress * 100));
          const elapsed = (performance.now() - startTime) / 1000;

          exportProgress.value = percent;
          exportPercent.textContent = `${percent}%`;

          exportElapsed.textContent = `Elapsed: ${formatExportTime(elapsed)}`;

          if (progress >= 1) {
            exportStatus.textContent = "Finalizing MP4..."
            exportRemaining.textContent = "Almost done";
          } else {
            exportStatus.textContent = "Processing frames...";

            if (progress > 0.03) {
              const remaining = (elapsed / progress) - elapsed;
              exportRemaining.textContent = `Remaining: ~${formatExportTime(remaining)}`
            }
          }
        },
        controller.signal
      );

      exportURL = URL.createObjectURL(blob);

      const fileName = file.name.replace(/\.[^.]+$/, "") + "-gol.mp4";
      exportDownloadLink.href = exportURL;
      exportDownloadLink.download = fileName;
      exportDownloadLink.hidden = false;

      exportDownloadLink.click();

      exportTitle.textContent = "Export complete";
      exportStatus.textContent = "Video ready";
      exportPercent.textContent = "100%";
      exportProgress.value = 100;

      const elapsed = (performance.now() - startTime) / 1000;

      exportElapsed.textContent = `Elapsed: ${formatExportTime(elapsed)}`;
      const sizeMB = blob.size / (1024*1024);
      exportRemaining.textContent = `${sizeMB.toFixed(1)} MB`
      exportNote.textContent = "Video is ready. Download should start automatically, if it did not, click Download again."
    } catch (error) {
      exportRemaining.textContent = "";

      if (controller.signal.aborted) {
        exportTitle.textContent = "Export canceled";
        exportStatus.textContent = "Cancelled";
      } else {
        console.error("Video export failed:", error);
        exportTitle.textContent = "Export failed";
        exportStatus.textContent = "Error";
        exportError.hidden = false;
        exportError.textContent = error instanceof Error ? error.message : "An unexpected export error has occured.";
        exportNote.textContent = "Try another video or browser.";
      }
    } finally {
      exportController = null;
      downloadButton.disabled = !uploadedVideo || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
      cancelExpoort.textContent = "Close";
      cancelExpoort.disabled = false;
    }
  });

  const handleExportCancel = () => {
    if (exportController) {
      exportStatus.textContent = "Cancelling...";
      exportRemaining.textContent = "";

      cancelExpoort.disabled = true;

      exportController.abort();
    } else {
      exportModal.close()
    }
  };

  cancelExpoort.addEventListener("click", handleExportCancel);
  exportModal.addEventListener("cancel", (event) => {
    event.preventDefault();
    handleExportCancel();
  });

  exportModal.addEventListener("close", () => {
    if (exportURL) {
      const url = exportURL;
      exportURL = null;
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 30000)
    }

    exportDownloadLink.removeAttribute("href");
    exportDownloadLink.hidden = true;
  })

  const randomPattern = patternNames[Math.floor(Math.random() * patternNames.length)];
  if (randomPattern) {
    selectPattern(randomPattern);
  }
}

document.addEventListener("DOMContentLoaded", init)
