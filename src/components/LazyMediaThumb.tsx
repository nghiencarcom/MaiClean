import React, { useEffect, useRef, useState } from "react";
import { Film, Image as ImageIcon, Play } from "lucide-react";
import { cleanApi } from "../api/cleanApi";

interface LazyMediaThumbProps {
  path: string;
  kind: "image" | "video";
  className?: string;
}

const MAX_CACHE_ENTRIES = 400;
const MAX_CONCURRENT_REQUESTS = 4;

const thumbCache = new Map<string, string | null>();
const inflightMap = new Map<string, Promise<string | null>>();
const pendingQueue: Array<() => void> = [];
let activeCount = 0;

function enqueueThumbLoad(path: string): Promise<string | null> {
  if (thumbCache.has(path)) {
    return Promise.resolve(thumbCache.get(path) ?? null);
  }
  const existing = inflightMap.get(path);
  if (existing) return existing;

  const promise = new Promise<string | null>((resolve) => {
    const run = () => {
      activeCount += 1;
      cleanApi
        .readImageThumbnail(path)
        .then((res) => {
          if (thumbCache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = thumbCache.keys().next().value;
            if (oldestKey !== undefined) thumbCache.delete(oldestKey);
          }
          thumbCache.set(path, res);
          resolve(res);
        })
        .catch(() => {
          resolve(null);
        })
        .finally(() => {
          activeCount = Math.max(0, activeCount - 1);
          inflightMap.delete(path);
          const next = pendingQueue.shift();
          if (next) next();
        });
    };

    if (activeCount < MAX_CONCURRENT_REQUESTS) {
      run();
    } else {
      pendingQueue.push(run);
    }
  });

  inflightMap.set(path, promise);
  return promise;
}

export const LazyMediaThumb: React.FC<LazyMediaThumbProps> = ({
  path,
  kind,
  className = "h-32 w-full",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState<boolean>(() => thumbCache.has(path));
  const [src, setSrc] = useState<string | null>(() => thumbCache.get(path) ?? null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (thumbCache.has(path)) {
      setSrc(thumbCache.get(path) ?? null);
      setInView(true);
      setLoading(false);
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const node = containerRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [path]);

  useEffect(() => {
    if (!inView) return;
    if (thumbCache.has(path)) {
      setSrc(thumbCache.get(path) ?? null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    enqueueThumbLoad(path).then((data) => {
      if (!cancelled) {
        setSrc(data);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [inView, path]);

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt={path.split(/[\\/]/).pop() ?? path}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          className={`flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 ${
            loading ? "animate-pulse" : ""
          }`}
        >
          {kind === "video" ? <Film className="w-7 h-7" /> : <ImageIcon className="w-7 h-7" />}
        </div>
      )}

      {kind === "video" && (
        <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-white text-[10px] font-medium">
          <Play className="w-2.5 h-2.5 fill-current" /> Video
        </span>
      )}
    </div>
  );
};
