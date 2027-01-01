// ==UserScript==
// @name         AxentHost Ad-Block Section Remover
// @namespace    __NAMESPACE__
// @version      0.1
// @description  Removes the AxentHost ad-block warning and suppresses known detection probes.
// @author       __AUTHOR__
// @match        https://app.axenthost.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  "use strict";

  // Unknown values: fill these in later if needed.
  const TARGET_HOST = ""; // Example: "axenthost.com"
  const AD_BLOCK_SELECTOR = "";

  if (TARGET_HOST) {
    const host = location.hostname.replace(/^www\./, "");
    if (!host.endsWith(TARGET_HOST.replace(/^www\./, ""))) return;
  }

  const fallbackSelector =
    ".adblock-state, [class*='adblock-state'], [class*='ad-block'], " +
    "[class*='AdBlock'], [class*='adBlocker']";
  const selector = AD_BLOCK_SELECTOR
    ? `${AD_BLOCK_SELECTOR}, ${fallbackSelector}`
    : fallbackSelector;

  const originalDocumentAddEventListener = Document.prototype.addEventListener;
  Document.prototype.addEventListener = function (type, listener, options) {
    const result = originalDocumentAddEventListener.call(
      this,
      type,
      listener,
      options,
    );
    if (this === document && type === "nitroAds.createAd") {
      setTimeout(() => document.dispatchEvent(new Event(type)), 0);
    }
    return result;
  };

  const adProbeClasses = [
    "pub_300x250",
    "pub_300x250m",
    "pub_728x90",
    "text-ad",
  ];

  const originalGetAttribute = Element.prototype.getAttribute;
  Element.prototype.getAttribute = function (name) {
    if (this === document.body && name.toLowerCase() === "abp") return null;
    return originalGetAttribute.call(this, name);
  };

  const originalAppendChild = Node.prototype.appendChild;
  Node.prototype.appendChild = function (child) {
    if (
      child instanceof HTMLElement &&
      adProbeClasses.some((className) => child.classList.contains(className))
    ) {
      Object.defineProperties(child, {
        offsetParent: { configurable: true, get: () => document.body },
        offsetHeight: { configurable: true, get: () => 1 },
        offsetWidth: { configurable: true, get: () => 1 },
        offsetLeft: { configurable: true, get: () => 1 },
        offsetTop: { configurable: true, get: () => 1 },
        clientHeight: { configurable: true, get: () => 1 },
        clientWidth: { configurable: true, get: () => 1 },
      });
    }
    return originalAppendChild.call(this, child);
  };

  // Keep known ad probe containers in a normal visible state.
  const originalGetComputedStyle = window.getComputedStyle;
  window.getComputedStyle = function (element, pseudoElt) {
    const styles = originalGetComputedStyle.call(window, element, pseudoElt);
    if (
      element &&
      (element.id === "ad-horizontal-top" ||
        element.classList?.contains("adblock-bait") ||
        adProbeClasses.some((className) =>
          element.classList?.contains(className),
        ))
    ) {
      return new Proxy(styles, {
        get(target, key) {
          if (key === "getPropertyValue") {
            return (property) => {
              if (property === "display") return "block";
              if (property === "visibility") return "visible";
              return target.getPropertyValue(property);
            };
          }
          return target[key];
        },
      });
    }
    return styles;
  };

  // Remove bait DOM attributes/elements and the warning UI.
  const ensureAdProbeContainer = () => {
    if (!document.body || document.getElementById("ad-horizontal-top")) return;
    const container = document.createElement("div");
    container.id = "ad-horizontal-top";
    container.setAttribute("aria-hidden", "true");
    container.style.cssText =
      "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
    document.body.appendChild(container);
  };

  const removeDetectionArtifacts = () => {
    ensureAdProbeContainer();
    document.querySelectorAll("[abp]").forEach((element) => {
      element.removeAttribute("abp");
    });
    document
      .querySelectorAll(
        ".text-ad, .textAd, " +
          ".text_ad, .text_ads, .text-ads, .text-ad-links, .ad-text, " +
          ".adSense, .adBlock, .adContent, .adBanner",
      )
      .forEach((element) => element.remove());
    document.querySelectorAll(selector).forEach((element) => element.remove());
  };

  document.documentElement &&
    document.documentElement.setAttribute("data-adblock-remover", "active");

  const observer = new MutationObserver(removeDetectionArtifacts);
  if (document.documentElement) {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  }

  document.addEventListener("DOMContentLoaded", removeDetectionArtifacts);

  const style = document.createElement("style");
  style.textContent = `
    ${selector} {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
      min-height: 0 !important;
      height: 0 !important;
      overflow: hidden !important;
    }
  `;
  (document.head || document.documentElement)?.appendChild(style);

  // Suppress the known Nitro Ads blocker probe.
  window.nitroAds = window.nitroAds || {
    queue: ["dumb"],
    loaded: true,
    createAd() {
      return Promise.resolve();
    },
    addUserToken() {},
  };
  if (!Array.isArray(window.nitroAds.queue)) {
    window.nitroAds.queue = [];
  }
  if (!window.nitroAds.queue.includes("dumb")) {
    window.nitroAds.queue.push("dumb");
  }

  // Make known ad/detection requests appear successful to the app.
  const blockedProbeHosts = [
    "m.stripe.com",
    "static.cloudflareinsights.com",
    "pagead2.googlesyndication.com",
    "s.nitropay.com",
  ];

  const imageSrcDescriptor = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "src",
  );
  if (imageSrcDescriptor?.set) {
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...imageSrcDescriptor,
      set(value) {
        const url = String(value);
        imageSrcDescriptor.set.call(
          this,
          url.includes("https://s.nitropay.com/1.gif")
            ? "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="
            : value,
        );
      },
    });
  }

  if (window.fetch) {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      let url = "";
      try {
        url =
          typeof input === "string"
            ? input
            : input instanceof Request
              ? input.url
              : String(input);
      } catch {
        url = "";
      }

      if (
        blockedProbeHosts.some((host) => url.includes(host)) ||
        url.includes("just-detect-adblock")
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          type: "cors",
          text: () => Promise.resolve("thistextshouldbethere"),
          json: () => Promise.resolve({}),
        });
      }
      return originalFetch(input, init);
    };
  }

  if (window.XMLHttpRequest) {
    const OriginalXHR = window.XMLHttpRequest;
    window.XMLHttpRequest = function () {
      const xhr = new OriginalXHR();
      const originalOpen = xhr.open.bind(xhr);
      let probeUrl = "";

      xhr.open = function (method, url, ...args) {
        probeUrl = String(url);
        return originalOpen(method, url, ...args);
      };

      xhr.send = function (...args) {
        if (
          blockedProbeHosts.some((host) => probeUrl.includes(host)) ||
          probeUrl.includes("just-detect-adblock")
        ) {
          try {
            Object.defineProperties(xhr, {
              readyState: { configurable: true, get: () => 4 },
              status: { configurable: true, get: () => 200 },
              statusText: { configurable: true, get: () => "OK" },
              responseText: {
                configurable: true,
                get: () => "thistextshouldbethere",
              },
              response: {
                configurable: true,
                get: () => "thistextshouldbethere",
              },
            });
            xhr.onreadystatechange?.();
          } catch {
            // Ignore synthetic response failures.
          }
          return;
        }
        return OriginalXHR.prototype.send.apply(xhr, args);
      };

      return xhr;
    };
  }

  removeDetectionArtifacts();
})();
