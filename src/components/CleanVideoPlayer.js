"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

function formatTime(seconds) {
  if (isNaN(seconds) || seconds === null) return "00:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function extractDriveId(url) {
  if (!url) return null;
  if (/^[a-zA-Z0-9_-]{25,50}$/.test(url.trim())) {
    return url.trim();
  }
  const patterns = [
    /\/d\/([^/?]+)/,
    /id=([^&/?]+)/,
    /\/file\/([^/?]+)/,
    /\/open\?id=([^&/?]+)/,
  ];
  for (const p of patterns) {
    const match = url.match(p);
    if (match) return match[1];
  }
  return null;
}

export default function CleanVideoPlayer({
  title = "Film",
  backUrl = "/",
  videoUrl = "",
  subTitle = "",
}) {
  const router = useRouter();
  const videoRef = useRef(null);
  const containerRef = useRef(null);
  const controlsTimeoutRef = useRef(null);
  const playBtnRef = useRef(null);
  const topBackLinkRef = useRef(null);
  const embedSwitchBtnRef = useRef(null);
  const playerSwitchBtnRef = useRef(null);
  const errorEmbedBtnRef = useRef(null);
  const speedBtnRef = useRef(null);
  const speedMenuRef = useRef(null);
  const pendingFocusTargetRef = useRef(null);

  const isDrive =
    videoUrl &&
    (videoUrl.includes("drive.google.com") || videoUrl.includes("docs.google.com"));
  const driveId = isDrive ? extractDriveId(videoUrl) : null;

  // Stream source url: if Drive, stream through our clean API proxy; else direct url
  const streamSrc = isDrive && driveId
    ? `/api/stream/gdrive?fileId=${driveId}`
    : videoUrl;

  // Direct download / Google Drive web view URL
  const downloadUrl = isDrive && driveId
    ? `https://drive.google.com/file/d/${driveId}/view`
    : videoUrl || null;

  // Player mode: 'clean' (default HTML5 Jazflix player) or 'embed' (Drive iframe fallback)
  const [playerMode, setPlayerMode] = useState("clean");

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  // Auto-hide controls timer (5s agar nyaman navigasi D-Pad di TV)
  const resetControlsTimeout = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    if (isPlaying && !showSpeedMenu) {
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
        setShowSpeedMenu(false);
        // Lepas fokus dari tombol tersembunyi agar penekanan D-Pad berikutnya membangunkan UI
        if (
          document.activeElement &&
          containerRef.current?.contains(document.activeElement)
        ) {
          document.activeElement.blur();
        }
      }, 5000);
    }
  }, [isPlaying, showSpeedMenu]);

  // Sinkronkan timer auto-hide saat status play/pause atau speed menu berubah
  useEffect(() => {
    if (showControls) {
      resetControlsTimeout();
    }
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [isPlaying, showSpeedMenu, showControls, resetControlsTimeout]);

  // Eksekusi fokus tertunda tepat setelah React menghapus atribut inert saat kontrol muncul
  useEffect(() => {
    if (showControls && pendingFocusTargetRef.current) {
      const target = pendingFocusTargetRef.current;
      pendingFocusTargetRef.current = null;
      if (target === "top") {
        (embedSwitchBtnRef.current || topBackLinkRef.current || playBtnRef.current)?.focus();
      } else if (target === "bottom") {
        playBtnRef.current?.focus();
      }
    }
  }, [showControls]);

  // Auto-fokus elemen yang tepat saat mode player / error / speed menu berubah
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (playerMode === "embed") {
        playerSwitchBtnRef.current?.focus();
      } else if (hasError) {
        errorEmbedBtnRef.current?.focus();
      } else if (
        typeof document !== "undefined" &&
        document.documentElement.classList.contains("tv-mode") &&
        (!document.activeElement || document.activeElement === document.body)
      ) {
        playBtnRef.current?.focus();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [playerMode, hasError]);

  useEffect(() => {
    if (showSpeedMenu && speedMenuRef.current) {
      const activeSpeedBtn =
        speedMenuRef.current.querySelector('[data-active="true"]') ||
        speedMenuRef.current.querySelector("button");
      activeSpeedBtn?.focus();
    }
  }, [showSpeedMenu]);

  // Handle Play / Pause
  const togglePlay = useCallback(() => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch((err) => console.log("Play interrupted:", err));
    } else {
      videoRef.current.pause();
      setIsPlaying(false);
    }
    resetControlsTimeout();
  }, [resetControlsTimeout]);

  // Handle Seek
  const handleSeek = (e) => {
    if (!videoRef.current || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = (e.clientX - rect.left) / rect.width;
    const seekTime = Math.max(0, Math.min(pos * duration, duration));
    videoRef.current.currentTime = seekTime;
    setCurrentTime(seekTime);
    resetControlsTimeout();
  };

  // Skip 10 seconds forward / backward
  const skipTime = useCallback((seconds) => {
    if (!videoRef.current) return;
    const newTime = Math.max(0, Math.min(videoRef.current.currentTime + seconds, duration));
    videoRef.current.currentTime = newTime;
    setCurrentTime(newTime);
    resetControlsTimeout();
  }, [duration, resetControlsTimeout]);

  // Double tap on mobile to skip
  const handleTap = (e) => {
    resetControlsTimeout();
  };

  // Handle Volume Change
  const handleVolumeChange = (e) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const toggleMute = useCallback(() => {
    if (!videoRef.current) return;
    const newMute = !isMuted;
    videoRef.current.muted = newMute;
    setIsMuted(newMute);
    if (!newMute && volume === 0) {
      setVolume(0.5);
      videoRef.current.volume = 0.5;
    }
  }, [isMuted, volume]);

  // Handle Fullscreen Toggle
  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        if (containerRef.current.requestFullscreen) {
          await containerRef.current.requestFullscreen();
        } else if (containerRef.current.webkitRequestFullscreen) {
          await containerRef.current.webkitRequestFullscreen();
        }
        setIsFullscreen(true);
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        }
        setIsFullscreen(false);
      }
    } catch (err) {
      console.error("Fullscreen error:", err);
    }
  };

  // Picture in Picture
  const togglePiP = async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.error("PiP error:", err);
    }
  };

  // Handle Speed Change
  const changeSpeed = (rate) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setShowSpeedMenu(false);
    requestAnimationFrame(() => speedBtnRef.current?.focus());
  };

  // Sync fullscreen change event
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    document.addEventListener("webkitfullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
      document.removeEventListener("webkitfullscreenchange", handleFsChange);
    };
  }, []);

  // Cleanup video buffers & memory on unmount (essential for Android TV 2GB RAM)
  useEffect(() => {
    const videoEl = videoRef.current;
    const timeoutId = controlsTimeoutRef.current;
    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.removeAttribute("src");
          videoEl.load();
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    };
  }, []);

  // Keyboard & TV Remote Control Shortcuts (Terintegrasi penuh dengan TVNavigationProvider D-Pad)
  useEffect(() => {
    const handleBackAction = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (showSpeedMenu) {
        setShowSpeedMenu(false);
        requestAnimationFrame(() => speedBtnRef.current?.focus());
      } else if (document.fullscreenElement) {
        toggleFullscreen();
      } else if (backUrl) {
        router.push(backUrl);
      } else {
        router.back();
      }
    };

    const handleKeyDown = (e) => {
      const activeEl = document.activeElement;
      const activeTag = activeEl?.tagName?.toLowerCase();
      if (activeTag === "textarea" || (activeTag === "input" && activeEl?.type !== "range")) {
        return;
      }

      const key = e.key ? e.key.toLowerCase() : "";
      const keyCode = e.keyCode;
      const isArrow = ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key);
      const isEnterOrSelect =
        key === "enter" || key === "select" || keyCode === 13 || keyCode === 23;
      const isBack =
        key === "escape" || key === "goback" || keyCode === 4 || keyCode === 27;

      // 1. Tombol Back / Escape selalu ditangani terlebih dahulu
      if (isBack) {
        handleBackAction(e);
        return;
      }

      // 2. Pada mode Embed atau Error Modal: jangan bajak D-Pad / Enter agar semua tombol (Kembali, Download, Player, Buka Mode Embed) bisa diklik normal
      if (playerMode === "embed" || hasError) {
        if ((key === "select" || keyCode === 23) && activeEl && activeEl !== document.body) {
          e.preventDefault();
          activeEl.click();
        }
        return;
      }

      const isInteractiveFocused = Boolean(
        activeEl &&
          activeEl !== document.body &&
          activeEl !== videoRef.current &&
          activeEl.matches(
            'a, button, input, select, textarea, [role="button"], [role="slider"], [tabindex="0"]'
          )
      );
      const isScrubberFocused = activeEl?.getAttribute("data-tv-scrubber") === "true";

      // 3. Saat kontrol player sedang tersembunyi (mode layar penuh menonton)
      if (!showControls) {
        if (key === "arrowup") {
          e.preventDefault();
          pendingFocusTargetRef.current = "top";
          resetControlsTimeout();
          return;
        }
        if (key === "arrowdown") {
          e.preventDefault();
          pendingFocusTargetRef.current = "bottom";
          resetControlsTimeout();
          return;
        }
        if (key === "arrowleft") {
          e.preventDefault();
          skipTime(-10);
          return;
        }
        if (key === "arrowright") {
          e.preventDefault();
          skipTime(10);
          return;
        }
        if (isEnterOrSelect || key === " ") {
          e.preventDefault();
          togglePlay();
          return;
        }
      }

      // 4. Saat kontrol player TERLIHAT: perpanjang timer auto-hide setiap kali D-Pad ditekan
      if (isArrow || isEnterOrSelect) {
        resetControlsTimeout();
      }

      // 5. Jika user sedang fokus di tombol / link (Download, Embed, Kembali, Play, Speed, Fullscreen, dll)
      if (isInteractiveFocused) {
        // Khusus Scrubber bar: Kiri/Kanan untuk seek 10 detik, Enter untuk play/pause, Atas/Bawah bebas pindah ke Top/Bottom bar
        if (isScrubberFocused) {
          if (key === "arrowleft") {
            e.preventDefault();
            skipTime(-10);
            return;
          }
          if (key === "arrowright") {
            e.preventDefault();
            skipTime(10);
            return;
          }
          if (isEnterOrSelect || key === " ") {
            e.preventDefault();
            togglePlay();
            return;
          }
          return;
        }

        // Untuk tombol/link biasa: JANGAN bajak Arrow keys (biarkan TVNavigationProvider pindah fokus)
        // dan JANGAN bajak Enter (biarkan klik tombol/link bekerja native!)
        if (isArrow) {
          return;
        }
        if (key === "select" || keyCode === 23) {
          e.preventDefault();
          activeEl.click();
          return;
        }
        if (key === "enter" || keyCode === 13) {
          return;
        }
      }

      // 6. Jika belum ada tombol yang difokuskan saat kontrol terlihat:
      // Arrow keys langsung diteruskan ke TVNavigationProvider untuk memfokuskan tombol kontrol
      if (isArrow) {
        return;
      }

      // 7. Shortcut media remote & keyboard desktop (tidak mengganggu navigasi tombol)
      switch (key) {
        case " ":
        case "k":
        case "mediaplaypause":
          if (!isInteractiveFocused || key !== " ") {
            e.preventDefault();
            togglePlay();
          }
          break;
        case "enter":
        case "select":
          if (!isInteractiveFocused) {
            e.preventDefault();
            togglePlay();
          }
          break;
        case "mediaplay":
          e.preventDefault();
          if (videoRef.current && videoRef.current.paused) togglePlay();
          break;
        case "mediapause":
        case "mediastop":
          e.preventDefault();
          if (videoRef.current && !videoRef.current.paused) togglePlay();
          break;
        case "j":
        case "mediarewind":
          e.preventDefault();
          skipTime(-10);
          break;
        case "l":
        case "mediafastforward":
          e.preventDefault();
          skipTime(10);
          break;
        case "f":
          e.preventDefault();
          toggleFullscreen();
          break;
        case "m":
          e.preventDefault();
          toggleMute();
          break;
        default:
          break;
      }
    };

    // Pasang di document agar berjalan sebelum listener window di TVNavigationProvider
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    togglePlay,
    showSpeedMenu,
    showControls,
    playerMode,
    hasError,
    backUrl,
    router,
    skipTime,
    toggleMute,
    resetControlsTimeout,
  ]);

  // Video Time Update & Buffer
  const onTimeUpdate = () => {
    if (!videoRef.current) return;
    setCurrentTime(videoRef.current.currentTime);

    // Calculate buffered range
    if (videoRef.current.buffered.length > 0) {
      try {
        const bufferedEnd = videoRef.current.buffered.end(
          videoRef.current.buffered.length - 1
        );
        if (duration > 0) {
          setBuffered((bufferedEnd / duration) * 100);
        }
      } catch (e) {}
    }
  };

  const onLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
      setIsLoading(false);
      // Autoplay
      videoRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  // Embed URL for Google Drive fallback
  const driveEmbedUrl = isDrive && driveId
    ? `https://drive.google.com/file/d/${driveId}/preview?autoplay=1`
    : videoUrl;

  return (
    <div
      ref={containerRef}
      onMouseMove={resetControlsTimeout}
      onFocusCapture={resetControlsTimeout}
      onClick={handleTap}
      className="w-full h-screen bg-black overflow-hidden relative select-none flex flex-col justify-between"
    >
      {/* Fallback Mode: Google Drive iframe Embed */}
      {playerMode === "embed" ? (
        <div className="w-full h-full relative">
          {/* Header Switcher Bar */}
          <div className="absolute top-4 left-4 right-4 z-50 flex items-center justify-between gap-2">
            <Link
              href={backUrl}
              className="tv-focusable px-3.5 py-2 bg-black/80 hover:bg-black text-white rounded-xl text-xs backdrop-blur-md flex items-center gap-2 border border-zinc-800 transition flex-shrink-0 outline-none focus:ring-2 focus:ring-red-500"
            >
              <i className="fa-solid fa-arrow-left" />
              <span>Kembali</span>
            </Link>

            <div className="flex items-center gap-2 flex-shrink-0">
              {downloadUrl && (
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={!isDrive}
                  className="tv-focusable px-3.5 py-2 bg-black/80 hover:bg-zinc-800 text-zinc-300 hover:text-white rounded-xl text-xs backdrop-blur-md flex items-center gap-1.5 border border-zinc-800 transition shadow-sm outline-none focus:ring-2 focus:ring-red-500"
                  title={isDrive ? "Buka file di Google Drive / Download di tab baru" : "Download Video"}
                >
                  <i className="fa-solid fa-download text-[11px] text-emerald-400" />
                  <span>Download</span>
                </a>
              )}
              <button
                ref={playerSwitchBtnRef}
                type="button"
                onClick={() => {
                  setHasError(false);
                  setIsLoading(true);
                  setPlayerMode("clean");
                }}
                className="tv-focusable px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-lg shadow-red-950/60 cursor-pointer outline-none focus:ring-2 focus:ring-white"
                title="Ganti ke Jazflix Player"
              >
                <i className="fa-solid fa-play text-[10px]" />
                <span>Player</span>
              </button>
            </div>
          </div>

          <iframe
            src={driveEmbedUrl}
            tabIndex={-1}
            className="w-full h-full"
            allow="autoplay; fullscreen"
            allowFullScreen
            style={{ border: 0 }}
          />
        </div>
      ) : (
        /* Clean Custom Player */
        <div className="relative w-full h-full flex items-center justify-center bg-black">
          {/* Main Video Element: playsInline prevents mobile browser from hijacking controls */}
          <video
            ref={videoRef}
            src={streamSrc}
            playsInline
            webkit-playsinline="true"
            x5-playsinline="true"
            className="w-full h-full object-contain cursor-pointer"
            onClick={togglePlay}
            onTimeUpdate={onTimeUpdate}
            onLoadedMetadata={onLoadedMetadata}
            onWaiting={() => setIsLoading(true)}
            onPlaying={() => {
              setIsLoading(false);
              setIsPlaying(true);
            }}
            onPause={() => setIsPlaying(false)}
            onError={() => {
              setIsLoading(false);
              setHasError(true);
            }}
          />

          {/* Loading Spinner */}
          {isLoading && !hasError && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 pointer-events-none z-20">
              <i className="fa-solid fa-spinner fa-spin text-4xl text-red-500" />
            </div>
          )}

          {/* Stream Error Notification & Fallback Prompt */}
          {hasError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/90 p-6 z-40 text-center">
              <i className="fa-solid fa-triangle-exclamation text-4xl text-yellow-500 mb-3" />
              <h3 className="text-lg font-bold text-white mb-2">Kendala Pemutaran Langsung</h3>
              <p className="text-xs text-zinc-400 max-w-md mb-6 leading-relaxed">
                Server Google Drive membatasi akses streaming langsung untuk file ini. Anda dapat tetap menonton film menggunakan Mode Embed Google Drive.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  ref={errorEmbedBtnRef}
                  type="button"
                  onClick={() => setPlayerMode("embed")}
                  className="tv-focusable px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-lg shadow-red-950/60 transition cursor-pointer flex items-center gap-2 outline-none focus:ring-2 focus:ring-white"
                >
                  <i className="fa-solid fa-play" />
                  <span>Buka Mode Embed</span>
                </button>
                {downloadUrl && (
                  <a
                    href={downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tv-focusable px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-xs font-semibold transition flex items-center gap-2 outline-none focus:ring-2 focus:ring-red-500"
                  >
                    <i className="fa-solid fa-download text-emerald-400" />
                    <span>Download / Buka Drive</span>
                  </a>
                )}
                <Link
                  href={backUrl}
                  className="tv-focusable px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition outline-none focus:ring-2 focus:ring-red-500"
                >
                  Kembali
                </Link>
              </div>
            </div>
          )}

          {/* Center Play Button Overlay on Pause */}
          {!isPlaying && !isLoading && !hasError && (
            <div
              onClick={togglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/40 z-10 cursor-pointer transition-opacity"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-red-600/90 hover:bg-red-600 text-white flex items-center justify-center shadow-2xl shadow-red-950/80 transition-transform transform hover:scale-110">
                <i className="fa-solid fa-play text-xl sm:text-2xl ml-1" />
              </div>
            </div>
          )}

          {/* Top Bar Overlay */}
          <div
            aria-hidden={!showControls || hasError}
            inert={!showControls || hasError}
            className={`absolute top-0 left-0 right-0 p-4 sm:p-6 bg-gradient-to-b from-black/90 via-black/40 to-transparent z-30 transition-opacity duration-300 flex items-center justify-between gap-3 ${
              showControls && !hasError ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            <div className="flex items-center gap-3 min-w-0 mr-2">
              <Link
                ref={topBackLinkRef}
                href={backUrl}
                className="tv-focusable px-3 py-1.5 rounded-xl bg-black/60 hover:bg-zinc-800 text-white text-xs border border-zinc-700/60 backdrop-blur-md flex items-center gap-2 transition flex-shrink-0 cursor-pointer outline-none focus:ring-2 focus:ring-red-500"
              >
                <i className="fa-solid fa-arrow-left text-[11px]" />
                <span className="hidden sm:inline">Kembali</span>
              </Link>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold text-white truncate leading-tight">
                  {title}
                </h1>
                {subTitle && (
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">{subTitle}</p>
                )}
              </div>
            </div>

            {/* Action buttons: Download & Embed Switch */}
            <div className="flex items-center gap-2 flex-shrink-0">
              {downloadUrl && (
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={!isDrive}
                  className="tv-focusable px-3 py-1.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs border border-zinc-700/60 backdrop-blur-md transition cursor-pointer flex items-center gap-1.5 shadow-sm outline-none focus:ring-2 focus:ring-red-500"
                  title={isDrive ? "Buka file di Google Drive / Download di tab baru" : "Download Video"}
                >
                  <i className="fa-solid fa-download text-[11px] text-emerald-400" />
                  <span>Download</span>
                </a>
              )}

              {isDrive && (
                <button
                  ref={embedSwitchBtnRef}
                  type="button"
                  onClick={() => setPlayerMode("embed")}
                  className="tv-focusable px-3 py-1.5 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs border border-zinc-700/60 backdrop-blur-md transition cursor-pointer flex items-center gap-1.5 outline-none focus:ring-2 focus:ring-red-500"
                  title="Ganti ke Mode Embed Google Drive"
                >
                  <i className="fa-brands fa-google-drive text-[11px] text-yellow-400" />
                  <span>Embed</span>
                </button>
              )}
            </div>
          </div>

          {/* Bottom Player Controls Overlay */}
          <div
            aria-hidden={!showControls || hasError}
            inert={!showControls || hasError}
            className={`absolute bottom-0 left-0 right-0 p-4 sm:p-6 bg-gradient-to-t from-black/95 via-black/60 to-transparent z-30 transition-opacity duration-300 space-y-2 sm:space-y-3 ${
              showControls && !hasError ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            {/* Scrubber Progress Bar (D-Pad Left/Right untuk seek 10 detik) */}
            <div
              role="slider"
              tabIndex={0}
              data-tv-scrubber="true"
              aria-label="Progress pemutaran video"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuenow={Math.round(currentTime || 0)}
              className="tv-focusable relative w-full h-3 sm:h-4 group/progress cursor-pointer flex items-center rounded-full px-0.5 outline-none focus:ring-2 focus:ring-red-500"
              onClick={handleSeek}
            >
              {/* Background Track */}
              <div className="w-full h-1 sm:h-1.5 bg-zinc-800 rounded-full overflow-hidden relative">
                {/* Buffered Bar */}
                <div
                  className="absolute top-0 bottom-0 left-0 bg-zinc-600 transition-all duration-200"
                  style={{ width: `${buffered}%` }}
                />
                {/* Played Progress Bar */}
                <div
                  className="absolute top-0 bottom-0 left-0 bg-red-600 rounded-full"
                  style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
                />
              </div>

              {/* Scrubber Handle */}
              <div
                className="absolute w-3.5 h-3.5 sm:w-4 sm:h-4 bg-white rounded-full shadow-md -translate-x-1/2 scale-0 group-hover/progress:scale-100 group-focus/progress:scale-100 transition-transform pointer-events-none"
                style={{ left: `${duration ? (currentTime / duration) * 100 : 0}%` }}
              />
            </div>

            {/* Control Buttons Bar */}
            <div className="flex items-center justify-between gap-3 text-white text-xs sm:text-sm">
              {/* Left Controls */}
              <div className="flex items-center gap-2 sm:gap-4">
                {/* Play/Pause */}
                <button
                  ref={playBtnRef}
                  type="button"
                  onClick={togglePlay}
                  className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-white outline-none focus:ring-2 focus:ring-red-500"
                  title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                >
                  <i
                    className={`fa-solid ${isPlaying ? "fa-pause" : "fa-play"} text-sm sm:text-base`}
                  />
                </button>

                {/* 10s Rewind */}
                <button
                  type="button"
                  onClick={() => skipTime(-10)}
                  className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-zinc-300 hover:text-white outline-none focus:ring-2 focus:ring-red-500"
                  title="Mundur 10 detik"
                >
                  <i className="fa-solid fa-rotate-left text-xs sm:text-sm" />
                </button>

                {/* 10s Fast-Forward */}
                <button
                  type="button"
                  onClick={() => skipTime(10)}
                  className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-zinc-300 hover:text-white outline-none focus:ring-2 focus:ring-red-500"
                  title="Maju 10 detik"
                >
                  <i className="fa-solid fa-rotate-right text-xs sm:text-sm" />
                </button>

                {/* Volume & Mute */}
                <div className="flex items-center gap-1.5 group/vol">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-zinc-300 hover:text-white outline-none focus:ring-2 focus:ring-red-500"
                    title={isMuted ? "Unmute (M)" : "Mute (M)"}
                  >
                    <i
                      className={`fa-solid ${
                        isMuted || volume === 0
                          ? "fa-volume-xmark text-red-500"
                          : volume < 0.5
                          ? "fa-volume-low"
                          : "fa-volume-high"
                      } text-xs sm:text-sm`}
                    />
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={isMuted ? 0 : volume}
                    onChange={handleVolumeChange}
                    aria-label="Volume"
                    className="tv-focusable w-14 sm:w-20 h-1 accent-red-600 bg-zinc-700 rounded-lg cursor-pointer hidden sm:block"
                  />
                </div>

                {/* Time Display */}
                <div className="text-[11px] sm:text-xs text-zinc-400 font-mono tracking-tight ml-1">
                  <span className="text-white">{formatTime(currentTime)}</span>
                  <span className="mx-1 text-zinc-600">/</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Right Controls */}
              <div className="flex items-center gap-1.5 sm:gap-3">
                {/* Playback Speed Menu */}
                <div className="relative">
                  <button
                    ref={speedBtnRef}
                    type="button"
                    onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                    className="tv-focusable px-2 py-1 rounded-md hover:bg-white/10 text-xs font-semibold text-zinc-300 hover:text-white transition cursor-pointer outline-none focus:ring-2 focus:ring-red-500"
                    title="Kecepatan Pemutaran"
                  >
                    {playbackRate}x
                  </button>

                  {showSpeedMenu && (
                    <div
                      ref={speedMenuRef}
                      className="absolute bottom-10 right-0 bg-zinc-900 border border-zinc-800 rounded-xl py-1.5 w-28 shadow-2xl z-50 text-xs flex flex-col"
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          data-active={playbackRate === rate ? "true" : "false"}
                          onClick={() => changeSpeed(rate)}
                          className={`tv-focusable px-3 py-1.5 text-left hover:bg-white/10 transition cursor-pointer outline-none focus:bg-red-600 focus:text-white ${
                            playbackRate === rate ? "text-red-500 font-bold" : "text-zinc-300"
                          }`}
                        >
                          {rate === 1 ? "1x (Normal)" : `${rate}x`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Download Button */}
                {downloadUrl && (
                  <a
                    href={downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={!isDrive}
                    className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-zinc-300 hover:text-white outline-none focus:ring-2 focus:ring-red-500"
                    title={isDrive ? "Buka file di Google Drive / Download di tab baru" : "Download Video"}
                  >
                    <i className="fa-solid fa-download text-xs" />
                  </a>
                )}

                {/* Picture in Picture */}
                <button
                  type="button"
                  onClick={togglePiP}
                  className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-zinc-300 hover:text-white hidden sm:flex outline-none focus:ring-2 focus:ring-red-500"
                  title="Picture in Picture"
                >
                  <i className="fa-solid fa-up-right-from-square text-xs" />
                </button>

                {/* Fullscreen Toggle */}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="tv-focusable w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center transition cursor-pointer text-zinc-300 hover:text-white outline-none focus:ring-2 focus:ring-red-500"
                  title="Layar Penuh (F)"
                >
                  <i
                    className={`fa-solid ${
                      isFullscreen ? "fa-compress" : "fa-expand"
                    } text-xs sm:text-sm`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
