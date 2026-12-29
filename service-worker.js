// Bowling Performance Pro
// Offline Service Worker - Version 1

const CACHE_NAME = "bowling-coach-v3";

const APP_FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./analysis.js",
  "./poseTracker.js",
  "./ball.js",
  "./manifest.json",
  "./bowling-banner.png",
  "./icon-192.png",
  "./icon-512.png",
  "./ai-bundle.js",
  "./models/movenet/model.json",
  "./models/movenet/group1-shard1of2.bin",
  "./models/movenet/group1-shard2of2.bin"
];

// Install and cache application files
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_FILES);
    })
  );
});

// Remove outdated application caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) => {
      return Promise.all(
        names
          .filter((name) =>
            name.startsWith("bowling-coach-") &&
            name !== CACHE_NAME
          )
          .map((name) => caches.delete(name))
      );
    })
  );
});

// Load cached files when offline
self.addEventListener("fetch", (event) => {
  if (
    event.request.method !== "GET" ||
    new URL(event.request.url).origin !== self.location.origin
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(() => {
      return caches.match(event.request);
    })
  );
});
