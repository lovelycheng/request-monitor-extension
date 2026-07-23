/**
 * accessibility-tree.js — DOM Semantic Tree + Ref Mapping
 * Builds a semantic tree of DOM elements with ref IDs, roles, and accessible names.
 * Injected as content script before content.js.
 * Exposes: globalThis.__rmAccessibilityTree
 */
(function () {
  if (globalThis.__rmAccessibilityTree) return;

  var refMap = new Map();   // ref string -> WeakRef(element)
  var elMap = new WeakMap(); // element -> ref string
  var nextRefId = 1;

  // -- Role inference -------------------------------------------------------
  function inferRole(el) {
    var explicit = el.getAttribute("role");
    if (explicit) return explicit;

    var tag = (el.tagName || "").toLowerCase();
    switch (tag) {
      case "a": return "link";
      case "button": return "button";
      case "input":
        switch ((el.type || "").toLowerCase()) {
          case "text": case "email": case "password":
          case "search": case "tel": case "url": return "textbox";
          case "checkbox": return "checkbox";
          case "radio": return "radio";
          case "range": return "slider";
          case "number": return "spinbutton";
          case "file": case "submit": case "reset": case "image": return "button";
          default: return "textbox";
        }
      case "select": return "combobox";
      case "textarea": return "textbox";
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6":
        return "heading";
      case "img": return "image";
      case "ul": case "ol": return "list";
      case "li": return "listitem";
      case "table": return "table";
      case "tr": return "row";
      case "td": case "th": return "cell";
      case "form": return "form";
      case "nav": return "navigation";
      case "main": return "main";
      case "article": return "article";
      case "header": return "header";
      case "footer": return "footer";
      default:
        if (el.onclick || el.onmousedown) return "button";
        return "";
    }
  }

  // -- Name inference (accessible name) -------------------------------------
  function inferName(el) {
    var ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel) return ariaLabel.trim();

    var labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      var refEl = typeof document !== "undefined" && document.getElementById
        ? document.getElementById(labelledBy)
        : null;
      if (refEl) return (refEl.textContent || "").trim().slice(0, 100);
    }

    var title = el.getAttribute("title");
    if (title) return title.trim();

    if (el.placeholder) return el.placeholder.trim().slice(0, 100);

    var tag = (el.tagName || "").toUpperCase();
    if (tag === "BUTTON" || tag === "A" ||
        ["H1","H2","H3","H4","H5","H6"].indexOf(tag) !== -1 ||
        (tag === "LABEL" && el.control)) {
      return (el.textContent || "").trim().slice(0, 100);
    }

    if (tag === "IMG") return (el.getAttribute("alt") || "").trim().slice(0, 100);

    var role = el.getAttribute("role");
    if (role && ["heading","listitem","article","status","alert","tooltip"].indexOf(role) !== -1) {
      return (el.textContent || "").trim().slice(0, 100);
    }

    return "";
  }

  // -- Interactive check ----------------------------------------------------
  function isInteractive(el) {
    var role = inferRole(el);
    var interactiveRoles = [
      "button","link","textbox","searchbox","combobox",
      "checkbox","radio","slider","spinbutton","menuitem",
      "tab","switch","option",
    ];
    return interactiveRoles.indexOf(role) !== -1;
  }

  // -- Visibility check (requires real DOM) ---------------------------------
  function isVisible(el) {
    if (typeof window === "undefined" || !window.getComputedStyle) {
      // Fallback for test environments: treat elements with offsetWidth/Height > 0 as visible
      return el.offsetWidth > 0 && el.offsetHeight > 0 &&
             el.display !== "none" && el.visibility !== "hidden" && el.opacity !== "0";
    }
    var style = window.getComputedStyle(el);
    return style.display !== "none" &&
           style.visibility !== "hidden" &&
           style.opacity !== "0" &&
           el.offsetWidth > 0 && el.offsetHeight > 0;
  }

  // -- Ref management -------------------------------------------------------
  function getRefForElement(el) {
    var existing = elMap.get(el);
    if (existing) {
      var wr = refMap.get(existing);
      if (wr && wr.deref() === el) return existing;
    }
    var ref = "ref_" + nextRefId++;
    refMap.set(ref, new WeakRef(el));
    elMap.set(el, ref);
    return ref;
  }

  function getElementByRef(ref) {
    var weakRef = refMap.get(ref);
    return weakRef ? (weakRef.deref() || null) : null;
  }

  function getElementCoordinates(ref, opts) {
    var el = getElementByRef(ref);
    if (!el) return null;
    if (opts && opts.scrollIntoView && el.scrollIntoView) {
      el.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
    }
    var rect = el.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      width: rect.width,
      height: rect.height,
    };
  }

  // -- Tree generation ------------------------------------------------------
  function generate(filter, depth, maxChars, refId) {
    filter = filter || "interactive";
    depth = depth || 15;
    maxChars = maxChars || 50000;

    var lines = [];
    var totalChars = 0;
    var truncated = false;
    var elementCount = 0;

    function visit(el, level) {
      if (truncated) return;
      if (filter !== "interactive" && level > depth) return;
      if (!isVisible(el)) return;

      var role = inferRole(el);
      var elIsInteractive = isInteractive(el);

      if (filter === "interactive" && !elIsInteractive && !role) {
        // Still recurse children for interactive mode
        var children = el.children || [];
        for (var i = 0; i < children.length; i++) {
          visit(children[i], level + 1);
        }
        return;
      }

      if (filter === "interactive" || elIsInteractive || role) {
        var ref = getRefForElement(el);
        var name = inferName(el);
        var indent = "";
        var indentLevel = Math.min(level, 10);
        for (var j = 0; j < indentLevel; j++) indent += "  ";
        var line = indent + "[" + ref + "] " + role;
        if (name) line += ' "' + name + '"';

        var states = [];
        if (el.disabled) states.push("disabled");
        if (el.checked !== undefined && el.type !== "radio") {
          states.push(el.checked ? "checked" : "unchecked");
        }
        if (el.readOnly) states.push("readonly");
        if (el.required) states.push("required");
        if (states.length > 0) line += " (" + states.join(", ") + ")";

        if (totalChars + line.length > maxChars) {
          truncated = true;
          lines.push("\n[TRUNCATED — use ref_id to focus on a subtree or increase max_chars]");
          return;
        }

        lines.push(line);
        totalChars += line.length + 1;
        elementCount++;
      }

      var children2 = el.children || [];
      for (var k = 0; k < children2.length; k++) {
        visit(children2[k], level + 1);
      }
    }

    var root = refId ? getElementByRef(refId) : null;
    if (root) {
      visit(root, 0);
    } else if (typeof document !== "undefined" && document.body) {
      visit(document.body, 0);
    }

    return {
      tree: (truncated ? "[Warning: output was truncated]\n" : "") + lines.join("\n"),
      elementCount: elementCount,
      truncated: truncated,
    };
  }

  // -- Expose ---------------------------------------------------------------
  globalThis.__rmAccessibilityTree = {
    generate: generate,
    getRefForElement: getRefForElement,
    getElementByRef: getElementByRef,
    getElementCoordinates: getElementCoordinates,
    // Expose internals for testing
    _inferRole: inferRole,
    _inferName: inferName,
    _isInteractive: isInteractive,
    _isVisible: isVisible,
    _refMap: refMap,
    _elMap: elMap,
    get elementCount() { return refMap.size; },
  };
})();
