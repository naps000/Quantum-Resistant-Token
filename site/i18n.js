// Picks the page language from the visitor's browser settings, with a menu to override it.
// English stays in the HTML; other languages load from /i18n/<code>.json.
(function () {
  var LANGS = { en: "English", "zh-Hans": "简体中文", "zh-Hant": "繁體中文", ja: "日本語", ko: "한국어", vi: "Tiếng Việt", es: "Español" };
  // English-speaking Asian regions read the site in English.
  var EN_REGIONS = ["PH", "SG", "IN", "MY", "PK", "BD", "LK", "BN", "NP"];
  var EN_LANGS = ["en", "fil", "tl", "hi", "ms", "ur", "bn", "ta", "si", "ne", "ceb"];
  var KEY = "qc-lang";

  function fromBrowser() {
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"];
    for (var i = 0; i < list.length; i++) {
      var parts = String(list[i]).split("-");
      var lang = parts[0].toLowerCase();
      var rest = parts.slice(1).map(function (p) { return p.toUpperCase(); });
      if (lang === "zh") {
        return rest.indexOf("HANT") >= 0 || rest.indexOf("TW") >= 0 || rest.indexOf("HK") >= 0 || rest.indexOf("MO") >= 0 ? "zh-Hant" : "zh-Hans";
      }
      if (EN_LANGS.indexOf(lang) >= 0) return "en";
      if (rest.some(function (r) { return EN_REGIONS.indexOf(r) >= 0; })) return "en";
      if (LANGS[lang]) return lang;
    }
    return "en";
  }

  function saved() { try { var v = localStorage.getItem(KEY); return LANGS[v] ? v : null; } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  // UI strings set from app.js (copy buttons).
  var UI = { "Copy": "ui.copy", "Copied": "ui.copied", "Select and copy": "ui.select" };
  var current = {};
  window.qcT = function (en) { var k = UI[en]; return (k && current[k]) || en; };

  var originals = null;
  function remember() {
    if (originals) return;
    originals = {};
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      originals[el.getAttribute("data-i18n")] = el.tagName === "TITLE" ? el.textContent : el.innerHTML;
    });
  }

  function paint(dict, code) {
    current = dict;
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var k = el.getAttribute("data-i18n");
      var v = dict[k] != null ? dict[k] : originals[k];
      if (v == null) return;
      if (el.tagName === "TITLE") document.title = v; else el.innerHTML = v;
    });
    document.documentElement.lang = code;
    var sel = document.getElementById("lang");
    if (sel) sel.value = code;
  }

  function apply(code) {
    remember();
    if (code === "en") return paint({}, "en");
    fetch("/i18n/" + code + ".json").then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (d) { paint(d, code); }).catch(function () { paint({}, "en"); });
  }

  function menu() {
    var top = document.querySelector("header.top");
    if (!top || document.getElementById("lang")) return;
    var sel = document.createElement("select");
    sel.id = "lang";
    sel.className = "lang";
    sel.setAttribute("aria-label", "Language");
    Object.keys(LANGS).forEach(function (c) {
      var o = document.createElement("option");
      o.value = c; o.lang = c; o.textContent = LANGS[c];
      sel.appendChild(o);
    });
    sel.addEventListener("change", function () { save(sel.value); apply(sel.value); });
    top.appendChild(sel);
  }

  function start() { menu(); apply(saved() || fromBrowser()); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
