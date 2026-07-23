/**
 * accessibility-tree.js unit tests
 * vitest environment: "node" — DOM API manually mocked
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock WeakRef (not available in all test environments)
globalThis.WeakRef = class WeakRef {
  constructor(target) { this._target = target; }
  deref() { return this._target; }
};

// Mock document.getElementById for aria-labelledby resolution
globalThis.document = {
  ...globalThis.document,
  getElementById: vi.fn(() => null),
};

// Helper to create mock elements
function mockEl(overrides) {
  var defaults = {
    tagName: "DIV",
    id: "",
    getAttribute: vi.fn(function () { return null; }),
    textContent: "",
    placeholder: "",
    disabled: false,
    checked: undefined,
    readOnly: false,
    required: false,
    type: "",
    options: undefined,
    offsetWidth: 100,
    offsetHeight: 30,
    display: "",
    visibility: "",
    opacity: "1",
    onclick: null,
    onmousedown: null,
    getClientRects: function () { return [{}]; },
    getBoundingClientRect: function () {
      return { left: 10, top: 20, width: 100, height: 30 };
    },
    children: [],
  };
  if (overrides) {
    for (var key in overrides) {
      defaults[key] = overrides[key];
    }
  }
  return defaults;
}

// Import the module — IIFE registers on globalThis
import "../../accessibility-tree.js";

var tree = globalThis.__rmAccessibilityTree;

// ════════════════════════════════════════════════════════
//  Reset ref state before each test
// ════════════════════════════════════════════════════════

beforeEach(function () {
  // Clear internal maps to isolate tests
  tree._refMap.clear();
  // Reset WeakMap by replacing (WeakMap has no clear in older envs)
  // We re-import to get fresh state — but IIFE guards against re-entry.
  // Instead, clear the map and use fresh elements each test.
  document.getElementById.mockReset();
  document.getElementById.mockReturnValue(null);
});

// ════════════════════════════════════════════════════════
//  inferRole tests
// ════════════════════════════════════════════════════════

describe("inferRole", function () {
  it("BUTTON tag -> role 'button'", function () {
    var el = mockEl({ tagName: "BUTTON" });
    expect(tree._inferRole(el)).toBe("button");
  });

  it("A tag -> role 'link'", function () {
    var el = mockEl({ tagName: "A" });
    expect(tree._inferRole(el)).toBe("link");
  });

  it("INPUT type=text -> role 'textbox'", function () {
    var el = mockEl({ tagName: "INPUT", type: "text" });
    expect(tree._inferRole(el)).toBe("textbox");
  });

  it("INPUT type=email -> role 'textbox'", function () {
    var el = mockEl({ tagName: "INPUT", type: "email" });
    expect(tree._inferRole(el)).toBe("textbox");
  });

  it("INPUT type=password -> role 'textbox'", function () {
    var el = mockEl({ tagName: "INPUT", type: "password" });
    expect(tree._inferRole(el)).toBe("textbox");
  });

  it("INPUT type=checkbox -> role 'checkbox'", function () {
    var el = mockEl({ tagName: "INPUT", type: "checkbox" });
    expect(tree._inferRole(el)).toBe("checkbox");
  });

  it("INPUT type=radio -> role 'radio'", function () {
    var el = mockEl({ tagName: "INPUT", type: "radio" });
    expect(tree._inferRole(el)).toBe("radio");
  });

  it("INPUT type=range -> role 'slider'", function () {
    var el = mockEl({ tagName: "INPUT", type: "range" });
    expect(tree._inferRole(el)).toBe("slider");
  });

  it("INPUT type=number -> role 'spinbutton'", function () {
    var el = mockEl({ tagName: "INPUT", type: "number" });
    expect(tree._inferRole(el)).toBe("spinbutton");
  });

  it("INPUT type=submit -> role 'button'", function () {
    var el = mockEl({ tagName: "INPUT", type: "submit" });
    expect(tree._inferRole(el)).toBe("button");
  });

  it("INPUT type=file -> role 'button'", function () {
    var el = mockEl({ tagName: "INPUT", type: "file" });
    expect(tree._inferRole(el)).toBe("button");
  });

  it("INPUT with no type -> defaults to 'textbox'", function () {
    var el = mockEl({ tagName: "INPUT", type: "" });
    expect(tree._inferRole(el)).toBe("textbox");
  });

  it("SELECT -> role 'combobox'", function () {
    var el = mockEl({ tagName: "SELECT" });
    expect(tree._inferRole(el)).toBe("combobox");
  });

  it("TEXTAREA -> role 'textbox'", function () {
    var el = mockEl({ tagName: "TEXTAREA" });
    expect(tree._inferRole(el)).toBe("textbox");
  });

  it("H1 tag -> role 'heading'", function () {
    expect(tree._inferRole(mockEl({ tagName: "H1" }))).toBe("heading");
  });

  it("H2 tag -> role 'heading'", function () {
    expect(tree._inferRole(mockEl({ tagName: "H2" }))).toBe("heading");
  });

  it("H3 tag -> role 'heading'", function () {
    expect(tree._inferRole(mockEl({ tagName: "H3" }))).toBe("heading");
  });

  it("H6 tag -> role 'heading'", function () {
    expect(tree._inferRole(mockEl({ tagName: "H6" }))).toBe("heading");
  });

  it("IMG tag -> role 'image'", function () {
    expect(tree._inferRole(mockEl({ tagName: "IMG" }))).toBe("image");
  });

  it("UL tag -> role 'list'", function () {
    expect(tree._inferRole(mockEl({ tagName: "UL" }))).toBe("list");
  });

  it("OL tag -> role 'list'", function () {
    expect(tree._inferRole(mockEl({ tagName: "OL" }))).toBe("list");
  });

  it("LI tag -> role 'listitem'", function () {
    expect(tree._inferRole(mockEl({ tagName: "LI" }))).toBe("listitem");
  });

  it("TABLE tag -> role 'table'", function () {
    expect(tree._inferRole(mockEl({ tagName: "TABLE" }))).toBe("table");
  });

  it("TR tag -> role 'row'", function () {
    expect(tree._inferRole(mockEl({ tagName: "TR" }))).toBe("row");
  });

  it("TD tag -> role 'cell'", function () {
    expect(tree._inferRole(mockEl({ tagName: "TD" }))).toBe("cell");
  });

  it("TH tag -> role 'cell'", function () {
    expect(tree._inferRole(mockEl({ tagName: "TH" }))).toBe("cell");
  });

  it("FORM tag -> role 'form'", function () {
    expect(tree._inferRole(mockEl({ tagName: "FORM" }))).toBe("form");
  });

  it("NAV tag -> role 'navigation'", function () {
    expect(tree._inferRole(mockEl({ tagName: "NAV" }))).toBe("navigation");
  });

  it("MAIN tag -> role 'main'", function () {
    expect(tree._inferRole(mockEl({ tagName: "MAIN" }))).toBe("main");
  });

  it("ARTICLE tag -> role 'article'", function () {
    expect(tree._inferRole(mockEl({ tagName: "ARTICLE" }))).toBe("article");
  });

  it("HEADER tag -> role 'header'", function () {
    expect(tree._inferRole(mockEl({ tagName: "HEADER" }))).toBe("header");
  });

  it("FOOTER tag -> role 'footer'", function () {
    expect(tree._inferRole(mockEl({ tagName: "FOOTER" }))).toBe("footer");
  });

  it("DIV with onclick -> role 'button'", function () {
    var el = mockEl({ tagName: "DIV", onclick: function () {} });
    expect(tree._inferRole(el)).toBe("button");
  });

  it("DIV with onmousedown -> role 'button'", function () {
    var el = mockEl({ tagName: "DIV", onmousedown: function () {} });
    expect(tree._inferRole(el)).toBe("button");
  });

  it("DIV with no interaction -> empty role", function () {
    var el = mockEl({ tagName: "DIV" });
    expect(tree._inferRole(el)).toBe("");
  });

  it("SPAN with no interaction -> empty role", function () {
    var el = mockEl({ tagName: "SPAN" });
    expect(tree._inferRole(el)).toBe("");
  });

  it("explicit role attribute overrides tag inference", function () {
    var el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn(function (attr) {
        return attr === "role" ? "button" : null;
      }),
    });
    expect(tree._inferRole(el)).toBe("button");
  });

  it("explicit role 'tab' overrides DIV tag", function () {
    var el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn(function (attr) {
        return attr === "role" ? "tab" : null;
      }),
    });
    expect(tree._inferRole(el)).toBe("tab");
  });
});

// ════════════════════════════════════════════════════════
//  inferName tests
// ════════════════════════════════════════════════════════

describe("inferName", function () {
  it("aria-label takes highest priority", function () {
    var el = mockEl({
      tagName: "BUTTON",
      getAttribute: vi.fn(function (attr) {
        if (attr === "aria-label") return "提交订单";
        return null;
      }),
      textContent: "Submit",
    });
    expect(tree._inferName(el)).toBe("提交订单");
  });

  it("aria-label is trimmed", function () {
    var el = mockEl({
      tagName: "BUTTON",
      getAttribute: vi.fn(function (attr) {
        return attr === "aria-label" ? "  hello  " : null;
      }),
    });
    expect(tree._inferName(el)).toBe("hello");
  });

  it("aria-labelledby resolves to referenced element text", function () {
    var refEl = { textContent: "  Label Text  " };
    document.getElementById.mockReturnValue(refEl);
    var el = mockEl({
      tagName: "INPUT",
      getAttribute: vi.fn(function (attr) {
        return attr === "aria-labelledby" ? "label-1" : null;
      }),
    });
    expect(tree._inferName(el)).toBe("Label Text");
    expect(document.getElementById).toHaveBeenCalledWith("label-1");
  });

  it("aria-labelledby with missing element falls through", function () {
    document.getElementById.mockReturnValue(null);
    var el = mockEl({
      tagName: "INPUT",
      getAttribute: vi.fn(function (attr) {
        return attr === "aria-labelledby" ? "nonexistent" : null;
      }),
      placeholder: "fallback",
    });
    expect(tree._inferName(el)).toBe("fallback");
  });

  it("aria-labelledby text truncated to 100 chars", function () {
    var longText = "x".repeat(200);
    document.getElementById.mockReturnValue({ textContent: longText });
    var el = mockEl({
      tagName: "INPUT",
      getAttribute: vi.fn(function (attr) {
        return attr === "aria-labelledby" ? "ref-1" : null;
      }),
    });
    expect(tree._inferName(el).length).toBe(100);
  });

  it("title attribute as fallback", function () {
    var el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn(function (attr) {
        return attr === "title" ? "Tooltip text" : null;
      }),
    });
    expect(tree._inferName(el)).toBe("Tooltip text");
  });

  it("placeholder for inputs", function () {
    var el = mockEl({ tagName: "INPUT", placeholder: "请输入用户名" });
    expect(tree._inferName(el)).toBe("请输入用户名");
  });

  it("placeholder is trimmed and truncated to 100 chars", function () {
    var long = "a".repeat(150);
    var el = mockEl({ tagName: "INPUT", placeholder: "  " + long + "  " });
    expect(tree._inferName(el).length).toBe(100);
  });

  it("textContent for BUTTON (trimmed, max 100 chars)", function () {
    var el = mockEl({ tagName: "BUTTON", textContent: "  确定  " });
    expect(tree._inferName(el)).toBe("确定");
  });

  it("textContent for A tag", function () {
    var el = mockEl({ tagName: "A", textContent: "Home" });
    expect(tree._inferName(el)).toBe("Home");
  });

  it("textContent for H1 tag", function () {
    var el = mockEl({ tagName: "H1", textContent: "Welcome" });
    expect(tree._inferName(el)).toBe("Welcome");
  });

  it("alt for images", function () {
    var el = mockEl({
      tagName: "IMG",
      getAttribute: vi.fn(function (attr) {
        return attr === "alt" ? "Logo" : null;
      }),
    });
    expect(tree._inferName(el)).toBe("Logo");
  });

  it("IMG with empty alt returns empty string", function () {
    var el = mockEl({
      tagName: "IMG",
      getAttribute: vi.fn(function (attr) {
        return attr === "alt" ? "" : null;
      }),
    });
    expect(tree._inferName(el)).toBe("");
  });

  it("DIV with heading role uses textContent", function () {
    var el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn(function (attr) {
        return attr === "role" ? "heading" : null;
      }),
      textContent: "Section Title",
    });
    expect(tree._inferName(el)).toBe("Section Title");
  });

  it("DIV with no name sources returns empty string", function () {
    var el = mockEl({ tagName: "DIV" });
    expect(tree._inferName(el)).toBe("");
  });

  it("INPUT with no placeholder, no aria, no title returns empty", function () {
    var el = mockEl({ tagName: "INPUT" });
    expect(tree._inferName(el)).toBe("");
  });
});

// ════════════════════════════════════════════════════════
//  isInteractive tests
// ════════════════════════════════════════════════════════

describe("isInteractive", function () {
  it("BUTTON is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "BUTTON" }))).toBe(true);
  });

  it("A is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "A" }))).toBe(true);
  });

  it("INPUT text is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "INPUT", type: "text" }))).toBe(true);
  });

  it("INPUT checkbox is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "INPUT", type: "checkbox" }))).toBe(true);
  });

  it("INPUT radio is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "INPUT", type: "radio" }))).toBe(true);
  });

  it("SELECT is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "SELECT" }))).toBe(true);
  });

  it("TEXTAREA is interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "TEXTAREA" }))).toBe(true);
  });

  it("DIV is not interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "DIV" }))).toBe(false);
  });

  it("SPAN is not interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "SPAN" }))).toBe(false);
  });

  it("P is not interactive", function () {
    expect(tree._isInteractive(mockEl({ tagName: "P" }))).toBe(false);
  });

  it("DIV with role=button is interactive", function () {
    var el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn(function (attr) {
        return attr === "role" ? "button" : null;
      }),
    });
    expect(tree._isInteractive(el)).toBe(true);
  });

  it("DIV with role=tab is interactive", function () {
    var el = mockEl({
      tagName: "DIV",
      getAttribute: vi.fn(function (attr) {
        return attr === "role" ? "tab" : null;
      }),
    });
    expect(tree._isInteractive(el)).toBe(true);
  });
});

// ════════════════════════════════════════════════════════
//  getRefForElement / getElementByRef tests
// ════════════════════════════════════════════════════════

describe("getRefForElement / getElementByRef", function () {
  it("assigns sequential ref IDs", function () {
    var el1 = mockEl({ tagName: "BUTTON" });
    var el2 = mockEl({ tagName: "A" });
    var ref1 = tree.getRefForElement(el1);
    var ref2 = tree.getRefForElement(el2);
    // Should be sequential
    var num1 = parseInt(ref1.replace("ref_", ""), 10);
    var num2 = parseInt(ref2.replace("ref_", ""), 10);
    expect(num2).toBe(num1 + 1);
  });

  it("same element returns same ref", function () {
    var el = mockEl({ tagName: "BUTTON" });
    var ref1 = tree.getRefForElement(el);
    var ref2 = tree.getRefForElement(el);
    expect(ref1).toBe(ref2);
  });

  it("getElementByRef returns the original element", function () {
    var el = mockEl({ tagName: "BUTTON" });
    var ref = tree.getRefForElement(el);
    expect(tree.getElementByRef(ref)).toBe(el);
  });

  it("getElementByRef with invalid ref returns null", function () {
    expect(tree.getElementByRef("ref_99999")).toBeNull();
  });

  it("getElementByRef with garbage string returns null", function () {
    expect(tree.getElementByRef("not_a_ref")).toBeNull();
  });

  it("ref format is 'ref_N'", function () {
    var el = mockEl({ tagName: "DIV" });
    var ref = tree.getRefForElement(el);
    expect(ref).toMatch(/^ref_\d+$/);
  });

  it("different elements get different refs", function () {
    var a = mockEl({ tagName: "DIV" });
    var b = mockEl({ tagName: "SPAN" });
    expect(tree.getRefForElement(a)).not.toBe(tree.getRefForElement(b));
  });
});

// ════════════════════════════════════════════════════════
//  getElementCoordinates tests
// ════════════════════════════════════════════════════════

describe("getElementCoordinates", function () {
  it("returns center coordinates of element bounding rect", function () {
    var el = mockEl({
      tagName: "BUTTON",
      getBoundingClientRect: function () {
        return { left: 100, top: 200, width: 50, height: 30 };
      },
    });
    var ref = tree.getRefForElement(el);
    var coords = tree.getElementCoordinates(ref);
    expect(coords).toEqual({
      x: 125,   // 100 + 50/2
      y: 215,   // 200 + 30/2
      width: 50,
      height: 30,
    });
  });

  it("returns null for invalid ref", function () {
    expect(tree.getElementCoordinates("ref_99999")).toBeNull();
  });

  it("returns null for garbage ref", function () {
    expect(tree.getElementCoordinates("xyz")).toBeNull();
  });

  it("scrollIntoView option calls element.scrollIntoView", function () {
    var scrollSpy = vi.fn();
    var el = mockEl({
      tagName: "BUTTON",
      scrollIntoView: scrollSpy,
      getBoundingClientRect: function () {
        return { left: 0, top: 0, width: 100, height: 50 };
      },
    });
    var ref = tree.getRefForElement(el);
    tree.getElementCoordinates(ref, { scrollIntoView: true });
    expect(scrollSpy).toHaveBeenCalledWith({
      behavior: "instant",
      block: "center",
      inline: "nearest",
    });
  });

  it("no scrollIntoView option does not call it", function () {
    var scrollSpy = vi.fn();
    var el = mockEl({
      tagName: "BUTTON",
      scrollIntoView: scrollSpy,
      getBoundingClientRect: function () {
        return { left: 0, top: 0, width: 100, height: 50 };
      },
    });
    var ref = tree.getRefForElement(el);
    tree.getElementCoordinates(ref);
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════
//  generate tests
// ════════════════════════════════════════════════════════

describe("generate", function () {
  it("returns tree string with element refs", function () {
    // Create a small DOM tree
    var btn = mockEl({
      tagName: "BUTTON",
      textContent: "Submit",
      offsetWidth: 100,
      offsetHeight: 30,
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [btn],
    });
    // Override document.body for this test
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all", 15, 50000);

    expect(result.tree).toContain("[ref_");
    expect(result.tree).toContain("button");
    expect(result.tree).toContain("Submit");
    expect(result.elementCount).toBeGreaterThan(0);
    expect(result.truncated).toBe(false);

    globalThis.document.body = origBody;
  });

  it("filter='interactive' returns only interactive elements", function () {
    var btn = mockEl({
      tagName: "BUTTON",
      textContent: "Click",
      offsetWidth: 100,
      offsetHeight: 30,
    });
    var div = mockEl({
      tagName: "DIV",
      textContent: "Not interactive",
      offsetWidth: 100,
      offsetHeight: 30,
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [btn, div],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("interactive", 15, 50000);

    expect(result.tree).toContain("button");
    // DIV without role should not appear
    expect(result.tree).not.toContain("Not interactive");

    globalThis.document.body = origBody;
  });

  it("filter='all' returns all elements with roles", function () {
    var btn = mockEl({
      tagName: "BUTTON",
      textContent: "OK",
      offsetWidth: 100,
      offsetHeight: 30,
    });
    var heading = mockEl({
      tagName: "H1",
      textContent: "Title",
      offsetWidth: 200,
      offsetHeight: 40,
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [heading, btn],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all", 15, 50000);

    expect(result.tree).toContain("button");
    expect(result.tree).toContain("heading");

    globalThis.document.body = origBody;
  });

  it("truncates when output exceeds maxChars", function () {
    // Create many elements to exceed maxChars
    var children = [];
    for (var i = 0; i < 100; i++) {
      children.push(mockEl({
        tagName: "BUTTON",
        textContent: "Button " + i,
        offsetWidth: 100,
        offsetHeight: 30,
      }));
    }
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: children,
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all", 15, 200); // very small maxChars

    expect(result.truncated).toBe(true);
    expect(result.tree).toContain("[Warning: output was truncated]");

    globalThis.document.body = origBody;
  });

  it("refId focuses on subtree", function () {
    var innerBtn = mockEl({
      tagName: "BUTTON",
      textContent: "Inner",
      offsetWidth: 100,
      offsetHeight: 30,
    });
    var outerBtn = mockEl({
      tagName: "BUTTON",
      textContent: "Outer",
      offsetWidth: 100,
      offsetHeight: 30,
      children: [innerBtn],
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [outerBtn],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    // First get the ref for outerBtn
    var outerRef = tree.getRefForElement(outerBtn);

    // Generate focused on outerBtn subtree
    var result = tree.generate("all", 15, 50000, outerRef);

    expect(result.tree).toContain("Inner");
    // The subtree root itself should appear
    expect(result.tree).toContain("Outer");

    globalThis.document.body = origBody;
  });

  it("returns empty tree for empty body", function () {
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all");
    expect(result.tree).toBe("");
    expect(result.elementCount).toBe(0);
    expect(result.truncated).toBe(false);

    globalThis.document.body = origBody;
  });

  it("elements with offsetWidth=0 are treated as invisible", function () {
    var hidden = mockEl({
      tagName: "BUTTON",
      textContent: "Hidden",
      offsetWidth: 0,
      offsetHeight: 0,
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [hidden],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all");
    expect(result.tree).not.toContain("Hidden");

    globalThis.document.body = origBody;
  });

  it("disabled state appears in output", function () {
    var btn = mockEl({
      tagName: "BUTTON",
      textContent: "Disabled",
      disabled: true,
      offsetWidth: 100,
      offsetHeight: 30,
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [btn],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all");
    expect(result.tree).toContain("disabled");

    globalThis.document.body = origBody;
  });

  it("checked checkbox state appears in output", function () {
    var cb = mockEl({
      tagName: "INPUT",
      type: "checkbox",
      checked: true,
      offsetWidth: 20,
      offsetHeight: 20,
    });
    var body = mockEl({
      tagName: "BODY",
      offsetWidth: 800,
      offsetHeight: 600,
      children: [cb],
    });
    var origBody = globalThis.document.body;
    globalThis.document.body = body;

    var result = tree.generate("all");
    expect(result.tree).toContain("checked");

    globalThis.document.body = origBody;
  });
});
