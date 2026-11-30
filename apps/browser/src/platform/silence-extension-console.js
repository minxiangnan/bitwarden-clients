/* Silence the chrome://extensions Errors panel.
   Chrome records console.error, console.warn, uncaught exceptions, and
   unhandled rejections from extension worlds. This file is prepended to every
   extension entry and is a no-op unless chrome.runtime.id is present, so
   page-world scripts and unit tests keep the real console. Set
   globalThis.__ZH_DEBUG_LOGS__ = true (or localStorage zh-debug-logs=1 on an
   extension page) to mirror silenced lines through console.debug. */
(function () {
  var root = typeof globalThis !== "undefined" ? globalThis : self;
  if (root.__ZH_CONSOLE_GUARDED__) {
    return;
  }

  var runtime = root.chrome && root.chrome.runtime;
  var extensionId = "";
  try {
    extensionId = runtime && runtime.id ? String(runtime.id) : "";
  } catch (error) {
    extensionId = "";
  }
  if (!extensionId) {
    return;
  }
  root.__ZH_CONSOLE_GUARDED__ = true;

  var debug = root.__ZH_DEBUG_LOGS__ === true;
  try {
    debug = debug || (root.localStorage && root.localStorage.getItem("zh-debug-logs") === "1");
  } catch (error) {
    /* Service workers have no localStorage. */
  }

  function debugLog(kind, value) {
    if (!debug || !root.console || typeof root.console.debug !== "function") {
      return;
    }
    try {
      root.console.debug("[zh-debug:" + kind + "]", value);
    } catch (error) {
      /* Never let the logger itself surface. */
    }
  }

  function messageOf(error) {
    if (!error) {
      return "";
    }
    if (typeof error === "string") {
      return error;
    }
    try {
      return String(error.message || error);
    } catch (ignored) {
      return "";
    }
  }

  function benign(error) {
    var text = messageOf(error);
    return (
      text.indexOf("Receiving end does not exist") !== -1 ||
      text.indexOf("Extension context invalidated") !== -1 ||
      text.indexOf("message port closed") !== -1 ||
      text.indexOf("The message port closed") !== -1 ||
      text.indexOf("back/forward cache") !== -1 ||
      text.indexOf("No tab with id") !== -1 ||
      text.indexOf("No frame with id") !== -1 ||
      text.indexOf("Frame with ID") !== -1 ||
      text.indexOf("The tab was closed") !== -1 ||
      text.indexOf("The frame was removed") !== -1
    );
  }

  if (root.console) {
    root.console.error = function () {
      debugLog("error", arguments[0]);
    };
    root.console.warn = function () {
      debugLog("warn", arguments[0]);
    };
  }

  if (typeof root.reportError === "function") {
    root.reportError = function (error) {
      debugLog("reportError", error);
    };
  }

  root.addEventListener("error", function (event) {
    debugLog("onerror", event && (event.error || event.message));
    if (event && event.preventDefault) {
      event.preventDefault();
    }
    if (event && event.stopImmediatePropagation) {
      event.stopImmediatePropagation();
    }
  });

  root.onerror = function (message, source, lineno, colno, error) {
    debugLog("onerror", error || message);
    return true;
  };

  root.addEventListener("unhandledrejection", function (event) {
    debugLog("unhandledrejection", event && event.reason);
    if (event && event.preventDefault) {
      event.preventDefault();
    }
  });

  function wrapSend(target, method) {
    if (!target || typeof target[method] !== "function" || target[method].__zhWrapped) {
      return;
    }
    var original = target[method].bind(target);
    function wrapped() {
      var args = [];
      for (var i = 0; i < arguments.length; i++) {
        args.push(arguments[i]);
      }
      var last = args[args.length - 1];
      if (typeof last === "function") {
        args[args.length - 1] = function (response) {
          // Let the caller read lastError first. Then clear anything it left
          // behind so Chrome does not record "Unchecked runtime.lastError".
          var result;
          try {
            result = last.apply(this, arguments);
          } catch (error) {
            debugLog(method, error);
          }
          var lastError = null;
          try {
            lastError = (runtime && runtime.lastError) || target.lastError;
          } catch (error) {
            lastError = null;
          }
          if (lastError) {
            debugLog(method, lastError.message);
          }
          return result;
        };
      }
      try {
        var result = original.apply(null, args);
        if (result && typeof result.then === "function") {
          return result.then(
            function (value) {
              return value;
            },
            function (error) {
              if (benign(error)) {
                debugLog(method, error);
                return undefined;
              }
              return Promise.reject(error);
            },
          );
        }
        return result;
      } catch (error) {
        if (benign(error)) {
          debugLog(method, error);
          return;
        }
        throw error;
      }
    }
    wrapped.__zhWrapped = true;
    try {
      target[method] = wrapped;
    } catch (error) {
      debugLog("wrap", error);
    }
  }

  wrapSend(runtime, "sendMessage");
  wrapSend(root.chrome && root.chrome.tabs, "sendMessage");

  if (runtime.connect && !runtime.connect.__zhWrapped) {
    var originalConnect = runtime.connect.bind(runtime);
    function wrappedConnect() {
      var args = [];
      for (var i = 0; i < arguments.length; i++) {
        args.push(arguments[i]);
      }
      var port;
      try {
        port = originalConnect.apply(null, args);
      } catch (error) {
        if (benign(error)) {
          debugLog("connect", error);
          return undefined;
        }
        throw error;
      }
      if (port && port.onDisconnect && port.onDisconnect.addListener) {
        port.onDisconnect.addListener(function () {
          var lastError = null;
          try {
            lastError = runtime.lastError;
          } catch (error) {
            lastError = null;
          }
          if (lastError) {
            debugLog("disconnect", lastError.message);
          }
        });
      }
      if (port && typeof port.postMessage === "function" && !port.postMessage.__zhWrapped) {
        var originalPost = port.postMessage.bind(port);
        function wrappedPost(message) {
          try {
            return originalPost(message);
          } catch (error) {
            if (benign(error)) {
              debugLog("port.postMessage", error);
              return;
            }
            throw error;
          }
        }
        wrappedPost.__zhWrapped = true;
        try {
          port.postMessage = wrappedPost;
        } catch (error) {
          debugLog("wrap", error);
        }
      }
      return port;
    }
    wrappedConnect.__zhWrapped = true;
    try {
      runtime.connect = wrappedConnect;
    } catch (error) {
      debugLog("wrap", error);
    }
  }

  var protocol = "";
  try {
    protocol = root.location && root.location.protocol;
  } catch (error) {
    protocol = "";
  }
  if (
    (protocol === "chrome-extension:" || protocol === "moz-extension:") &&
    typeof root.postMessage === "function" &&
    !root.postMessage.__zhWrapped
  ) {
    var originalWindowPost = root.postMessage.bind(root);
    function wrappedWindowPost(message, targetOrigin, transfer) {
      try {
        return originalWindowPost(message, targetOrigin, transfer);
      } catch (error) {
        debugLog("postMessage", error);
      }
    }
    wrappedWindowPost.__zhWrapped = true;
    try {
      root.postMessage = wrappedWindowPost;
    } catch (error) {
      debugLog("wrap", error);
    }
  }

  if (
    typeof root.Node === "function" &&
    root.Node.prototype &&
    typeof root.Node.prototype.insertBefore === "function" &&
    !root.Node.prototype.insertBefore.__zhWrapped
  ) {
    var originalInsert = root.Node.prototype.insertBefore;
    function wrappedInsert(node, reference) {
      try {
        return originalInsert.call(this, node, reference);
      } catch (error) {
        debugLog("insertBefore", error);
        try {
          if (this && typeof this.appendChild === "function") {
            return this.appendChild(node);
          }
        } catch (ignored) {
          debugLog("appendChild", ignored);
        }
        return node;
      }
    }
    wrappedInsert.__zhWrapped = true;
    try {
      root.Node.prototype.insertBefore = wrappedInsert;
    } catch (error) {
      debugLog("wrap", error);
    }
  }
})();
