"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * TVNavigationProvider
 *
 * Memberikan dukungan Spatial Navigation (D-Pad Remote) 2D yang presisi & responsif
 * untuk Google TV / Android TV di seluruh menu dan halaman Jazflix.
 * - Menggunakan bounding-box interval distance agar navigasi baris/kolom (header, navbar,
 *   player controls, grid kartu, dropdown, drawer) selalu akurat.
 * - Mendukung tombol OK / Select (DPAD_CENTER keyCode 23) dan Enter pada seluruh tombol & kartu.
 * - Mendukung auto-scroll vertikal & horizontal untuk halaman, carousel, dan panel drawer.
 */
export default function TVNavigationProvider({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const lastFocusedElRef = useRef(null);

  useEffect(() => {
    lastFocusedElRef.current = null;

    // 1. Deteksi lingkungan TV
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const isTVUserAgent = /Android.*(TV|LargeScreen)|GoogleTV|SmartTV|AFT|HbbTV|CrKey|BRAVIA/i.test(ua);
    const hasTVParam = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tv") === "1";
    const isTVStored = typeof sessionStorage !== "undefined" && sessionStorage.getItem("jazflix_tv_mode") === "true";

    const isTV = isTVUserAgent || hasTVParam || isTVStored;

    if (hasTVParam && typeof sessionStorage !== "undefined") {
      sessionStorage.setItem("jazflix_tv_mode", "true");
    }

    if (isTV) {
      document.documentElement.classList.add("tv-mode");
      document.body.classList.add("tv-mode");
    }

    // 2. Filter visibilitas elemen (termasuk memeriksa ancestor tersembunyi seperti overlay opacity-0)
    const isElementFocusable = (el) => {
      if (!el || el.disabled || el.getAttribute("tabindex") === "-1") {
        return false;
      }

      // Abaikan elemen di dalam slide Swiper yang tidak aktif
      const swiperSlide = el.closest(".swiper-slide");
      if (swiperSlide && !swiperSlide.classList.contains("swiper-slide-active")) {
        return false;
      }

      // Abaikan elemen inert atau aria-hidden
      if (el.closest("[inert]") || el.closest('[aria-hidden="true"]')) {
        return false;
      }

      // Hindari fokus ganda jika button berada di dalam link <a href>
      if (el.tagName.toLowerCase() === "button" && el.closest("a[href]")) {
        return false;
      }

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }

      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.pointerEvents === "none" ||
        parseFloat(style.opacity) <= 0.05
      ) {
        return false;
      }

      // Cek parent hingga document.body agar elemen di dalam panel/overlay opacity-0 tidak terfokus
      let parent = el.parentElement;
      while (parent && parent !== document.body && parent !== document.documentElement) {
        const pStyle = window.getComputedStyle(parent);
        if (
          pStyle.display === "none" ||
          pStyle.visibility === "hidden" ||
          parseFloat(pStyle.opacity) <= 0.05
        ) {
          return false;
        }
        parent = parent.parentElement;
      }

      return true;
    };

    const getFocusableElements = () => {
      const selectors = [
        "a[href]",
        "button:not([disabled])",
        "input:not([disabled]):not([type='hidden'])",
        "select:not([disabled])",
        "textarea:not([disabled])",
        '[tabindex="0"]:not([disabled])',
        ".tv-card",
        ".tv-focusable:not([disabled])",
      ].join(", ");

      const all = Array.from(document.querySelectorAll(selectors));
      return all.filter(isElementFocusable);
    };

    // 3. Algoritma 2D Spatial Navigation berbasis Interval Bounding-Box (W3C Spatial Nav)
    const findNextElement = (currentEl, direction) => {
      const elements = getFocusableElements();
      if (!elements.length) return null;

      if (!currentEl || currentEl === document.body || !elements.includes(currentEl)) {
        const visibleInViewport = elements.filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.bottom > 0 &&
            r.top < window.innerHeight &&
            r.right > 0 &&
            r.left < window.innerWidth
          );
        });
        return visibleInViewport[0] || elements[0];
      }

      const currentRect = currentEl.getBoundingClientRect();
      const currentCenter = {
        x: currentRect.left + currentRect.width / 2,
        y: currentRect.top + currentRect.height / 2,
      };

      const isHorizontal = direction === "ArrowLeft" || direction === "ArrowRight";
      let bestTier1 = null;
      let minTier1Score = Infinity;
      let bestTier2 = null;
      let minTier2Score = Infinity;

      elements.forEach((el) => {
        if (el === currentEl) return;

        const rect = el.getBoundingClientRect();
        const center = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };

        const dx = center.x - currentCenter.x;
        const dy = center.y - currentCenter.y;

        if (direction === "ArrowRight") {
          if (dx <= 2 || rect.right <= currentRect.right + 1) return;
          const overlap = Math.max(
            0,
            Math.min(rect.bottom, currentRect.bottom) - Math.max(rect.top, currentRect.top)
          );
          const primaryGap = Math.max(0, rect.left - currentRect.right);
          const crossGap =
            overlap > 0
              ? 0
              : Math.min(
                  Math.abs(rect.top - currentRect.bottom),
                  Math.abs(currentRect.top - rect.bottom)
                );

          if (overlap > 0) {
            const score = primaryGap + Math.abs(dy) * 0.25;
            if (score < minTier1Score) {
              minTier1Score = score;
              bestTier1 = el;
            }
          } else if (crossGap <= Math.max(currentRect.height * 1.5, Math.abs(dx) * 0.75)) {
            const score = primaryGap + crossGap * 2.5 + Math.abs(dy) * 0.5;
            if (score < minTier2Score) {
              minTier2Score = score;
              bestTier2 = el;
            }
          }
        } else if (direction === "ArrowLeft") {
          if (dx >= -2 || rect.left >= currentRect.left - 1) return;
          const overlap = Math.max(
            0,
            Math.min(rect.bottom, currentRect.bottom) - Math.max(rect.top, currentRect.top)
          );
          const primaryGap = Math.max(0, currentRect.left - rect.right);
          const crossGap =
            overlap > 0
              ? 0
              : Math.min(
                  Math.abs(rect.top - currentRect.bottom),
                  Math.abs(currentRect.top - rect.bottom)
                );

          if (overlap > 0) {
            const score = primaryGap + Math.abs(dy) * 0.25;
            if (score < minTier1Score) {
              minTier1Score = score;
              bestTier1 = el;
            }
          } else if (crossGap <= Math.max(currentRect.height * 1.5, Math.abs(dx) * 0.75)) {
            const score = primaryGap + crossGap * 2.5 + Math.abs(dy) * 0.5;
            if (score < minTier2Score) {
              minTier2Score = score;
              bestTier2 = el;
            }
          }
        } else if (direction === "ArrowDown") {
          if (dy <= 2 || rect.bottom <= currentRect.bottom + 1) return;
          const overlap = Math.max(
            0,
            Math.min(rect.right, currentRect.right) - Math.max(rect.left, currentRect.left)
          );
          const primaryGap = Math.max(0, rect.top - currentRect.bottom);
          const crossGap =
            overlap > 0
              ? 0
              : Math.min(
                  Math.abs(rect.left - currentRect.right),
                  Math.abs(currentRect.left - rect.right)
                );
          const score =
            primaryGap + crossGap * 1.4 + Math.abs(dx) * (overlap > 0 ? 0.05 : 0.3);

          if (score < minTier1Score) {
            minTier1Score = score;
            bestTier1 = el;
          }
        } else if (direction === "ArrowUp") {
          if (dy >= -2 || rect.top >= currentRect.top - 1) return;
          const overlap = Math.max(
            0,
            Math.min(rect.right, currentRect.right) - Math.max(rect.left, currentRect.left)
          );
          const primaryGap = Math.max(0, currentRect.top - rect.bottom);
          const crossGap =
            overlap > 0
              ? 0
              : Math.min(
                  Math.abs(rect.left - currentRect.right),
                  Math.abs(currentRect.left - rect.right)
                );
          const score =
            primaryGap + crossGap * 1.4 + Math.abs(dx) * (overlap > 0 ? 0.05 : 0.3);

          if (score < minTier1Score) {
            minTier1Score = score;
            bestTier1 = el;
          }
        }
      });

      if (isHorizontal) {
        return bestTier1 || bestTier2;
      }
      return bestTier1;
    };

    // 4. Centering Auto-Scroll: Menjaga card/tombol yang dipilih tetap terlihat nyaman di TV
    const smoothScrollToElement = (el) => {
      if (!el) return;
      const rect = el.getBoundingClientRect();

      // Scroll halaman hanya jika dokumen memang bisa di-scroll (hindari scroll di halaman player fullscreen)
      const isPageScrollable = document.documentElement.scrollHeight > window.innerHeight + 10;
      const isInFixedNav = Boolean(el.closest("nav.fixed"));

      if (isPageScrollable && !isInFixedNav) {
        const viewportHeight = window.innerHeight;
        const currentScrollY = window.scrollY || window.pageYOffset;
        const targetY = currentScrollY + rect.top - (viewportHeight * 0.4 - rect.height / 2);

        window.scrollTo({
          top: Math.max(0, targetY),
          behavior: "smooth",
        });
      }

      // Cek apakah elemen ada di dalam container scroll horizontal (carousel) atau vertikal (drawer/list)
      let parent = el.parentElement;
      while (parent && parent !== document.body) {
        // Jangan pernah scroll container Swiper Hero secara horizontal
        if (parent.classList.contains("swiper") || parent.classList.contains("myHero")) {
          parent.scrollLeft = 0;
          parent = parent.parentElement;
          continue;
        }

        const style = window.getComputedStyle(parent);
        const canScrollX =
          style.overflowX === "auto" ||
          style.overflowX === "scroll" ||
          parent.classList.contains("embla__viewport") ||
          parent.classList.contains("overflow-x-auto");

        if (canScrollX && parent.scrollWidth > parent.clientWidth + 4) {
          const parentRect = parent.getBoundingClientRect();
          const targetX =
            parent.scrollLeft + (rect.left - parentRect.left) - (parentRect.width / 2 - rect.width / 2);
          parent.scrollTo({
            left: Math.max(0, targetX),
            behavior: "smooth",
          });
        }

        const canScrollY =
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          parent.scrollHeight > parent.clientHeight + 4;

        if (canScrollY) {
          const parentRect = parent.getBoundingClientRect();
          const targetY =
            parent.scrollTop + (rect.top - parentRect.top) - (parentRect.height / 2 - rect.height / 2);
          parent.scrollTo({
            top: Math.max(0, targetY),
            behavior: "smooth",
          });
        }

        parent = parent.parentElement;
      }
    };

    // 5. Memberikan kelas visual & fokus pada elemen yang terpilih
    const setActiveElement = (el) => {
      if (lastFocusedElRef.current && lastFocusedElRef.current !== el) {
        lastFocusedElRef.current.classList.remove("tv-focused");
      }

      if (el) {
        el.classList.add("tv-focused");
        lastFocusedElRef.current = el;
        el.focus({ preventScroll: true });
        smoothScrollToElement(el);
      }
    };

    // 6. Tangani KeyDown dari Remote D-Pad
    const handleKeyDown = (e) => {
      // Hormati komponen spesifik (seperti player scrubber, hero swipe, modal back) yang sudah menangani event
      if (e.defaultPrevented) return;

      const key = e.key;
      const keyCode = e.keyCode;
      const activeEl = document.activeElement;
      const activeTag = activeEl?.tagName?.toLowerCase();

      // Tombol OK / Select (DPAD_CENTER keyCode 23) pada Android TV / Google TV
      if (key === "Select" || keyCode === 23) {
        if (activeEl && activeEl !== document.body) {
          e.preventDefault();
          activeEl.click();
          return;
        }
      }

      // Tombol Enter pada elemen custom non-native (misal div[role="button"] atau div.tv-card)
      if ((key === "Enter" || keyCode === 13) && activeEl && activeEl !== document.body) {
        const isNativeInteractive = ["a", "button", "input", "select", "textarea"].includes(activeTag);
        if (!isNativeInteractive && (activeEl.getAttribute("role") === "button" || activeEl.classList.contains("tv-card"))) {
          e.preventDefault();
          activeEl.click();
          return;
        }
      }

      // D-Pad Directional Keys
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) {
        // Biarkan textarea menggunakan semua panah untuk edit multi-baris
        if (activeTag === "textarea") {
          return;
        }

        // Pada input teks/range: biarkan ArrowLeft/ArrowRight menggerakkan kursor/slider,
        // namun izinkan ArrowUp/ArrowDown keluar dari input agar user TV tidak terjebak!
        if (activeTag === "input") {
          const inputType = (activeEl?.type || "text").toLowerCase();
          if (
            ["text", "search", "email", "password", "url", "number", "range"].includes(inputType) &&
            (key === "ArrowLeft" || key === "ArrowRight")
          ) {
            return;
          }
        }

        const nextEl = findNextElement(activeEl, key);
        if (nextEl) {
          e.preventDefault();
          setActiveElement(nextEl);
        } else if (key === "ArrowUp" && (window.scrollY || window.pageYOffset) > 15) {
          // Jika tidak ada elemen lagi di atas dan halaman belum mentok di atas,
          // gulir ke paling atas layar agar navbar muncul dan terima fokus
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
          setTimeout(() => {
            const firstNavEl = document.querySelector("nav a[href], nav button");
            if (firstNavEl && isElementFocusable(firstNavEl)) {
              setActiveElement(firstNavEl);
            }
          }, 250);
        }
        return;
      }

      // Tombol Back di Remote Google TV
      if (key === "Escape" || key === "GoBack" || keyCode === 4 || keyCode === 27) {
        if (activeEl && activeEl !== document.body) {
          activeEl.blur();
        }
        if (window.history.length > 1) {
          e.preventDefault();
          router.back();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    // Saat fokus berpindah secara natural (misal klik mouse atau programatik)
    const handleFocusIn = (e) => {
      if (e.target && e.target !== document.body) {
        if (lastFocusedElRef.current && lastFocusedElRef.current !== e.target) {
          lastFocusedElRef.current.classList.remove("tv-focused");
        }
        e.target.classList.add("tv-focused");
        lastFocusedElRef.current = e.target;
        smoothScrollToElement(e.target);
      }
    };

    const handleFocusOut = (e) => {
      if (!e.relatedTarget && lastFocusedElRef.current) {
        lastFocusedElRef.current.classList.remove("tv-focused");
        lastFocusedElRef.current = null;
      }
    };

    window.addEventListener("focusin", handleFocusIn);
    window.addEventListener("focusout", handleFocusOut);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("focusin", handleFocusIn);
      window.removeEventListener("focusout", handleFocusOut);
    };
  }, [router, pathname]);

  return <>{children}</>;
}
